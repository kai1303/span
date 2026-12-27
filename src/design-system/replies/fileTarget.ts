import type { Outputs } from './outputs.ts'

export function locateFile(files: Outputs['files'], href: string) {
  const match = /^(?:\.\/)?([^?#]+)(?:#L([1-9]\d{0,5}))?$/.exec(href)
  if (!match) return
  let path
  try {
    path = decodeURIComponent(match[1])
  } catch {
    return
  }
  if (
    !path ||
    path.startsWith('/') ||
    path.split('/').some((p) => p === '..' || p === '.') ||
    /[:\\?#]/.test(path)
  )
    return
  const index = files.findIndex((file) => file.path === path)
  if (index === -1) return
  return { index, line: match[2] ? Number(match[2]) : undefined }
}
