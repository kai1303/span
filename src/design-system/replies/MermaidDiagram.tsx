import { useEffect, useState } from 'react'
import { CodeBlock } from './CodeBlock'

export function MermaidDiagram({ code }: { code: string }) {
  const [result, setResult] = useState<{ code: string; image: string }>()
  useEffect(() => {
    if (!code.trim() || code.length > 32768) return
    const controller = new AbortController()
    void import('./mermaid-renderer')
      .then(async ({ renderDiagram }) => {
        if (controller.signal.aborted) return
        const image = await renderDiagram(code, controller.signal)
        if (image && !controller.signal.aborted) setResult({ code, image })
      })
      .catch(() => {
        /* Keep the source available if the renderer cannot load. */
      })
    return () => controller.abort()
  }, [code])
  const source = <CodeBlock code={code} language="mermaid" />
  if (result?.code !== code) return source
  return (
    <figure className="ar-mermaid">
      <img src={result.image} alt="Mermaid diagram" />
      <details>
        <summary>Diagram source</summary>
        {source}
      </details>
    </figure>
  )
}
