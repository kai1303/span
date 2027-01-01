import { moduleDeclarations, moduleInput, modulePrompt, addModuleModels } from './moduleAnalysis.ts'
import { crossBatches, crossInput, crossPrompt, addCrossLinks } from './crossModules.ts'
import { relationshipLimit, conceptLimit } from './scope.ts'
import type { Architecture } from './understanding'
import type { Model } from './projection'

export function planScan(graph: Architecture, model: Model) {
  const pages: { id: string; offset: number; name: string }[] = []
  let modules = 0,
    declarations = 0
  for (const row of model.layers.Modules) {
    const count = moduleDeclarations(model, row.id).length
    if (!count) continue
    declarations += count
    modules++
    for (let offset = 0; offset < count; ) {
      const sample = moduleInput(graph, model, row.id, offset)
      pages.push({ id: row.id, offset, name: row.name })
      offset += sample.sent.size
    }
  }
  return { modules, declarations, pages, empty: model.layers.Modules.length - modules }
}

export function beginScan(graph: Architecture, model: Model) {
  return {
    plan: planScan(graph, model),
    page: 0,
    batch: 0,
    batches: undefined as ReturnType<typeof crossBatches> | undefined,
    initialNodes: graph.nodes.length,
    initialLinks: graph.links.length,
    cross: 0,
    rejected: [] as string[],
    limit: false,
    rejectedPages: [] as number[],
    rejectedBatches: [] as ReturnType<typeof crossBatches>,
    retry: undefined as ReturnType<typeof crossBatches> | undefined,
  }
}

export type Scan = ReturnType<typeof beginScan>
type Sample = ReturnType<typeof moduleInput>
type Context = Sample['context'] | ReturnType<typeof crossInput>
export type Request = (prompt: string, context: Context, graph: Architecture) => Promise<string>

export function retryScan(graph: Architecture, model: Model, prior: Scan) {
  const next = beginScan(graph, model)
  next.plan.pages = prior.rejectedPages.map((i) => prior.plan.pages[i])
  next.retry = prior.rejectedBatches
  return next
}

export function scanCounts(scan: Scan, graph: Architecture) {
  const nodes = graph.nodes.length - scan.initialNodes
  const links = graph.links.length - scan.initialLinks
  return (
    nodes +
    (nodes === 1 ? ' new model' : ' new models') +
    ' · ' +
    links +
    (links === 1 ? ' new relationship' : ' new relationships') +
    ' · ' +
    scan.cross +
    ' across modules'
  )
}

// Advance only after validation and a successful versioned write. A stopped or
// interrupted request resumes at the same sample using the last saved graph.
export async function runScan(
  scan: Scan,
  graph: Architecture,
  model: Model,
  signal: AbortSignal,
  request: Request,
  save: (next: Architecture) => Promise<void>,
  progress: (message: string) => void,
) {
  const report = (label: string) => progress(label + ' · ' + scanCounts(scan, graph))
  async function step(
    label: string,
    prompt: string,
    context: Context,
    decode: (response: string) => Architecture,
  ) {
    signal.throwIfAborted()
    report(label)
    const response = await request(prompt, context, graph)
    signal.throwIfAborted()
    let next: Architecture
    try {
      next = decode(response)
    } catch (error) {
      if (context.task === 'cross-module-relationships') scan.rejectedBatches.push(context)
      else scan.rejectedPages.push(scan.page)
      scan.rejected.push(label + ' — ' + (error as Error).message)
      return
    }
    if (next === graph) return
    await save(next)
    if (context.task === 'cross-module-relationships') scan.cross += next.links.length - graph.links.length
    graph = next
  }
  while (scan.page < scan.plan.pages.length) {
    const page = scan.plan.pages[scan.page]
    if (graph.nodes.length >= conceptLimit && graph.links.length >= relationshipLimit) {
      scan.limit = true
      return graph
    }
    const input = moduleInput(graph, model, page.id, page.offset)
    await step(
      page.name + ' · sample ' + (scan.page + 1) + ' of ' + scan.plan.pages.length,
      modulePrompt +
        ' Return empty arrays for infrastructure or UI modules that have no clear domain models.' +
        (scan.retry
          ? ' A previous proposal failed validation. Use a small set of the strongest supported proposals. Each name must be unique across the repository. Include the module name in new model names to avoid collisions. Check each evidence array has length 1 and every field is on its source.'
          : ''),

      input.context,
      (text) => addModuleModels(graph, input, text),
    )
    scan.page++
  }
  scan.batches ??= [...(scan.retry ?? []), ...crossBatches(graph, model, scan.retry ? scan.initialNodes : 0)]
  while (scan.batch < scan.batches.length) {
    if (graph.links.length >= relationshipLimit) {
      scan.limit = true
      break
    }
    const context = crossInput(graph, scan.batches[scan.batch])
    if (context.sources.length)
      await step(
        'Across modules · ' + (scan.batch + 1) + ' of ' + scan.batches.length,
        crossPrompt,
        context,
        (text) => addCrossLinks(graph, context, text),
      )
    scan.batch++
  }
  return graph
}
