import {
  Box,
  Boxes,
  Diamond,
  Braces,
  Brackets,
  Component,
  Database,
  FileCode2,
  FlaskConical,
  List,
  Network,
  PanelsTopLeft,
  Server,
  SquareFunction,
  Variable,
  Workflow,
  type LucideIcon,
} from 'lucide-react'
import type { Entry } from './projection'
import type { Concept } from './understanding'

export const callHeadings = { incoming: 'Called by', outgoing: 'Calls' }

export function callRelation(focus?: Entry, peer?: Entry) {
  if (!focus?.symbol || !peer?.symbol) return
  const incoming = peer.targets.includes(focus.id)
  const outgoing = focus.targets.includes(peer.id)
  if (incoming && outgoing) return 'Mutual calls'
  if (incoming) return 'Calls ' + focus.name
  if (outgoing) return 'Called by ' + focus.name
}

const icons: Record<string, LucideIcon> = {
  function: SquareFunction,
  method: Brackets,
  test: FlaskConical,
  class: Box,
  struct: PanelsTopLeft,
  interface: Component,
  type: Braces,
  variable: Variable,
  enum: List,
  module: Boxes,
  file: FileCode2,
  Domain: Boxes,
  'Domain model': Diamond,
  Service: Network,
  Workflow,
  Data: Database,
  Infrastructure: Server,
}

export function codeKind(entry?: Entry, concept?: Concept) {
  const symbol = entry?.symbol
  const kind = entry
    ? symbol
      ? symbol.test && symbol.kind === 'function'
        ? 'test'
        : symbol.kind
      : entry.file
        ? 'file'
        : 'module'
    : concept?.kind
  if (!kind) return
  return { label: kind[0].toUpperCase() + kind.slice(1), icon: icons[kind] ?? Braces }
}
