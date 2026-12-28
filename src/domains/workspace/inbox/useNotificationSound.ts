import { useEffect, useRef, useState } from 'react'
import type { Workspace } from '../../../workspace'
import { hasNewNotification, type NotificationRow } from '../notifications'
import { endpoint } from '../repository'

const preference = 'span.notificationSound:' + endpoint

function enabledHere() {
  try {
    return localStorage.getItem(preference) !== 'off'
  } catch {
    return true
  }
}

function chime(context: AudioContext) {
  const start = context.currentTime
  const tone = context.createOscillator()
  const gain = context.createGain()
  tone.frequency.setValueAtTime(880, start)
  tone.frequency.exponentialRampToValueAtTime(830, start + 0.08)
  gain.gain.setValueAtTime(0, start)
  gain.gain.linearRampToValueAtTime(0.095, start + 0.009)
  gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.42)
  tone.connect(gain).connect(context.destination)
  tone.start(start)
  tone.stop(start + 0.43)
}

// Hold the lock through the ping so tabs receiving the same broadcast stay quiet.
async function playOnce(context: AudioContext) {
  if (!navigator.locks) return chime(context)
  await navigator.locks.request(preference, { ifAvailable: true }, async (lock) => {
    if (!lock || context.state !== 'running') return
    chime(context)
    await new Promise((resolve) => setTimeout(resolve, 750))
  })
}

export function useNotificationSound(workspace: Workspace | undefined, rows: NotificationRow[]) {
  const [enabled, setEnabled] = useState(enabledHere)
  const audio = useRef<AudioContext | null>(null)
  const previous = useRef<NotificationRow[] | undefined>(undefined)

  // Browsers require a user gesture. Never queue a backlog for the first click.
  async function unlock() {
    try {
      const context = (audio.current ??= new AudioContext())
      if (context.state !== 'running') await context.resume()
      return context
    } catch {
      return null
    }
  }

  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key === preference || event.key === null) setEnabled(enabledHere())
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])

  useEffect(() => {
    if (!enabled) return
    function activate() {
      if (audio.current?.state !== 'running') void unlock()
    }
    window.addEventListener('pointerup', activate, true)
    window.addEventListener('keydown', activate, true)
    return () => {
      window.removeEventListener('pointerup', activate, true)
      window.removeEventListener('keydown', activate, true)
      void audio.current?.close()
      audio.current = null
    }
  }, [enabled])

  useEffect(() => {
    if (!workspace) return
    const fresh = hasNewNotification(previous.current, rows, workspace.notificationReads)
    previous.current = rows
    if (fresh && enabled && audio.current?.state === 'running') {
      void playOnce(audio.current).catch(() => {})
    }
  }, [workspace, rows, enabled])

  function toggle() {
    setEnabled(!enabled)
    try {
      localStorage.setItem(preference, enabled ? 'off' : 'on')
    } catch {
      // Keep the preference in memory when browser storage is disabled.
    }
    if (!enabled) {
      void unlock().then((context) => {
        if (context?.state === 'running' && audio.current === context) chime(context)
      })
    }
  }

  return { enabled, toggle }
}
