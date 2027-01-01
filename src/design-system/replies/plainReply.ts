// The plain-text fallback can run while a diagram is still streaming or if the
// Markdown bundle failed to load. Keep the surrounding answer readable.
export function plainReply(text: string) {
  let fence = ''
  const lines: string[] = []
  for (const line of text.split('\n')) {
    const marker = line.replace(/^[\s>]*/, '').trimEnd()
    if (fence) {
      if (marker.startsWith(fence) && /^(`+|~+)$/.test(marker)) fence = ''
      continue
    }
    fence = /^(`{3,}|~{3,})\s*mermaid\b/i.exec(marker)?.[1] ?? ''
    lines.push(fence ? 'Couldn’t display this diagram.' : line)
  }
  return lines.join('\n')
}
