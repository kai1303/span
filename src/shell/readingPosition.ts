import type { AgentSource } from './agentContext.ts'
import { currentBodyLimit } from './agentFacts.ts'

// Inspect only record markers and the active document editor. Never send browser markup.
export function atReadingPosition(source: AgentSource): AgentSource {
  const { item } = source
  if (item) {
    if (item.kind !== 'document' || source.surface || item.body.length <= currentBodyLimit) return source
    const article = document.querySelector<HTMLElement>('.ed-detail[data-document]')
    if (article?.dataset.document !== item.id) return source
    const pane = article.closest('.scroll')
    const editor = article.querySelector('.vx-prose[aria-label="Description"]')
    if (!pane || !editor) return source
    const bounds = pane.getBoundingClientRect()
    // Anchor the excerpt in the record itself so widgets, placeholders and other UI never become evidence.
    let offset = 0
    for (const block of editor.children) {
      const rect = block.getBoundingClientRect()
      if (rect.top >= bounds.bottom) break
      const text = block.textContent?.trim().slice(0, 80)
      if (!text) continue
      const start = item.body.indexOf(text, offset)
      if (start < 0) continue
      if (rect.bottom > bounds.top) return { ...source, readingOffset: start }
      offset = start + text.length
    }
    return source
  }
  const pane = document.querySelector('main.pane > .scroll:not([hidden])')
  if (!pane || source.page.key === 'hiring') return source
  const bounds = pane.getBoundingClientRect()
  const visible = new Set<string>()
  const picked = new Set<string>()
  for (const row of pane.querySelectorAll<HTMLElement>('[data-record-row], [data-inbox-id]')) {
    const id = row.dataset.recordRow ?? row.dataset.inboxId
    if (!id || row.closest('[inert], [hidden], [aria-hidden="true"]')) continue
    const rect = row.getBoundingClientRect()
    if (!rect.width || !rect.height) continue
    if (row.hasAttribute('data-picked')) picked.add(id)
    if (
      rect.bottom > bounds.top &&
      rect.top < bounds.bottom &&
      rect.right > bounds.left &&
      rect.left < bounds.right
    )
      visible.add(id)
  }
  return { ...source, visible, picked }
}
