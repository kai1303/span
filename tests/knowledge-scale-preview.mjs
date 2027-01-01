import { preview } from 'vite'
import { scaleData } from './knowledge-scale-data.mjs'

// Let the preview show precisely what the browser retrieved. No upstream API,
// model calls, tools or writes. Only echo the bounded evidence, never history.
async function previewEvidence(req, res) {
  try {
    let body = ''
    req.setEncoding('utf8')
    for await (const chunk of req) {
      body += chunk
      if (body.length > 128000) return res.writeHead(413).end()
    }
    const { context } = JSON.parse(body)
    const trace = context?.graphTrace
    const lines = ['**Local retrieval preview** · Synthetic data · No model call']
    const steps = trace?.path ?? []
    if (trace?.unavailable) lines.push('No matching graph evidence.')
    else {
      if (trace?.origin) lines.push('**' + trace.origin.title + '**')
      for (const r of context?.records ?? []) {
        if (r.environment) lines.push([r.title, r.environment, r.outcome].filter(Boolean).join(' · '))
      }
      if (steps.length)
        lines.push(
          steps
            .map((step, i) => i + 1 + '. ' + step.from.title + ' → ' + step.relation + ' → ' + step.to.title)
            .join('\n'),
        )
      if (context?.knowledge?.length)
        lines.push(
          '**Source excerpts**',
          context.knowledge.map((c) => '- ' + c.title + ' · ' + c.quote).join('\n'),
        )
      if (trace?.partial) lines.push('Partial graph trace.')
      if (lines.length === 1)
        lines.push(
          'Attach Knowledge and ask about a named node, for example “Did REQ-00001 ship to production?”',
        )
    }
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify({ text: lines.join('\n\n') }) + '\n{"done":true}\n')
  } catch {
    res.writeHead(400).end()
  }
}

export async function previewScale(count, port) {
  const fixture = scaleData(count)
  const {
    data,
    development: { pulls },
    claims,
  } = fixture
  const repos = [...new Set(pulls.map((p) => p.repo))]
  const github = {
    selection: { flow: true, insights: true, repos },
    samples: repos.map((repo) => ({ repo, flow: pulls.filter((p) => p.repo === repo) })),
  }
  const knowledge = { claims, available: [], selection: null, last: null, next: null }
  return preview({
    configFile: false,
    preview: { host: '127.0.0.1', port, strictPort: true, cors: false },
    plugins: [
      {
        name: 'synthetic-knowledge',
        configurePreviewServer({ middlewares }) {
          middlewares.use((req, res, next) => {
            const path = new URL(req.url, 'http://localhost').pathname
            if (req.method === 'POST' && path === '/api/v1/workspaces/personal/answers')
              return void previewEvidence(req, res)
            if (req.method !== 'GET' && req.method !== 'HEAD') {
              res.writeHead(405).end()
              return
            }
            if (!path.startsWith('/api/') && path !== '/fixture.json') return next()
            const body =
              path === '/fixture.json'
                ? fixture
                : path.endsWith('/pull-requests')
                  ? github
                  : path.endsWith('/ai-sync')
                    ? { version: 1, knowledge }
                    : path.endsWith('/knowledge') || path.endsWith('/knowledge/timeline')
                      ? claims
                      : path.endsWith('/infrastructure')
                        ? { status: 'disabled' }
                        : path.endsWith('/workspaces/personal')
                          ? { revision: 1, data }
                          : {}
            res.writeHead(200, {
              'Content-Type': 'application/json',
              'Cache-Control': 'no-store',
              ETag: '"1"',
            })
            res.end(JSON.stringify(body))
          })
        },
      },
    ],
  })
}
if (import.meta.main) {
  const count = Number(process.argv[2] ?? 10000)
  const server = await previewScale(count, Number(process.argv[3] ?? 5371))
  console.log(
    'Synthetic read-only preview, ' +
      count +
      ' changes. ' +
      server.resolvedUrls.local[0] +
      '?role=em#/knowledge',
  )
}
