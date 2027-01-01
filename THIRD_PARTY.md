# Third-party materials

The project license is undecided. The notices below cover specific third-party materials.

| Material | Local reference | License or notice |
| --- | --- | --- |
| Inter Variable | [Font](public/InterVariable.woff2) | [SIL Open Font License 1.1](public/Inter-LICENSE.txt) |
| Lucide icons and legacy Workspace favicon | [Favicon](public/workspace.svg) and `lucide-react` | [Lucide and Feather notices](public/Lucide-LICENSE.txt) |
| GitHub mark from Octicons | [SVG](src/design-system/corner/mark-github-16.svg) | [MIT license](src/design-system/corner/Octicons-LICENSE.txt) |
| Illos [Agent team](https://illos.dev/components/agent-team) | [Team card](src/design-system/AgentTeam.tsx) and [activity lanes](src/design-system/TeamLane.tsx) adapted from the [free registry package](https://illos.dev/r/components/agent-team.json) | [MIT component notice](src/design-system/Illos-LICENSE.txt) |
| Illos [Endpoint ranking](https://illos.dev/components/endpoint-ranking) and [Uptime card](https://illos.dev/components/uptime-card) | Adaptations for [ranked trends](src/design-system/RankedTrends.tsx) and [daily reliability](src/design-system/ReliabilityStrip.tsx) | [MIT component notice](src/design-system/Illos-LICENSE.txt) |
| Illos [Area chart](https://illos.dev/components/area-chart-card) and [Funnel chart](https://illos.dev/components/funnel-chart) | [Area chart](src/design-system/AreaChart.tsx), [day plot](src/design-system/IllosDayPlot.tsx), [funnel](src/design-system/FunnelChart.tsx) and [shared rendering](src/design-system/IllosField.tsx) | [MIT component notice](src/design-system/Illos-LICENSE.txt) |
| Illos [Agent approval](https://illos.dev/components/agent-approval) | [Gate](src/design-system/agent-gate.svg) and [adapted approval card](src/design-system/AgentApproval.tsx) from the [free registry package](https://illos.dev/r/components/agent-approval.json) | [MIT component notice](src/design-system/Illos-LICENSE.txt) and [Illos free illustration license](https://illos.dev/license) |
| Illos [Agent run trace](https://illos.dev/components/agent-run-trace) | [Workshop](src/design-system/agent-shop.svg), [run card and timing bars](src/design-system/RunTrace.tsx) and [adapted cart controls](src/design-system/AgentWorkshop.tsx) from the [free registry package](https://illos.dev/r/components/agent-run-trace.json) | [MIT component notice](src/design-system/Illos-LICENSE.txt) and [Illos free illustration license](https://illos.dev/license) |
| Integration logos | `@iconify-icons/logos` in [integrationIcons.ts](src/domains/workspace/integrationIcons.ts) | The package declares CC0-1.0. Product names and logos identify their respective services. |

## Dependencies

The [npm lockfile](package-lock.json) and [Cargo lockfile](backend/Cargo.lock) pin the dependency trees. Consult the license files supplied by each dependency. Keep the notices above with their corresponding assets. A compiled distribution requires its own review of the libraries and assets included in the build.

## Review before distribution

The visual design was informed by Linear. The agent reply components in `src/design-system/replies/` adapt patterns from Space. Confirm the provenance and redistribution permissions for those implementations and any reused material before a public release. Keep design research, provider screenshots and third-party source captures out of the repository.

## GitHub Spec Kit

The [offline factory resources](backend/src/factory/spec-kit) use GitHub Spec Kit
[v1.5.1](https://github.com/github/spec-kit/tree/76b80b5f439b7413978c2b28c752a09f92918b3e)
under the [MIT license](backend/src/factory/spec-kit/LICENSE). The four document
templates are upstream originals. The workflow excerpts identify their upstream
files and line ranges.

The [native adapter](backend/src/factory/native) bundles the unmodified Codex
specify, clarify, plan, checklist, tasks, analyze and implement skills from the same
MIT-licensed revision, along with the two Bash prerequisites for implementation.
Intake uses read-only Codex skill turns. Span supplies the templates and feature
documents, handles file operations and keeps repository hooks and scripts disabled.
To reproduce them, run `specify init generated --integration codex --script sh --non-interactive`
with that version in an empty directory. Each generated `.agents/skills/speckit-<name>/SKILL.md`
is stored as `<name>.md`. The generated `.specify/scripts/bash/check-prerequisites.sh`
and `common.sh` are stored with an additional `.in` suffix. Only the disposable copy
receives the runnable prerequisite check. Span omits extension hooks and Git setup.
