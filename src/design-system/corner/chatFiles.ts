import type { AgentMessage } from './agent.ts'
import type { Attachment } from './attachments.ts'

export type ChatFile = { path: string; content: string }

export function latestFiles(previous: AgentMessage[]): ChatFile[] {
  return (
    [...previous].reverse().find((m) => m.tools && !m.error && !m.pending && m.response?.outputs)?.response
      ?.outputs?.files ?? []
  )
}

export async function chatFiles(
  previous: AgentMessage[],
  attachments: Attachment[] = [],
): Promise<ChatFile[]> {
  const files = latestFiles(previous).map(({ path, content }) => ({ path, content }))
  if (files.length + attachments.length > 20) throw Error('Use up to 20 text files per chat.')
  for (const { file } of attachments) {
    if (files.some((f) => f.path.toLowerCase() === file.name.toLowerCase()))
      throw Error('A file named ' + file.name + ' is already in this chat. Rename it or start a new chat.')
    if (file.size > 32000) throw Error('Tools accepts text files up to 32 KB each.')
    let content: string
    try {
      content = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer())
      if (content.includes('\0')) throw Error()
    } catch {
      throw Error('Tools needs UTF-8 text. Remove ' + file.name + ' to continue.')
    }
    files.push({ path: file.name, content })
  }
  return files
}
