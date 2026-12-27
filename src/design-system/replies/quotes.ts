import type { Element, ElementContent, Root } from 'hast'
export type CarouselBlock = { title: string; cards: { id: string; title: string; body: string }[] }
declare module 'hast' {
  interface ElementData {
    spaceCarousel?: CarouselBlock
  }
}
function inlineText(nodes: ElementContent[]): string {
  return nodes
    .map((node) =>
      node.type === 'text' ? node.value : node.type === 'element' ? inlineText(node.children) : '',
    )
    .join('')
}

function carouselFromQuote(quote: Element) {
  const elements = quote.children.filter((child) => child.type === 'element')
  const [heading, list] = elements
  if (elements.length !== 2 || heading?.tagName !== 'p' || list?.tagName !== 'ul') return
  const match = /^\[!CAROUSEL\][ \t]+([^\n]+)$/.exec(inlineText(heading.children))
  if (!match) return
  const entries = list.children.filter((child) => child.type === 'element')
  if (entries.length > 10 || !entries.length) return
  const cards = []
  for (const entry of entries) {
    const [label, ...description] = entry.children
    if (entry.tagName !== 'li' || label?.type !== 'element' || label.tagName !== 'strong') return
    cards.push({
      id: String(cards.length + 1),
      title: inlineText(label.children),
      body: inlineText(description).trim(),
    })
  }

  if (cards.every((c) => c.title.trim() && c.body)) return { title: match[1], cards }
}
// Only a marker at the beginning of a parsed quote is an alert. Fenced examples stay literal.
export function markAgentQuotes() {
  return (root: Root) => {
    for (const quote of root.children) {
      if (quote.type !== 'element' || quote.tagName !== 'blockquote') continue
      const carousel = carouselFromQuote(quote)
      if (carousel) {
        quote.data = { spaceCarousel: carousel }
        continue
      }
      const paragraph = quote.children.find((node) => node.type === 'element')
      if (paragraph?.tagName !== 'p') continue
      const first = paragraph.children[0]
      if (first?.type !== 'text') continue
      const marker = /^\[!(WARNING|ERROR)\][ \t]*(?:\r?\n|$)/.exec(first.value)
      if (!marker) continue
      quote.properties.dataSpaceAlert = marker[1] === 'WARNING' ? 'warning' : 'error'
      first.value = first.value.slice(marker[0].length)
      if (!first.value && paragraph.children.length === 1)
        quote.children.splice(quote.children.indexOf(paragraph), 1)
    }
  }
}
