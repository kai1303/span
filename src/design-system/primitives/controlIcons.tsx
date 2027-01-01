import { ChartBarHorizontalIcon } from '@phosphor-icons/react/dist/csr/ChartBarHorizontal'
import { CircleDashedIcon } from '@phosphor-icons/react/dist/csr/CircleDashed'
import { CubeIcon } from '@phosphor-icons/react/dist/csr/Cube'
import { SquareIcon } from '@phosphor-icons/react/dist/csr/Square'
import { TwoToneIcon } from '../TwoToneIcon'
import { workspaceGlyphs } from '../workspaceGlyphs'

export function CheckMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 10 8" fill="currentColor">
      <path d="M3.46975 5.70757L1.88358 4.1225C1.65832 3.8974 1.29423 3.8974 1.06897 4.1225C0.843675 4.34765 0.843675 4.7116 1.06897 4.93674L3.0648 6.93117C3.29006 7.15628 3.65414 7.15628 3.8794 6.93117L8.93103 1.88306C9.15633 1.65792 9.15633 1.29397 8.93103 1.06883C8.70578 0.843736 8.34172 0.843724 8.11646 1.06879C8.11645 1.0688 8.11643 1.06882 8.11642 1.06883L3.46975 5.70757Z" />
    </svg>
  )
}

const layouts = {
  List: workspaceGlyphs.explorer,
  Board: workspaceGlyphs.board,
  Timeline: { icon: ChartBarHorizontalIcon, accent: 'M56 104H224Q232 104 232 112V144Q232 152 224 152H56Z' },
  'Dependency map': workspaceGlyphs.infrastructure,
  Map: workspaceGlyphs.strategy,
  Calendar: workspaceGlyphs.calendar,
  'Decision log': workspaceGlyphs.impact,
  Feed: workspaceGlyphs.blogs,
  Grid: workspaceGlyphs.strategy,
  Compact: workspaceGlyphs.explorer,
  '2D': { icon: SquareIcon, accent: 'M64 64H192V192H64Z' },
  '3D': { icon: CubeIcon, accent: 'M136 134L216 90V176L136 220Z' },
  Ring: { icon: CircleDashedIcon, accent: 'M90 128A38 38 0 1 0 166 128A38 38 0 1 0 90 128Z' },
  Free: workspaceGlyphs.knowledge,
  Graph: workspaceGlyphs.knowledge,
  Explorer: workspaceGlyphs.explorer,
}

export function LayoutIcon({ name }: { name: keyof typeof layouts }) {
  return <TwoToneIcon {...layouts[name]} size={16} />
}
