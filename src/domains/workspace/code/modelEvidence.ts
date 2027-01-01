import type { Entry, Model } from './projection'
import type { Concept } from './understanding'

export const declarationGuidance = `Use kind "Domain model" for a business entity, aggregate or value object backed by a concrete declaration. Its FIRST evidence ID must be a non-test class, interface, type, struct or enum. Additional evidence may cite directly related operations. One model per primary declaration. Exclude UI props, generic wrappers, API transport, configuration and storage details. "Domain" means a business capability, "Data" a data store. Explain what the model represents and why in the summary. Never invent fields or behavior.`
export const modelGuidance =
  declarationGuidance + ' Leave direct links between two domain models to the separate field scan.'

export function declaration(kind: string, test: boolean) {
  return !test && ['class', 'interface', 'struct', 'type', 'enum'].includes(kind)
}

export function modelCandidates(model: Model, prior: Concept[] = []) {
  const used = new Set(prior.filter((n) => n.kind === 'Domain model').map((n) => n.evidence[0]))
  const byFile = new Map<string, Entry[]>()
  for (const row of model.layers.Symbols) {
    const s = row.symbol!
    if (!declaration(s.kind, s.test) || used.has(s.id)) continue
    const path = row.file!.path
    if (!byFile.has(path)) byFile.set(path, [])
    byFile.get(path)!.push(row)
  }
  // Give reused domain files several places without letting one file fill the prompt.
  const rank = (file: Entry) =>
    Math.log2(1 + (model.incoming.get(file.id)?.length ?? 0)) +
    (/\b(domain|models?|entities|types|schema)\b/i.test(file.file!.path) ? 4 : 0) -
    (/\b(ui|design-system|components)\b/i.test(file.file!.path) ? 6 : 0)
  const groups = model.layers.Files.filter((file) => byFile.has(file.file!.path))
    .sort((a, b) => rank(b) - rank(a))
    .map((file) => byFile.get(file.file!.path)!)
  const preferred = groups.slice(0, 16)
  return [
    ...preferred.flatMap((group) => group.slice(0, 4)),
    ...groups.slice(16).map((group) => group[0]),
    ...preferred.flatMap((group) => group.slice(4)),
    ...groups.slice(16).flatMap((group) => group.slice(1)),
  ]
}
