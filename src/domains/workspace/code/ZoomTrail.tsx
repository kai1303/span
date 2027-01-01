import { Fragment, useLayoutEffect, useRef } from 'react'
import { ChevronRight } from 'lucide-react'
import { Button } from '../../../design-system'

export function ZoomTrail({
  path,
  label,
  jump,
}: {
  path: string[]
  label: (key: string) => string
  jump: (depth: number) => void
}) {
  const trail = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const nav = trail.current
    if (nav) nav.scrollLeft = nav.scrollWidth
  }, [path])
  if (!path.length) return null
  return (
    <div className="line cg-trail">
      <Button variant="quiet" onClick={() => jump(0)}>
        Overview
      </Button>
      <div role="navigation" ref={trail} className="line cg-steps" aria-label="Graph path">
        {path.map((key, i) => (
          <Fragment key={key}>
            <ChevronRight aria-hidden />
            {i === path.length - 1 ? (
              <span aria-current="location">{label(key)}</span>
            ) : (
              <Button variant="quiet" onClick={() => jump(i + 1)}>
                {label(key)}
              </Button>
            )}
          </Fragment>
        ))}
      </div>
    </div>
  )
}
