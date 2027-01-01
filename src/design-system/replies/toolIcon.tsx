import { Database } from '@phosphor-icons/react/dist/csr/Database'
import { FileText } from '@phosphor-icons/react/dist/csr/FileText'
import { FolderOpen } from '@phosphor-icons/react/dist/csr/FolderOpen'
import { Globe } from '@phosphor-icons/react/dist/csr/Globe'
import { MagnifyingGlass } from '@phosphor-icons/react/dist/csr/MagnifyingGlass'
import { PencilSimple } from '@phosphor-icons/react/dist/csr/PencilSimple'
import { PlugsConnected } from '@phosphor-icons/react/dist/csr/PlugsConnected'
import { Terminal } from '@phosphor-icons/react/dist/csr/Terminal'
import { Wrench } from '@phosphor-icons/react/dist/csr/Wrench'
import type { toolSummary } from './toolSummary'
import './toolIcon.css'

const icons = {
  list: FolderOpen,
  web: Globe,
  shell: Terminal,
  read: FileText,
  edit: PencilSimple,
  preview: PencilSimple,
  connector: PlugsConnected,
  search: MagnifyingGlass,
  database: Database,
  other: Wrench,
}

// Separate moving parts use the same 256-unit view box as the resting Phosphor marks.
function movingParts(icon: keyof typeof icons) {
  switch (icon) {
    case 'read':
      return (
        <>
          <path d="M48 216V40Q48 32 56 32H152L208 88V216Q208 224 200 224H56Q48 224 48 216ZM152 32V88H208" />
          <path className="ar-file-line" d="M96 136H160" />
          <path className="ar-file-line" d="M96 168H160" />
        </>
      )
    case 'list':
      return (
        <>
          <path d="M32 208V64Q32 56 40 56H94L126 80H196Q208 80 208 91V208Z" />
          <path className="ar-folder-sheet" d="M67 106V52H177V106" />
          <path className="ar-folder-flap" d="M32 208L68 130H240L210 208Z" />
        </>
      )
    case 'edit':
    case 'preview':
      return (
        <>
          <path className="ar-pencil-line" d="M25 229H105" />
          <g className="ar-pencil">
            <path d="M25 218V177L135 67L176 108L66 218ZM111 91L152 132" />
          </g>
        </>
      )
    case 'shell':
      return (
        <>
          <path d="M40 64L112 128L40 192" />
          <path className="ar-terminal-cursor" d="M120 192H216" />
        </>
      )
    case 'web':
      return (
        <>
          <circle cx="128" cy="128" r="96" />
          <path d="M38 96H218M38 160H218" />
          {[0, 1, 2].map((i) => (
            <path
              key={i}
              className="ar-meridian"
              d="M128 32a96 96 0 0 1 0 192"
              vectorEffect="non-scaling-stroke"
              strokeWidth="0.9"
            />
          ))}
        </>
      )
    case 'connector':
      return (
        <>
          <g transform="rotate(-45 128 128)">
            <path className="ar-plug-left" d="M-10 128H66M128 88H87Q66 88 66 109V147Q66 168 87 168H128Z" />
            <path
              className="ar-plug-right"
              d="M266 128H190M128 88H169Q190 88 190 109V147Q190 168 169 168H128Z"
            />
          </g>
          <path className="ar-plug-spark" d="M96 54L87 29M53 96L28 87M160 202L169 227M203 160L228 169" />
        </>
      )
    case 'database':
      return (
        <>
          <ellipse className="ar-data-layer" cx="128" cy="80" rx="88" ry="48" />
          <path className="ar-data-layer" d="M40 80V128C40 155 79 176 128 176S216 155 216 128V80" />
          <path className="ar-data-layer" d="M40 128V176C40 203 79 224 128 224S216 203 216 176V128" />
        </>
      )
  }
}

export function toolIcon(
  { icon, provider }: Pick<ReturnType<typeof toolSummary>, 'icon' | 'provider'>,
  moving: boolean,
) {
  if (provider?.mask) {
    return (
      <span
        aria-hidden="true"
        className="ar-tool-provider"
        data-provider={provider.id}
        data-tool-motion={moving ? 'provider' : undefined}
        style={{ maskImage: `url("${provider.mask}")` }}
      />
    )
  }
  const Icon = icons[icon]
  const parts = moving && movingParts(icon)
  if (!parts) return <Icon aria-hidden size={15} data-tool-motion={moving ? icon : undefined} />
  return (
    <svg
      aria-hidden="true"
      data-tool-motion={icon}
      viewBox="0 0 256 256"
      width="15"
      height="15"
      stroke="currentColor"
      strokeWidth="16"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    >
      {parts}
    </svg>
  )
}
