import { Star } from 'lucide-react'
import { Tooltip } from './Tooltip'

type Props = { pressed: boolean; onChange: (pressed: boolean) => void; className?: string }
export function FavoriteButton({ pressed, onChange, className }: Props) {
  return (
    <Tooltip
      variant={className ? undefined : 'quiet'}
      className={className}
      aria-label="Favorite"
      aria-pressed={pressed}
      hint={pressed ? 'Remove from favorites' : 'Add to favorites'}
      onClick={() => onChange(!pressed)}
    >
      <Star fill={pressed ? 'currentColor' : 'none'} aria-hidden />
    </Tooltip>
  )
}
