import type { SpecKit } from './model.ts'

type Documents = SpecKit['revisions'][number]['documents']

export function tasksReady(draft?: Documents) {
  return !!(draft?.tasks?.trim() && draft.analysis?.trim() && !draft.questions.trim())
}

// A reference in a heading or analysis isn't a link to an implementation task.
// Match the Spec Kit checklist format and preserve both documents' original order.
export function taskReview({ spec, tasks }: Pick<Documents, 'spec' | 'tasks'>) {
  const ids = (text: string) => new Set(text.match(/\bFR-\d{3}\b/g))
  const requirements = new Map([...ids(spec)].map((id) => [id, new Set<string>()]))
  // Show the original definition when the line starts with the ID. A later
  // mention in an acceptance scenario should never replace that definition.
  const definitions = new Map<string, string>()
  for (const line of spec.split('\n')) {
    const match = line.trim().match(/^(?:[-*] +|#+ +)?[*`]*(FR-\d{3})\b[*`:]* +(.+)/)
    if (match && !definitions.has(match[1])) definitions.set(match[1], match[2].trim())
  }
  let count = 0
  for (const [, task, text] of tasks.matchAll(/^- \[ \] (T\d{3}) +(\S.*)$/gm)) {
    count++
    for (const id of ids(text)) requirements.get(id)?.add(task)
  }
  return {
    count,
    links: Array.from(requirements, ([id, linked]) => ({
      id,
      text: definitions.get(id),
      tasks: [...linked],
    })),
  }
}

export function reviewSummary(draft: Documents, fileCount: number) {
  const { count, links } = taskReview(draft)
  const linked = links.filter((link) => link.tasks.length).length
  return [
    count === 1 ? '1 task' : count + ' tasks',
    fileCount ? (fileCount === 1 ? '1 file' : fileCount + ' files') : '',
    links.length ? linked + '/' + links.length + (links.length === 1 ? ' requirement' : ' requirements') : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

// The compact view is a projection. Keep the original checklist, IDs and
// dependencies intact for approval, execution and document inspection.
export function taskOverview(tasks: string) {
  const lines = Array.from(tasks.matchAll(/^- \[ \] (T\d{3}) +(\S.*)$/gm), ([, id, text]) => {
    const description = text
      .replace(/^(?:\[US\d+\] +|\[P\] +)+/, '')
      // Long inline coverage lists are still available in tasks.md and Requirement coverage.
      .replace(/ for FR-\d{3}(?:, FR-\d{3})+,? and FR-\d{3}(?=:| using |[.]?$)/g, '')
      .replace(/\s*\(FR-\d{3}(?:,\s*FR-\d{3})*\)\.?$/, '')
    return '- [ ] **' + id + '** ' + description
  })
  return lines.length ? lines.join('\n') : tasks
}

// Keep the native plan and its reviewer-owned checklist intact in Details.
// Prefer the author's own summary and approach over template metadata and tables.
export function planOverview(plan: string, files: string[] = []) {
  const body = plan.split(/^## +Requirements checklist[ \t]*\r?$/im, 1)[0].trim()
  const sections = body.split(/^(?=#{1,3} +)/m)
  function section(heading: RegExp) {
    const part = sections.find((text) => heading.test(text))
    return part?.split('\n').slice(1).join('\n').trim()
  }
  const summary = section(/^## +Summary[ \t]*\r?$/im)
  const approach = section(
    /^#{2,3} +(?:Approach|Implementation steps|Implementation approach|Design decisions(?: and alternatives)?)[ \t]*\r?$/im,
  )
  const check = section(/^#{2,3} +(?:Selected check|Verification|Test plan)[ \t]*\r?$/im)
  const overview = summary ? approach || summary : body
  return [
    !overview.startsWith('# ') && '## Plan',
    overview,
    files.length && '**Files to change**  \n' + files.map((file) => '`' + file + '`').join(', '),
    summary && check && '**Verification**  \n' + check,
  ]
    .filter(Boolean)
    .join('\n\n')
}
