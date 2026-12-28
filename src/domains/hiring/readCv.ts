const maxText = 80000
export async function openPdf(bytes: Uint8Array) {
  const [pdf, worker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ])
  pdf.GlobalWorkerOptions.workerSrc = worker.default
  return pdf.getDocument({ data: bytes, useWorkerFetch: false })
}
export async function pdfText(bytes: Uint8Array) {
  const task = await openPdf(bytes)
  try {
    const doc = await task.promise
    if (doc.numPages > 30) throw Error('Use a CV with at most 30 pages.')
    const pages = []
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n)
      const text = await page.getTextContent()
      const line = text.items
        .map((i) => ('str' in i ? i.str + (i.hasEOL ? '\n' : ' ') : ''))
        .join('')
        .replace(/[ \t]+/g, ' ')
        .trim()
      pages.push(line)
      page.cleanup()
    }
    return pages.join('\n\n')
  } finally {
    await task.destroy()
  }
}
async function wordText(bytes: Uint8Array) {
  const { unzipSync, strFromU8 } = await import('fflate')
  const path = 'word/document.xml'
  const xml = unzipSync(bytes, {
    filter: (f) => f.name === path && f.originalSize > 0 && f.originalSize <= 4000000,
  })[path]
  if (!xml || xml.length > 4000000) throw Error()
  const source = strFromU8(xml)
  if (/<!DOCTYPE/i.test(source)) throw Error()
  const doc = new DOMParser().parseFromString(source, 'application/xml')
  if (doc.querySelector('parsererror')) throw Error()
  return Array.from(doc.getElementsByTagNameNS('*', 'p'), (p) =>
    Array.from(p.getElementsByTagNameNS('*', 't'), (t) => t.textContent).join(''),
  ).join('\n')
}
export async function readCv(file: File) {
  if (!/\.(pdf|docx|txt)$/i.test(file.name) || file.size > 8 * 1024 * 1024)
    throw Error('Choose a PDF, DOCX or TXT file up to 8 MB.')
  let raw: string
  try {
    const bytes = new Uint8Array(await file.arrayBuffer())
    raw = /\.pdf$/i.test(file.name)
      ? await pdfText(bytes)
      : /\.docx$/i.test(file.name)
        ? await wordText(bytes)
        : new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw Error(
      'Could not read the file. Use an unlocked text PDF (up to 30 pages), DOCX or UTF-8 text, or paste the CV.',
    )
  }
  const text = raw
    .replace(/\r\n?/g, '\n')
    .replace(/\u0000/g, '')
    .trim()
  if (!text) throw Error('No selectable text found. Paste the CV text or use a searchable PDF.')
  if (text.length > maxText)
    throw Error('This CV exceeds 80,000 characters. Paste the relevant sections instead.')
  return text
}
