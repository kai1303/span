import { useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { Toaster as DingToaster } from '@yusufceng1z/ding-react'
import './toaster.css'

// Native modal dialogs make the rest of the page inert, including live regions.
const dialogs: HTMLDialogElement[] = []
const listeners = new Set<() => void>()
const topDialog = () => dialogs.at(-1)
const update = () => listeners.forEach((listener) => listener())

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function registerToastDialog(dialog: HTMLDialogElement) {
  dialogs.push(dialog)
  update()
  return () => {
    const index = dialogs.indexOf(dialog)
    if (index !== -1) dialogs.splice(index, 1)
    update()
  }
}

export function Toaster() {
  const dialog = useSyncExternalStore(subscribe, topDialog, () => undefined)
  const viewport = <DingToaster position="bottom-center" theme="dark" />
  return dialog ? createPortal(viewport, dialog) : viewport
}
