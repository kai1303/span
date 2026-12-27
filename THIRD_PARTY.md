# Third-party materials

The project license is undecided. The notices below cover specific third-party materials.

| Material | Local reference | License or notice |
| --- | --- | --- |
| Inter Variable | [Font](public/InterVariable.woff2) | [SIL Open Font License 1.1](public/Inter-LICENSE.txt) |
| Lucide icons and legacy Workspace favicon | [Favicon](public/workspace.svg) and `lucide-react` | [Lucide and Feather notices](public/Lucide-LICENSE.txt) |
| GitHub mark from Octicons | [SVG](src/design-system/corner/mark-github-16.svg) | [MIT license](src/design-system/corner/Octicons-LICENSE.txt) |
| Integration logos | `@iconify-icons/logos` in [integrationIcons.ts](src/domains/workspace/integrationIcons.ts) | The package declares CC0-1.0. Product names and logos identify their respective services. |

## Dependencies

The [npm lockfile](package-lock.json) and [Cargo lockfile](backend/Cargo.lock) pin the dependency trees. Consult the license files supplied by each dependency. Keep the notices above with their corresponding assets. A compiled distribution requires its own review of the libraries and assets included in the build.

## Review before distribution

The visual design was informed by Linear. The agent reply components in `src/design-system/replies/` adapt patterns from Space. Confirm the provenance and redistribution permissions for those implementations and any reused material before a public release. Keep design research, provider screenshots and third-party source captures out of the repository.
