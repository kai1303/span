import { codeLanguage } from '../replies/code/codeLanguage.ts'

// Keep the portable Markdown text as the single source of truth for undo,
// queues, edits and saved turns. The editor displays only the code inside each fence.
export function codeRanges(text: string) {
  const ranges = []
  const fences = /^```([\w+.-]*)[ \t]*\n([\s\S]*?)^```[ \t]*$/gm
  for (const match of text.matchAll(fences)) {
    const code = match[2].replace(/\n$/, '')
    ranges.push({
      from: match.index,
      to: match.index + match[0].length,
      code,
      language: codeLanguage(code, match[1]),
    })
  }
  return ranges
}

export function pastedCode(text: string) {
  if (text.includes('```')) return
  const language = codeLanguage(text)
  if (language === 'text') return
  // Avoid wrapping ordinary prose beginning with "select", "let" or "git".
  if (language === 'sql' && !/\b(from|where|join|as|table|index)\b|^\s*select\s+[\d*'"]|;\s*$/i.test(text))
    return
  if (language === 'javascript' && !/[=({;]|\bfrom ['"]/.test(text)) return
  if (language === 'bash' && !/[\n$]|^#!| -|https?:/.test(text)) return
  return language
}
