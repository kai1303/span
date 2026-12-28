import { lazy, Suspense, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import { MotionConfig } from 'motion/react'
import './components.css'
import './styles.css'
import { entryRole } from './shell/entry'
import { ChooseRole } from './shell/ChooseRole'

const App = lazy(() => import('./shell/App').then(({ App }) => ({ default: App })))

function subscribe(change: () => void) {
  window.addEventListener('hashchange', change)
  return () => window.removeEventListener('hashchange', change)
}

function Span() {
  const role = useSyncExternalStore(subscribe, () => entryRole(location))
  if (!role) return <ChooseRole example={new URLSearchParams(location.search).has('example')} />
  return (
    <Suspense
      fallback={
        <div className="dm em-content" role="status">
          Opening Span…
        </div>
      }
    >
      <App role={role} />
    </Suspense>
  )
}

createRoot(document.getElementById('root')!).render(
  <MotionConfig reducedMotion="user">
    <Span />
  </MotionConfig>,
)
