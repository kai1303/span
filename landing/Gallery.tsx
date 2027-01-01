import { ArrowRight } from 'lucide-react'
import { ScrambleAction } from './design-system/ScrambleAction'
import { Wordmark } from './design-system/Wordmark'
import { Workspace } from './Workspace'
import { Delivery } from './Delivery'
import { BarField } from './design-system/BarField'
import { Dawn, Shield, Streams } from './design-system/Shader'

export function Gallery() {
  return (
    <main className="wrap">
      <h1>Landing visuals</h1>
      <h2>Bar field</h2>
      <div className="sky">
        <BarField />
      </div>
      <ScrambleAction
        href="#workspace"
        label="Get started"
        className="action primary"
        trailing={<ArrowRight size={17} />}
      />
      <Workspace />
      <Delivery />
      <h2>Streams</h2>
      <Streams active={1} />
      <h2 id="local">Shield</h2>
      <Shield />
      <h2>Dawn</h2>
      <Dawn />
      <Wordmark />
    </main>
  )
}
