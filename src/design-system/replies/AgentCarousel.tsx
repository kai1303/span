import { useId, useLayoutEffect, useRef, useState } from 'react'
import { ChevronLeft as CaretLeft, ChevronRight as CaretRight } from 'lucide-react'
import type { CarouselBlock } from './quotes'
import { Button, Panel } from '../primitives'

export function AgentCarousel({ title, cards }: Pick<CarouselBlock, 'title' | 'cards'>) {
  const heading = useId()
  const track = useRef<HTMLDivElement>(null)
  const [edges, setEdges] = useState({ start: true, end: true })

  useLayoutEffect(() => {
    const row = track.current!
    function measure() {
      const start = row.scrollLeft <= 1
      const end = row.scrollLeft + row.clientWidth >= row.scrollWidth - 1
      setEdges((old) => (old.start === start && old.end === end ? old : { start, end }))
    }
    measure()
    row.addEventListener('scroll', measure, { passive: true })
    const resize = new ResizeObserver(measure)
    resize.observe(row)
    return () => {
      row.removeEventListener('scroll', measure)
      resize.disconnect()
    }
  }, [cards.length])

  function move(direction: -1 | 1) {
    const row = track.current!
    const leadingEdge = row.getBoundingClientRect().left
    const offsets = Array.from(row.children, (card) => card.getBoundingClientRect().left - leadingEdge)
    const distance =
      direction === 1 ? offsets.find((offset) => offset > 1) : offsets.reverse().find((offset) => offset < -1)
    row.scrollBy({ left: distance ?? direction * row.clientWidth })
  }

  return (
    <Panel className="ar-carousel" aria-roledescription="carousel" aria-labelledby={heading}>
      <div className="line">
        <h4 id={heading}>{title}</h4>
        {(!edges.start || !edges.end) && (
          <div className="ar-carousel-controls">
            <Button
              variant="quiet"
              aria-label="Previous card"
              aria-disabled={edges.start}
              onClick={() => {
                if (!edges.start) move(-1)
              }}
            >
              <CaretLeft />
            </Button>
            <Button
              variant="quiet"
              aria-label="Next card"
              aria-disabled={edges.end}
              onClick={() => {
                if (!edges.end) move(1)
              }}
            >
              <CaretRight />
            </Button>
          </div>
        )}
      </div>
      <div
        className="ar-carousel-track"
        ref={track}
        tabIndex={edges.start && edges.end ? -1 : 0}
        role="group"
        aria-label={title + ' cards'}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
          event.preventDefault()
          move(event.key === 'ArrowLeft' ? -1 : 1)
        }}
      >
        {cards.map((card, index) => (
          <article
            key={card.id}
            className="ar-result"
            aria-label={card.title + ', ' + (index + 1) + ' of ' + cards.length}
          >
            <h5>{card.title}</h5>
            <p>{card.body}</p>
          </article>
        ))}
      </div>
    </Panel>
  )
}
