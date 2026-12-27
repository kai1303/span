import rendererUrl from 'mermaid/dist/mermaid.min.js?url'

let renderer: Promise<Window> | undefined

// Mermaid measures text in a browser document. Keep its DOM and network permissions
// separate from the conversation, and return only an image to the caller.
function loadRenderer(): Promise<Window> {
  if (renderer) return renderer
  const frame = document.createElement('iframe')
  frame.className = 'ar-mermaid-frame'
  frame.setAttribute('sandbox', 'allow-scripts')
  frame.setAttribute('aria-hidden', 'true')
  frame.tabIndex = -1
  const nonce = Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) =>
    n.toString(16).padStart(8, '0'),
  ).join('')
  frame.srcdoc = `<!doctype html><meta http-equiv="Content-Security-Policy"
    content="default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
    <script nonce="${nonce}" src="${rendererUrl}"></script>
    <script nonce="${nonce}">
      if (window.mermaid) mermaid.initialize({startOnLoad:false, securityLevel:'strict', htmlLabels:false,
        suppressErrorRendering:true, maxTextSize:32768, maxEdges:500, theme:'dark'});
      let sequence = 0;
      window.onmessage = async event => {
        if (event.source !== parent || !event.ports[0]) return;
        const port = event.ports[0];
        try {
          const result = await mermaid.render('diagram-' + (++sequence), event.data);
          port.postMessage(result.svg);
        } catch { port.postMessage(null); }
        finally { port.close(); }
      };
    </script>`
  renderer = new Promise<Window>((resolve, reject) => {
    frame.onload = () => resolve(frame.contentWindow!)
    frame.onerror = () => {
      frame.remove()
      renderer = undefined
      reject(new Error('Could not load Mermaid'))
    }
    document.body.append(frame)
  })
  return renderer
}

export async function renderDiagram(code: string, signal: AbortSignal): Promise<string | undefined> {
  const target = await loadRenderer()
  if (signal.aborted) return
  return new Promise((resolve) => {
    const channel = new MessageChannel()
    function finish(svg?: string) {
      clearTimeout(timeout)
      channel.port1.close()
      signal.removeEventListener('abort', cancel)
      resolve(svg && 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg))
    }
    const cancel = () => finish()
    const timeout = window.setTimeout(cancel, 10000)
    signal.addEventListener('abort', cancel, { once: true })
    channel.port1.onmessage = (event) => finish(typeof event.data === 'string' ? event.data : undefined)
    target.postMessage(code, '*', [channel.port2])
  })
}
