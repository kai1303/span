import { useId } from 'react'
import { ShaderField, glow, type Spot } from '../../src/design-system/IllosField'
import mark from '../../public/span-180.png'

function shimmer({ x, y, w, h, t }: Spot) {
  const u = x / w,
    v = y / h
  const crest = 0.46 + 0.19 * Math.sin(u * 6.4 - t * 0.74) + 0.09 * Math.cos(u * 13 + t * 0.5)
  const grain = Math.sin(x * 73.1 + y * 2.9) * 0.07
  return 0.18 + 0.15 * (1 - v) + grain + 0.25 * glow(v - crest, 0.31) + 0.37 * glow(v - crest, 0.08)
}

export function Wordmark() {
  const id = useId()
  return (
    <div className="wordmark" aria-hidden="true">
      <ShaderField field={shimmer} to={[]} continuous />
      {/* Let the shader show through the mark and the live Inter lettering. */}
      <svg viewBox="0 0 1100 330">
        <defs>
          <filter id={id + '-mark'} colorInterpolationFilters="sRGB">
            <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  1.1 0 0 0 -0.1" />
          </filter>
          <mask id={id}>
            <rect width="1100" height="330" fill="white" />
            <image href={mark} x="-37" y="-63" width="410" height="410" filter={'url(#' + id + '-mark)'} />
            <text
              x="355"
              y="250"
              fill="black"
              fontFamily="Inter Variable, sans-serif"
              fontSize="325"
              fontWeight="610"
              letterSpacing="-20"
              textLength="738"
              lengthAdjust="spacingAndGlyphs"
            >
              Span
            </text>
          </mask>
        </defs>
        <rect width="1100" height="330" fill="var(--canvas)" mask={'url(#' + id + ')'} />
      </svg>
    </div>
  )
}
