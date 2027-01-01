// Supply a connected agent without reading local accounts or persisting synthetic conversations.
export async function mockAgent(page) {
  await page.route('**/agents', (route) =>
    route.fulfill({ json: [{ id: 'codex', installed: true, connected: true, tools: true }] }),
  )
  await page.route('**/agents/codex/models', (route) =>
    route.fulfill({ json: [{ id: 'fixture', label: 'Fixture', default: true }] }),
  )
  await page.route('**/agents/codex/skills', (route) => route.fulfill({ json: [] }))
}

export async function mockChat(page) {
  await mockAgent(page)
  await page.route('**/agent-chats', (route) => route.fulfill({ json: [], headers: { ETag: '"1"' } }))
  await page.route('**/agent-chats/*/turns/*', (route) =>
    route.request().method() === 'PUT' ? route.fulfill({ status: 204 }) : route.abort(),
  )
}
