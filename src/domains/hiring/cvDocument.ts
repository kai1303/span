import { cvPdfSchema, type CvPdf } from './model'
import { pdfText } from './readCv'

export function pdfBytes(file: CvPdf) {
  return Uint8Array.from(atob(file.base64), (ch) => ch.charCodeAt(0))
}

export function encodePdf(name: string, bytes: Uint8Array): CvPdf {
  let data = ''
  for (let i = 0; i < bytes.length; i += 32768) data += String.fromCharCode(...bytes.subarray(i, i + 32768))
  const file = cvPdfSchema.safeParse({ name, base64: btoa(data) })
  if (!file.success || !data.slice(-1028).includes('%%EOF')) throw Error('Choose a valid PDF file.')
  return file.data
}

export async function readDocument(file: File) {
  if (!/\.pdf$/i.test(file.name) || file.size > 5 * 1024 * 1024) throw Error('Choose a PDF up to 5 MB.')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const pdf = encodePdf(file.name, bytes)
  try {
    const text = (await pdfText(bytes)).trim()
    return { pdf, text }
  } catch {
    throw Error('Choose an unlocked PDF with up to 30 pages.')
  }
}

// Example workspace only. The displayed document uses the same synthetic evidence as screening.
export async function samplePdf(name: string, role: string, skills: string, text: string) {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib')
  const doc = await PDFDocument.create()
  const page = doc.addPage([595, 842])
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const regular = await doc.embedFont(StandardFonts.Helvetica)
  const ink = rgb(0.12, 0.16, 0.23)
  const blue = rgb(0.24, 0.3, 0.62)
  function line(value: string, y: number, size: number, heading = false, accent = false) {
    const font = heading ? bold : regular
    const display = value.replace(/[^\x20-\xff–—]/g, '?').slice(0, 85)
    page.drawText(display, {
      x: 48,
      y,
      size: Math.min(size, (size * 498) / Math.max(1, font.widthOfTextAtSize(display, size))),
      font,
      color: accent ? blue : ink,
    })
  }
  line('SAMPLE CV', 778, 10, true, true)
  line(name, 725, 32, true)
  line(role, 695, 16, false, true)
  page.drawLine({ start: { x: 48, y: 668 }, end: { x: 547, y: 668 }, color: blue, thickness: 1 })
  line('SKILLS', 627, 11, true, true)
  line(skills, 599, 14)
  line('EXPERIENCE', 542, 11, true, true)
  let y = 510
  for (const paragraph of text.split('\n')) {
    const heading = paragraph.includes(' · ')
    if (heading) y -= 12
    for (const part of paragraph.match(/.{1,72}(?:\s|$)/g) ?? [paragraph]) {
      line(part.trim(), y, heading ? 15 : 13, heading)
      y -= 21
    }
    y -= 10
  }
  return encodePdf('Sample CV.pdf', await doc.save())
}
