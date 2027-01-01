import { TwoToneIcon } from '../TwoToneIcon'
import { workspaceGlyphs } from '../workspaceGlyphs'
import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion, useIsPresent } from 'motion/react'
import { ImageOff, X } from 'lucide-react'
import { Modal, MotionButton } from '../primitives'
import { useControlMotion } from '../motion'
import { fileSize, type Attachment } from './attachments'
import './attachments.css'

type Props = { files: readonly Attachment[]; remove?: (id: string) => void }

function FileRow({ attachment, remove }: { attachment: Attachment; remove?: Props['remove'] }) {
  const { file, id } = attachment
  const [url, preview] = useState('')
  const [failed, fail] = useState(false)
  const [expanded, expand] = useState(false)
  const { interactive, transition, reduced } = useControlMotion()
  const present = useIsPresent()
  useEffect(() => {
    if (!file.type.startsWith('image/')) return
    const src = URL.createObjectURL(file)
    preview(src)
    return () => URL.revokeObjectURL(src)
  }, [file])
  const glyph =
    file.type.startsWith('text/') || file.type === 'application/pdf'
      ? workspaceGlyphs.file
      : workspaceGlyphs.documents
  const image = url && !failed
  const details = (
    <span className="cp-file-info">
      <span className="clip">{file.name}</span>
      <span>
        {fileSize(file.size)}
        {failed ? ' · Preview unavailable' : ''}
      </span>
    </span>
  )
  return (
    <motion.div
      role="listitem"
      className="cp-file-wrap"
      inert={!present}
      initial={reduced || !remove ? false : { height: 0, opacity: 0 }}
      animate={{ height: 'auto', opacity: 1 }}
      exit={{ height: 0, opacity: 0 }}
      transition={transition}
    >
      <div className="line cp-file" title={file.name}>
        {image ? (
          <MotionButton
            {...interactive}
            className="line cp-file-main"
            aria-label={'Preview ' + file.name}
            aria-haspopup="dialog"
            onClick={() => expand(true)}
          >
            <img className="cp-file-thumb" src={url} onError={() => fail(true)} alt="" draggable={false} />
            {details}
          </MotionButton>
        ) : (
          <div className="line cp-file-main">
            <span className="cp-file-thumb">
              {failed ? <ImageOff /> : <TwoToneIcon {...glyph} size="auto" />}
            </span>
            {details}
          </div>
        )}
        {remove && (
          <MotionButton
            {...interactive}
            variant="quiet"
            className="cp-file-remove"
            aria-label={'Remove ' + file.name}
            onClick={() => remove(id)}
          >
            <X />
          </MotionButton>
        )}
      </div>
      {image && expanded && (
        <Modal title={file.name} onClose={() => expand(false)}>
          <img className="cp-file-preview" src={url} alt={file.name} draggable={false} />
        </Modal>
      )}
    </motion.div>
  )
}

export function Attachments({ files, remove }: Props) {
  const list = useRef<HTMLDivElement>(null)
  const previous = useRef(0)
  const editable = !!remove
  useEffect(() => {
    const el = list.current
    const added = files.length > previous.current
    previous.current = files.length
    if (!el || !added || !editable) return
    // Keep the newest file in view while the entry animation grows the list.
    const last = el.lastElementChild
    if (!last) return
    const observer = new ResizeObserver(() => {
      el.scrollTop = el.scrollHeight
    })
    observer.observe(last)
    return () => observer.disconnect()
  }, [files, editable])
  return (
    <div
      ref={list}
      role="list"
      aria-label="Attachments"
      className="cp-file-list"
      aria-live={remove ? 'polite' : undefined}
    >
      <AnimatePresence initial={false}>
        {files.map((attachment) => (
          <FileRow key={attachment.id} attachment={attachment} remove={remove} />
        ))}
      </AnimatePresence>
    </div>
  )
}
