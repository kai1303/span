import { memo, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { wordFadeMs, words } from './streaming-text'

// Keep the settled prefix in one text node and only mount Motion spans near the leading edge.
export const StreamedWords = memo(function StreamedWords({ text, from }: { text: string; from: number }) {
  if (!words || from >= text.length) return text
  const boundary = words.segment(text).containing(from)
  const start = boundary && boundary.index < from ? boundary.index + boundary.segment.length : from
  const parts: ReactNode[] = [text.slice(0, start)]
  for (const { segment, index } of words.segment(text.slice(start))) {
    parts.push(
      segment.trim() ? (
        <motion.span
          key={start + index}
          className="ar-word"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: wordFadeMs / 1000, ease: [0.37, 0.55, 0.86, 0.88] }}
        >
          {segment}
        </motion.span>
      ) : (
        segment
      ),
    )
  }
  // Page transitions can suppress initial animations; live words need their own boundary.
  return (
    <AnimatePresence>
      <span>{parts}</span>
    </AnimatePresence>
  )
})
