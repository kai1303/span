export const levels = ['Junior', 'Mid-level', 'Senior', 'Staff', 'Principal'] as const

function skill<K extends string>(
  id: K,
  name: string,
  axis: string,
  expectations: [string, string, string, string, string],
) {
  return { id, name, axis, expectations }
}

export const skills = [
  skill('technical', 'Technical expertise', 'Expertise', [
    'Uses language fundamentals and debugs common issues with guidance.',
    'Implements features independently and diagnoses production problems.',
    'Resolves deep domain problems and improves performance with measurements.',
    'Sets technical standards and evaluates tools across multiple systems.',
    'Guides long-term technology investments and builds expertise across the organization.',
  ]),
  skill('design', 'System design', 'Design', [
    'Explains existing components and follows established patterns.',
    'Designs feature APIs and schemas and explains the trade-offs.',
    'Designs services for scale, security, cost and failure recovery.',
    'Defines boundaries between teams and leads complex migrations.',
    'Sets an architectural direction that supports long-term business goals.',
  ]),
  skill('quality', 'Code quality', 'Quality', [
    'Writes readable code, adds basic tests and applies review feedback.',
    'Tests edge cases and refactors code to make changes easier.',
    'Addresses technical debt and provides reviews that improve maintainability.',
    'Establishes shared libraries, test strategies and tooling across teams.',
    'Directs investments that improve engineering quality across the organization.',
  ]),
  skill('solving', 'Problem solving', 'Problem solving', [
    'Investigates well-defined problems and asks for help with specific findings.',
    'Finds root causes in unfamiliar code and compares possible fixes.',
    'Tests assumptions in ambiguous problems and prevents recurring failures.',
    'Coordinates solutions to systemic problems across team boundaries.',
    'Identifies strategic risks and resolves high-impact problems under uncertainty.',
  ]),
  skill('ownership', 'Ownership', 'Ownership', [
    'Follows through on assigned work and raises blockers promptly.',
    'Owns a feature through rollout and production support.',
    'Takes responsibility for project outcomes, risks and production health.',
    'Closes ownership gaps and leads cross-team initiatives to completion.',
    'Takes responsibility for long-term engineering outcomes and strategic risk.',
  ]),
  skill('delivery', 'Delivery', 'Delivery', [
    'Completes scoped tasks with support and communicates progress.',
    'Breaks features into steps, estimates them and delivers independently.',
    'Plans complex projects, negotiates scope and manages dependencies.',
    'Resolves bottlenecks and coordinates delivery across several teams.',
    'Aligns major engineering investments with priorities and improves how teams deliver.',
  ]),
  skill('communication', 'Communication', 'Communication', [
    'Asks clear questions, shares progress and listens to feedback.',
    'Documents decisions and explains solutions to peers.',
    'Facilitates trade-off discussions with engineering and product partners.',
    'Resolves disagreement across teams and presents proposals to leadership.',
    'Explains strategic choices to executives and creates organization-wide alignment.',
  ]),
  skill('leadership', 'Leadership', 'Leadership', [
    'Seeks feedback, applies it and shares lessons with teammates.',
    'Helps peers and onboards new colleagues.',
    'Mentors engineers, leads technical initiatives and improves team practices.',
    'Develops senior engineers and builds communities across teams.',
    'Develops technical leaders and shapes engineering culture across the organization.',
  ]),
  skill('impact', 'Product & business impact', 'Impact', [
    'Explains the user problem behind a task and checks acceptance criteria.',
    'Connects feature choices to a user need and verifies the result after release.',
    'Works with product partners to prioritize outcomes and measure project impact.',
    'Helps multiple teams prioritize opportunities using customer evidence and costs.',
    'Shapes company strategy by connecting technology investments to sustained business outcomes.',
  ]),
  skill('operations', 'Operational excellence', 'Operations', [
    'Uses logs, follows runbooks and escalates incidents safely.',
    'Instruments features, investigates alerts and verifies rollbacks.',
    'Leads incident response and improves service reliability, security and cost.',
    'Establishes shared reliability objectives and incident practices across teams.',
    'Sets organizational resilience priorities and balances operational risk against investment.',
  ]),
]
export type SkillId = (typeof skills)[number]['id']
