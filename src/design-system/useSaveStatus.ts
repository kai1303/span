import { useEffect, useState } from 'react'

// Keep actions locked immediately, but avoid flashing a label for fast saves.
export function useSaveStatus(pending: boolean) {
  const [showSaving, setShowSaving] = useState(false)
  useEffect(() => {
    if (!pending) {
      setShowSaving(false)
      return
    }
    const timer = setTimeout(() => setShowSaving(true), 300)
    return () => clearTimeout(timer)
  }, [pending])
  return pending && showSaving ? 'Saving…' : ''
}
