import type { DragEvent } from 'react'

// Previews stay local. Only explicit Tools mode can send bounded text copies.
export type Attachment = { id: string; file: File }

export function attachments(files: FileList | readonly File[]): Attachment[] {
  return Array.from(files, (file) => ({ id: crypto.randomUUID(), file }))
}

export function fileSize(bytes: number) {
  if (bytes < 1024) return bytes + ' B'
  const unit = bytes < 1024 ** 2 ? 'KB' : bytes < 1024 ** 3 ? 'MB' : 'GB'
  const size = bytes / { KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3 }[unit]
  return Number(size.toFixed(size < 10 ? 1 : 0)) + ' ' + unit
}

// Capture before the inline mention editor consumes drops. Other drags keep
// their usual behavior, including text selection inside the composer.
export function fileDropHandlers(
  add: ((files: FileList) => void) | undefined,
  highlight: (active: boolean) => void,
) {
  if (!add) return {}
  function accept(event: DragEvent<HTMLDivElement>) {
    if (!event.dataTransfer.types.includes('Files')) return false
    event.preventDefault()
    event.stopPropagation()
    return true
  }
  return {
    onDragOverCapture(event: DragEvent<HTMLDivElement>) {
      if (!accept(event)) return
      event.dataTransfer.dropEffect = 'copy'
      highlight(true)
    },
    onDragLeave(event: DragEvent<HTMLDivElement>) {
      if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return
      highlight(false)
    },
    onDropCapture(event: DragEvent<HTMLDivElement>) {
      if (!accept(event)) return
      highlight(false)
      if (event.dataTransfer.files.length) add(event.dataTransfer.files)
    },
  }
}
