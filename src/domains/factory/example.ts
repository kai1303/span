import type { Board, Run } from './model.ts'
import { defaults } from './factoryProfiles.ts'

export function sampleFactory(now: number): Board {
  const path = '/example/search'
  const run: Run = {
    id: 'example-482',
    task: 'trace',
    title: 'Trace slow searches',
    path,
    created: now - 420000,
    check: 'node',
    stage: 'review',
    tree: 'example-search-tree',
    specKit: {
      version: '1.5.1',
      request: {
        ticket: 'trace',
        title: 'Trace slow searches',
        description: 'Measure slow lookups without recording search text.',
      },
      approved: 1,
      revisions: [
        {
          feedback: '',
          documents: {
            research:
              'The lookup in `src/search.ts` returns results directly. The team measures slow lookups above 250 ms.',
            spec: '## Trace slow searches\n\n**FR-001** Log elapsed time when a lookup exceeds 250 ms.\n\n**FR-002** Never include search text. Return the original results.\n\n### Acceptance criteria\n\n- At 250 ms, expect no entry.\n- At 251 ms, expect one entry containing only the duration.',
            plan: 'Time `index.lookup` with the monotonic clock. Verify both boundary cases with `node --test`.',
            tasks:
              '- [ ] T001 Test the 250 ms boundary in `tests/search.test.ts` (FR-001).\n- [ ] T002 Instrument `src/search.ts` and omit query text (FR-001, FR-002).',
            analysis: 'Both requirements map to implementation tasks. Verify the log payload explicitly.',
            questions: '',
          },
        },
      ],
      review:
        '**FR-001** The comparison uses a strict greater-than test.\n\n**FR-002** Only elapsed time is logged. The patch preserves the result. No new test appears in the diff for T001.',
    },
    base: '2a7f1c6',
    summary:
      'Record query duration when a search exceeds 250 ms. Log elapsed time without recording the search text.',
    events: [
      'Prepared a clean copy of 2a7f1c6',
      'Restricted coding session started',
      'File edit · completed',
      'Checks passed. Ready for review.',
    ],
    checks: 'Git patch check and node --test passed.\n12 tests passed · 0 failed',
    error: '',
    branch: '',
    patch: `diff --git a/src/search.ts b/src/search.ts
index d9fc8a1..87adb51 100644
--- a/src/search.ts
+++ b/src/search.ts
@@ -6,3 +6,7 @@
 export async function search(query: string) {
-  return index.lookup(query)
+  const start = performance.now()
+  const result = await index.lookup(query)
+  const elapsed = performance.now() - start
+  if (elapsed > 250) log.info('Slow search', { elapsed })
+  return result
 }
`,
  }
  return {
    version: 0,
    factoryProfiles: {
      ...defaults,
      models: { fast: { intake: { model: 'gpt-6.3-astra', effort: 'high' } } },
    },
    runLimit: 4,
    queue: [],
    repositories: [path],
    runs: [
      run,
      {
        ...run,
        specKit: undefined,
        id: 'example-471',
        task: 'index',
        created: now - 7200000,
        title: 'Benchmark index lookup',
        stage: 'approved',
        branch: 'span/example-471',
        patch: '',
        summary: 'Added a benchmark for the index lookup.',
        events: ['Checks passed.', 'Local branch created.'],
      },
    ],
  }
}

const titles = [
  'Fix duplicate mentions',
  'Cache repository metadata',
  'Preserve draft comments',
  'Add keyboard navigation',
  'Check empty project names',
  'Restore sidebar position',
  'Retry interrupted uploads',
  'Paginate activity history',
  'Log workspace imports',
  'Group related alerts',
  'Fix stale avatar previews',
  'Speed up task filtering',
  'Handle empty comments',
  'Expose build duration',
  'Keep selection after sorting',
  'Add usage metrics',
]

// Keep the extra sessions confined to the read-only graph example.
const phases = ['preparing', 'coding', 'checking', 'review', 'approved'] as const
const activity = [
  'Preparing a clean checkout',
  'Restricted coding session started',
  'Inspecting changes and running checks',
  'Checks passed. Ready for review.',
  'Local branch created.',
]
// Stagger each lane independently. The two inspectable Runs fixtures stay fixed.
const initial = [4, 3, 2, 1, 0, 3, 2, 1, 0, 3, 2, 1, 0, 0, -1, -1]
const starts = [0, 190, 940, 555, 45, 2970, 2120, 2460, 3680, 5030, 4580, 4050, 6670, 8600, 1050, 4820]
export const replayDuration = 22000

// Interleave the example sessions around the rim and alternate adjacent lanes.
export function sampleSlot(slot: number, stage: number) {
  const count = titles.length + 2
  const lane = (slot * 5 + 3) % count
  const index = stage % 2 && lane > 0 && lane < count - 1 ? lane + (lane % 2 ? 1 : -1) : lane
  return index
}

export const handoffs = initial
  .flatMap((phase, i) => {
    let at = starts[i]
    return phases.flatMap((_, step) => {
      if (step <= phase) return []
      const event = { at, i, step }
      at += (step ? 1950 : 0) + 1080 + ((i * 61 + step * 71) % 330)
      return [event]
    })
  })
  .sort((a, b) => a.at - b.at)

// The read-only example has no persisted agent turns.
export function sampleTraceTiming(index: number) {
  const durations = [1200, 4100, 2450, 1600, 340]
  return { start: durations.slice(0, index).reduce((sum, ms) => sum + ms, 0), ms: durations[index] }
}

export function sampleSessions(runs: Run[], elapsed = 0) {
  const progress = [...initial]
  for (const event of handoffs) {
    if (event.at > elapsed) break
    progress[event.i] = event.step
  }
  const examples = titles.flatMap((title, i): Run[] => {
    const phase = progress[i]
    if (phase < 0) return []
    const id = 'SF-' + (600 - i)
    return [
      {
        ...runs[0],
        specKit: undefined,
        id,
        title,
        task: id,
        created: runs[0].created + (i + 1) * 1000,
        stage: phases[phase],
        events: activity.slice(0, phase + 1),
        summary: '',
        checks: phase >= 3 ? 'Git patch check and node --test passed.' : '',
        branch: phase === 4 ? 'span/' + id : '',
        patch: '',
        base: phase ? '2a7f1c6' : '',
      },
    ]
  })
  return [...runs, ...examples]
}

export function sampleTestingReply(run: Run) {
  if (run.id !== 'example-482') return
  return 'All 12 tests passed. The patch logs only elapsed time, but I couldn’t verify the 250 ms cutoff. The test suite needs cases at 250 ms and 251 ms.'
}

// Synthetic evidence belongs only to the example search ticket.
export function sampleBriefings(run: Run): import('./knowledge.ts').Briefing[] {
  if (run.id !== 'example-482') return []
  return [
    {
      at: run.created,
      revision: 12,
      turns: [0, 1, 2, 3],
      unavailable: 0,
      sources: [
        {
          source: {
            kind: 'decision',
            id: 'redact',
            title: 'Keep search text out of logs',
            rationale: 'Searches can contain customer details.',
          },
          uses: [
            { turn: 1, action: 'T002 logs only elapsed time and leaves the search result unchanged.' },
            { turn: 3, action: 'Checked the log payload against FR-002.' },
          ],
        },
        {
          source: {
            session: 'example-471',
            ticket: 'index',
            title: 'Benchmark index lookup',
            declarations: [{ name: 'lookup', change: 'edited' }],
          },
          uses: [{ turn: 2, action: 'T001 checks the 250 ms threshold at 250 and 251 ms.' }],
        },
        { source: { finding: 'Missing coverage', count: 2 }, uses: [] },
      ],
    },
  ]
}
