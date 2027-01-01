export function replyLink(href?: string) {
  if (!href) return
  if (/^#\/[\w-]+(?:\/[\w.-]+)?$/.test(href)) return { href }
  if (/^#\/knowledge\?node=(?:[\w.*~-]|%[0-9a-fA-F]{2})+$/.test(href)) return { href }
  if (!/^https?:\/\//i.test(href) || !URL.canParse(href)) return
  const url = new URL(href)
  if (url.username || url.password) return
  return { href: url.href, target: '_blank', rel: 'noopener noreferrer' }
}
