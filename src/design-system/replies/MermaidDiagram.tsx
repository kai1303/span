import { useEffect, useState } from 'react'
import { AnimatePresence } from 'motion/react'
import { Maximize2 } from 'lucide-react'
import { Button } from '../primitives'
import { DiagramViewer } from './DiagramViewer'

export function MermaidDiagram({ code }: { code: string }) {
  const [result, setResult] = useState<{ code: string; image?: string }>()
  const [origin, setOrigin] = useState<HTMLButtonElement>()
  const valid = !!code.trim() && code.length <= 32768
  useEffect(() => {
    if (!valid) return
    const controller = new AbortController()
    const { signal } = controller
    void import('./mermaid-renderer')
      .then(({ renderDiagram }) => (signal.aborted ? undefined : renderDiagram(code, signal)))
      .catch(() => undefined)
      .then((image) => {
        if (!signal.aborted) setResult({ code, image })
      })
    return () => controller.abort()
  }, [code, valid])
  if (valid && result?.code !== code) return <div role="status">Drawing diagram…</div>
  if (!valid || !result?.image) return <div role="status">Couldn’t display this diagram.</div>
  return (
    <figure className="ar-mermaid">
      <Button
        className="ar-diagram-preview"
        aria-label="Expand diagram"
        aria-haspopup="dialog"
        onClick={(event) => setOrigin(event.currentTarget)}
      >
        <img src={result.image} alt="Mermaid diagram" onError={() => setResult({ code })} />
        <Maximize2 aria-hidden size={14} />
      </Button>
      <AnimatePresence>
        {origin && (
          <DiagramViewer
            key="viewer"
            image={result.image}
            origin={origin}
            onClose={() => setOrigin(undefined)}
          />
        )}
      </AnimatePresence>
    </figure>
  )
}
