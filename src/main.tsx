import { createRoot } from 'react-dom/client'
import { MotionConfig } from 'motion/react'
import './components.css'
import './styles.css'
import { App } from './shell/App'
createRoot(document.getElementById('root')!).render(
  <MotionConfig reducedMotion="user">
    <App />
  </MotionConfig>,
)
