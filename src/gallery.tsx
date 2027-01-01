import { createRoot } from 'react-dom/client'
import { MotionConfig } from 'motion/react'
import { Library } from './Library'
import './theme'

createRoot(document.getElementById('root')!).render(
  <MotionConfig reducedMotion="user">
    <Library />
  </MotionConfig>,
)
