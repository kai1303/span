# Stakeholders

Agents must read this file before changing anything in this directory.

- Keep engagement mapping, review queues and decision validation in domain.ts.
- Preserve unassessed stakeholders and exclude completed or canceled work from pending reviews.
- Link owners and participants by ID. Use shared components and avoid direct database access here.
- Keep components small and test policy changes with tests/stakeholders.test.mjs.
