const colors = ['#665bb3', '#4a7fae', '#a36a44', '#457e70', '#a25480']
export function Initials({ name }: { name: string }) {
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0])
    .join('')
    .toUpperCase()
  return (
    <span
      aria-hidden
      className="ds-initials"
      style={{ backgroundColor: colors[name.charCodeAt(0) % colors.length] }}
    >
      {initials}
    </span>
  )
}
