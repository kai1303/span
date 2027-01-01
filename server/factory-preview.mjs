import { accessSync, constants, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { preview } from 'vite'
import { isolatedWorkspace } from '../tests/rest-fixture.mjs'

// Isolated APIs resolve Codex on PATH so automated tests can supply their own fixture.
// Only a live preview should put the signed-in desktop CLI first.
export function desktopCodexPath(roots = ['/Applications', join(homedir(), 'Applications')]) {
  for (const root of roots) {
    for (const bundle of [
      'ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex',
      'Codex.app/Contents/Resources/codex',
    ]) {
      const cli = join(root, bundle)
      try {
        accessSync(cli, constants.X_OK)
        if (statSync(cli).isFile()) return [dirname(cli), process.env.PATH].filter(Boolean).join(delimiter)
      } catch {
        // Try the next desktop installation.
      }
    }
  }
  throw Error('Install ChatGPT or Codex desktop to run the live Factory preview.')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.env.PATH = desktopCodexPath()
  accessSync('dist/index.html', constants.R_OK)
  accessSync('backend/target/release/workspace-api', constants.X_OK)
  const target = 'http://127.0.0.1:5188'
  const closed = Promise.withResolvers()
  let server
  const workspace = isolatedWorkspace(async () => {
    server = await preview({
      configFile: false,
      plugins: [
        {
          name: 'close-factory-workspace',
          closePreviewServer() {
            // Vite exits after this hook on SIGTERM. Let the API stop and ClickHouse clean up first.
            closed.resolve()
            if (server) return workspace
          },
        },
      ],
      preview: {
        host: '127.0.0.1',
        port: 49395,
        strictPort: true,
        cors: false,
        proxy: { '/api': { target, changeOrigin: true, headers: { Origin: target } } },
      },
    })
    console.log('Live Factory preview with desktop Codex. Closing it deletes this temporary workspace.')
    console.log(server.resolvedUrls.local[0] + '?role=ic#/factory')
    process.once('SIGINT', () => server.close())
    await closed.promise
  })
  await workspace
}
