import { createRoot } from 'react-dom/client'
import { MotionConfig } from 'motion/react'
import '../src/components.css'
import './styles.css'
import { Landing } from './Landing'

const root = createRoot(document.getElementById('root')!)
if (import.meta.env.DEV && new URLSearchParams(location.search).has('gallery')) {
  import('./Gallery').then(({ Gallery }) => root.render(<Gallery />))
} else {
  root.render(
    <MotionConfig reducedMotion="user">
      <Landing />
    </MotionConfig>,
  )
}
