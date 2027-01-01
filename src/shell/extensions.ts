import { lazy, type ComponentType, type ReactNode } from 'react'
import { Bot, CodeXml, Factory, Network, Plus, Workflow, type LucideIcon } from 'lucide-react'
import type { RecordItem } from '../workspace'

export type ExtensionProps = { items: RecordItem[]; now: number; query?: string; children?: ReactNode }

type Extension = {
  key: string
  label: string
  icon: LucideIcon
  contributor?: boolean
  view: ComponentType<ExtensionProps>
  listing?: {
    summary: string
    access: string
    settings: string
    installed: boolean
    release: string
  }
}

// The catalog is always reachable. Only listed extensions can be added or removed.
export const extensions: Extension[] = [
  {
    key: 'infrastructure',
    label: 'Infrastructure',
    icon: Network,
    view: lazy(() => import('../domains/operations/Infrastructure.tsx')),
    listing: {
      summary: 'Explore service dependencies, investigate alerts and check incident recovery.',
      access: 'Reads configured clusters and telemetry. Manage collectors in Infrastructure settings.',
      settings: '#/infrastructure?view=integrations',
      installed: true,
      release: 'Explore multiple clusters and filter topology by environment.',
    },
  },
  {
    key: 'factory',
    label: 'Software factory',
    icon: Factory,
    contributor: true,
    view: lazy(() => import('../domains/factory/Factory.tsx')),
    listing: {
      summary: 'Turn a ticket into a specification, a tested change and a reviewable patch.',
      access:
        'Uses selected tasks, agents and repositories. Runs and local branch creation require approval.',
      settings: '#/integrations?view=repositories',
      installed: true,
      release: 'Review specifications, test recordings and delivery evidence in each session.',
    },
  },
  {
    key: 'code-intelligence',
    label: 'Code intelligence',
    icon: CodeXml,
    contributor: true,
    view: lazy(() => import('../domains/workspace/code/CodeIntelligence.tsx')),
    listing: {
      summary: 'Explore the code graph, trace calls and see which functions and tests a change could affect.',
      access:
        'Indexes committed files and CODEOWNERS locally. Optional AI analysis sends sampled code metadata and document headings to your selected provider.',
      settings: '#/integrations?view=repositories',
      installed: false,
      release: 'Map JavaScript, TypeScript and Rust dependencies and ask your agent about the architecture.',
    },
  },
  {
    key: 'agent-studio',
    label: 'Agent Studio',
    icon: Bot,
    contributor: true,
    view: lazy(() => import('../domains/workspace/AgentStudio.tsx')),
    listing: {
      summary: 'Create reusable agent profiles, test instructions and start a workflow.',
      access:
        'Saves profiles in this workspace. Playground tests send the instructions and your input to the selected provider.',
      settings: '#/integrations',
      installed: false,
      release: 'Create a custom profile or adapt one of five starter agents.',
    },
  },
  {
    key: 'workflow-builder',
    label: 'Workflow Builder',
    icon: Workflow,
    contributor: true,
    view: lazy(() => import('../domains/workspace/WorkflowBuilder.tsx')),
    listing: {
      summary: 'Edit your existing automations as workflows with triggers, agents and review steps.',
      access: 'Uses the sources you confirm for each automation. Scheduled runs can use provider quota.',
      settings: '#/integrations',
      installed: false,
      release: 'Edit existing schedules visually and add a conditional second agent.',
    },
  },
  {
    key: 'extensions',
    label: 'Browse extensions',
    icon: Plus,
    contributor: true,
    view: lazy(() => import('./ExtensionCatalog.tsx')),
  },
]
