import { useEffect, useRef, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { ChevronLeft, ChevronRight, ExternalLink, FileText, Minus, Plus } from 'lucide-react'
import { Anchor, Button, Modal, Notice, Tooltip } from '../../design-system/primitives'
import { candidateSchema, type Candidate, type Position } from './model'
import { openPdf } from './readCv'
import { pdfBytes, samplePdf } from './cvDocument'
import './cvDocument.css'

type Props = { row: Candidate; position?: Position; exampleCv?: string; add?: () => void }

export function CandidateCv({ row, position, exampleCv, add }: Props) {
  const [preview, show] = useState(false)
  const { cv, cvPdf } = row.candidate
  if (cv && candidateSchema.shape.cv.safeParse(cv).success)
    return (
      <Anchor className="hi-profile-cv" href={cv} target="_blank" rel="noreferrer">
        Open CV <ExternalLink aria-hidden />
      </Anchor>
    )
  if (!cvPdf && !exampleCv)
    return add ? (
      <Button variant="quiet" onClick={add}>
        <Plus aria-hidden /> Add CV
      </Button>
    ) : null
  return (
    <>
      <Button className="hi-open-document" variant="quiet" onClick={() => show(true)}>
        <FileText aria-hidden /> Open CV
      </Button>
      {preview && (
        <Modal title={(row.title || 'Candidate') + ' · CV'} size="project" onClose={() => show(false)}>
          <PdfReader {...{ row, position, exampleCv }} />
        </Modal>
      )}
    </>
  )
}

export function PdfReader({ row, position, exampleCv }: Omit<Props, 'add'>) {
  const { cvPdf, skills } = row.candidate
  const [doc, setDocument] = useState<PDFDocumentProxy>()
  const [page, go] = useState(1)
  const [zoom, scale] = useState(1)
  const [error, fail] = useState('')
  const [{ width, height }, resize] = useState({ width: 0, height: 0 })
  const surface = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    let stopped = false
    let task: Awaited<ReturnType<typeof openPdf>> | undefined
    async function load() {
      const file =
        cvPdf ?? (await samplePdf(row.title, position?.title ?? 'Talent pool', skills, exampleCv ?? ''))
      if (stopped) return
      task = await openPdf(pdfBytes(file))
      if (stopped) return task.destroy()
      const pdf = await task.promise
      if (!stopped) setDocument(pdf)
    }
    load().catch(() => {
      if (!stopped) fail('Could not open this PDF. Check the file and try again.')
    })
    const observer = new ResizeObserver(([{ contentRect }]) =>
      resize({ width: Math.floor(contentRect.width), height: Math.floor(contentRect.height) }),
    )
    observer.observe(surface.current!)
    return () => {
      stopped = true
      observer.disconnect()
      void task?.destroy()
    }
  }, [cvPdf, row.title, position?.title, skills, exampleCv])
  useEffect(() => {
    if (!doc || !width || !height) return
    const output = canvas.current!
    let canceled = false
    let cancel: (() => void) | undefined
    async function draw(pdf: PDFDocumentProxy) {
      const sheet = await pdf.getPage(page)
      if (canceled) return
      const unit = sheet.getViewport({ scale: 1 })
      const display = Math.min(width / unit.width, height / unit.height) * zoom
      const density = Math.min(window.devicePixelRatio || 1, 2)
      const viewport = sheet.getViewport({
        scale: Math.min(display * density, 4096 / Math.max(unit.width, unit.height)),
      })
      output.width = Math.ceil(viewport.width)
      output.height = Math.ceil(viewport.height)
      output.style.width = unit.width * display + 'px'
      output.style.height = unit.height * display + 'px'
      const render = sheet.render({ canvas: output, viewport })
      cancel = () => render.cancel()
      await render.promise
      if (!canceled) surface.current?.scrollTo(0, 0)
    }
    draw(doc).catch(() => {
      if (!canceled) fail('Could not display this page.')
    })
    return () => {
      canceled = true
      cancel?.()
    }
  }, [doc, page, width, height, zoom])
  return (
    <div className="hi-pdf" role="region" aria-label="CV preview">
      <div className="line hi-pdf-tools">
        <small className="clip">{cvPdf?.name ?? 'Sample CV.pdf'}</small>
        <Tooltip
          hint="Previous page"
          aria-label="Previous page"
          disabled={page === 1}
          onClick={() => go(page - 1)}
        >
          <ChevronLeft />
        </Tooltip>
        <span aria-live="polite">{doc ? page + ' / ' + doc.numPages : '—'}</span>
        <Tooltip
          hint="Next page"
          aria-label="Next page"
          disabled={!doc || page >= doc.numPages}
          onClick={() => go(page + 1)}
        >
          <ChevronRight />
        </Tooltip>
        <Tooltip
          hint="Zoom out"
          aria-label="Zoom out"
          disabled={zoom <= 0.5}
          onClick={() => scale(zoom - 0.25)}
        >
          <Minus />
        </Tooltip>
        <Button variant="quiet" aria-label="Fit page" onClick={() => scale(1)}>
          {zoom * 100}%
        </Button>
        <Tooltip hint="Zoom in" aria-label="Zoom in" disabled={zoom >= 3} onClick={() => scale(zoom + 0.25)}>
          <Plus />
        </Tooltip>
      </div>
      <div className="hi-pdf-scroll" ref={surface}>
        {error ? <Notice role="alert">{error}</Notice> : !doc && <small role="status">Opening PDF…</small>}
        <canvas ref={canvas} hidden={!doc || !!error} aria-label={'CV page ' + page} />
      </div>
    </div>
  )
}
