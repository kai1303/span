import type { Attachment } from './attachments.ts'

export function isImage({ file }: Attachment) {
  return file.type.startsWith('image/')
}

function dataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(Error('Unable to read the screenshot.'))
    reader.readAsDataURL(blob)
  })
}

// Resize large clipboard captures locally, before encoding the JSON request.
async function screenshot(file: File, budget: number) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type))
    throw Error('Use PNG, JPEG or WebP screenshots.')
  if (file.size > 20000000) throw Error('Use screenshots smaller than 20 MB.')
  if (file.type !== 'image/webp' && file.size <= budget) return dataUrl(file)
  const bitmap = await createImageBitmap(file)
  try {
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height))
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    const ctx = canvas.getContext('2d')
    if (!ctx) throw Error('Unable to prepare the screenshot.')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    for (const quality of [0.92, 0.78, 0.55]) {
      const url = canvas.toDataURL('image/jpeg', quality)
      if (url.length < (budget * 4) / 3) return url
    }
    throw Error('Crop the screenshot or send fewer images together.')
  } finally {
    bitmap.close()
  }
}

export async function chatImages(attachments: Attachment[]) {
  if (!attachments.length) return
  if (attachments.length > 4) throw Error('Attach up to four screenshots at a time.')
  const urls = []
  for (const { file } of attachments) urls.push(await screenshot(file, 2000000 / attachments.length))
  return urls
}
