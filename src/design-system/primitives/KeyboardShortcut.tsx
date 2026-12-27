import './keyboard-shortcut.css'

export function KeyboardShortcut({ keys, compact }: { keys: readonly string[]; compact?: boolean }) {
  return (
    <span className="ds-keys" data-compact={compact}>
      {keys.map((key, i) => (key === 'then' ? <span key={i}>then</span> : <kbd key={i}>{key}</kbd>))}
    </span>
  )
}
