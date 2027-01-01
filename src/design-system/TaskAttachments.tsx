import { TwoToneIcon } from './TwoToneIcon'
import { workspaceGlyphs } from './workspaceGlyphs'
import { X } from 'lucide-react'
import type { RecordItem } from '../workspace'
import { Anchor, MotionButton } from './primitives'
import { useControlMotion } from './motion'
import { fileSize } from './corner/attachments'

type Files = NonNullable<RecordItem['attachments']>
export async function readTaskFiles(files: File[], current: Files) {
  const total = [...current, ...files].reduce((n, f) => n + f.size, 0)
  if (total > 1024 * 1024 || current.length + files.length > 10)
    throw Error('Attach up to 10 files totaling 1 MB per task.')
  return Promise.all(
    files.map(
      (file) =>
        new Promise<Files[number]>((resolve, reject) => {
          const reader = new FileReader()
          reader.onerror = () => reject(Error('Could not read ' + file.name))
          reader.onload = () =>
            resolve({ name: file.name, size: file.size, base64: String(reader.result).split(',')[1] })
          reader.readAsDataURL(file)
        }),
    ),
  )
}

export function TaskAttachments({ files, remove }: { files?: Files; remove?: (index: number) => void }) {
  const { interactive } = useControlMotion()
  if (!files?.length) return null
  return (
    <div className="tc-files">
      {files.map((file, index) => (
        <div key={file.name + index} className="line">
          <Anchor
            className="line"
            download={file.name}
            href={'data:application/octet-stream;base64,' + file.base64}
          >
            <TwoToneIcon {...workspaceGlyphs.file} size="auto" />
            <span className="clip">{file.name}</span>
            <small>{fileSize(file.size)}</small>
          </Anchor>
          {remove && (
            <MotionButton
              {...interactive}
              variant="quiet"
              aria-label={'Remove ' + file.name}
              onClick={() => remove(index)}
            >
              <X />
            </MotionButton>
          )}
        </div>
      ))}
    </div>
  )
}
