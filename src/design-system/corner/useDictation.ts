import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { useIsPresent } from 'motion/react'
import type { MessageField } from './MentionField'

type Recognition = {
  interimResults: boolean
  lang: string
  start: () => void
  stop: () => void
  abort: () => void
  onresult: (event: { results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }> }) => void
  onend: () => void
  onerror: (event: { error: string }) => void
}
type SpeechWindow = Window & {
  SpeechRecognition?: new () => Recognition
  webkitSpeechRecognition?: new () => Recognition
}

export function useDictation(field: RefObject<MessageField | null>) {
  const [notice, show] = useState('')
  const [listening, set] = useState(false)
  const [confirm, ask] = useState(false)
  const active = useRef<Recognition | null>(null)
  const present = useIsPresent()
  const speech = window as SpeechWindow
  const Recognizer = speech.SpeechRecognition ?? speech.webkitSpeechRecognition
  function cancel() {
    const current = active.current
    active.current = null
    current?.abort()
    set(false)
    show('')
  }
  useLayoutEffect(() => cancel, [present])
  function start() {
    ask(false)
    if (!Recognizer || active.current) return
    try {
      const session = new Recognizer()
      active.current = session
      session.lang = navigator.language
      session.interimResults = true
      let final = ''
      session.onresult = ({ results }) => {
        if (active.current !== session) return
        const parts = Array.from(results)
        final = parts
          .filter((r) => r.isFinal)
          .map((r) => r[0].transcript)
          .join(' ')
          .trim()
        show(parts.map((r) => r[0].transcript).join(' '))
      }
      session.onerror = ({ error }) => {
        if (active.current !== session) return
        active.current = null
        set(false)
        show(
          error === 'not-allowed' || error === 'service-not-allowed'
            ? 'Allow microphone access in your browser to dictate.'
            : 'Dictation unavailable. Try your device’s keyboard dictation.',
        )
      }
      session.onend = () => {
        if (active.current !== session) return
        active.current = null
        set(false)
        show(final ? '' : 'No speech detected. Try again.')
        if (final) field.current?.dictate(final)
      }
      set(true)
      show('Listening…')
      session.start()
    } catch {
      cancel()
      show('Could not start dictation. Try your device’s keyboard dictation.')
    }
  }
  return {
    notice,
    listening,
    confirm,
    start,
    cancel,
    close: () => ask(false),
    toggle: () => {
      if (active.current) active.current.stop()
      else if (Recognizer) ask(true)
      else show('Browser dictation unavailable. Use your device’s keyboard dictation.')
    },
  }
}
