import { useId, useLayoutEffect, useState } from 'react'
import { motion } from 'motion/react'
import { ArrowRight, ArrowUp, ArrowUpRight, CirclePlay } from 'lucide-react'
import { GithubLogoIcon } from '@phosphor-icons/react/dist/csr/GithubLogo'
import { MotionButton } from '../src/design-system/primitives/actions'
import { useControlMotion } from '../src/design-system/motion'
import mark from '../public/span-180.png'
import { BarField } from './design-system/BarField'
import { Shield } from './design-system/Shader'
import { ScrambleAction } from './design-system/ScrambleAction'
import { Wordmark } from './design-system/Wordmark'
import { Modal } from '../src/design-system/primitives/Modal'
import { Tour, overview } from './Tour'
import { Workspace } from './Workspace'
import { Delivery } from './Delivery'
import license from './Illos-LICENSE.txt?url&no-inline'
import fontLicense from '../public/Inter-LICENSE.txt?url'

const repo = 'https://github.com/kai1303/span'
const docs = repo + '#readme'
const security = repo + '/blob/main/SECURITY.md'
const start = repo + '#try-it-locally'

function Brand() {
  const id = useId()
  return (
    <a className="brand" href="#top" aria-label="Span">
      <svg viewBox="0 0 180 90" aria-hidden="true">
        <filter id={id} colorInterpolationFilters="sRGB">
          <feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  1.1 0 0 0 -0.1" />
        </filter>
        <image href={mark} width="180" height="180" y="-45" filter={'url(#' + id + ')'} />
      </svg>
    </a>
  )
}

function Header() {
  return (
    <header className="wrap">
      <Brand />
      <a className="github" href={repo} aria-label="GitHub">
        <GithubLogoIcon weight="fill" size={28} aria-hidden="true" />
      </a>
    </header>
  )
}

function Footer() {
  const [licenses, setLicenses] = useState(false)
  return (
    <footer id="footer" className="wrap">
      <Wordmark />
      <div className="footer-bar">
        <span>© {new Date().getFullYear()} Span</span>
        <nav aria-label="Resources">
          <ScrambleAction href={docs} label="Docs" />
          <ScrambleAction href={security} label="Security" />
          <ScrambleAction href={repo} label="GitHub" trailing={<ArrowUpRight size={14} />} />
          <ScrambleAction onClick={() => setLicenses(true)} label="Licenses" />
        </nav>
        <a className="back-top" href="#top" aria-label="Back to top">
          <ArrowUp size={18} />
        </a>
      </div>
      {licenses && (
        <Modal title="Licenses" size="compact" onClose={() => setLicenses(false)}>
          <div className="license-links">
            <ScrambleAction href={license} label="Illos license" trailing={<ArrowUpRight size={15} />} />
            <ScrambleAction href={fontLicense} label="Inter license" trailing={<ArrowUpRight size={15} />} />
          </div>
        </Modal>
      )}
    </footer>
  )
}

export function Landing() {
  const [tourOpen, setTourOpen] = useState(false)
  const { reveal } = useControlMotion()
  useLayoutEffect(() => {
    // The initial fragment can resolve before React has mounted its target.
    const target = document.getElementById(location.hash.slice(1))
    target?.scrollIntoView({ behavior: 'instant' })
  }, [])
  return (
    <div id="top">
      <link rel="icon" href={mark} />
      <Header />
      <main>
        <section className="hero">
          <div className="sky">
            <BarField />
          </div>
          <motion.div className="intro" {...reveal}>
            <h1>
              Your engineering workspace<span>.</span>
            </h1>
            <p>Span brings your team, code, and AI agents together in one local-first workspace.</p>
            <div className="actions">
              <ScrambleAction
                href={start}
                label="Get started"
                className="action primary"
                trailing={<ArrowRight size={17} />}
              />
              <ScrambleAction
                className="action"
                onClick={() => setTourOpen(true)}
                leading={<CirclePlay size={18} />}
                label="Take a tour"
              />
            </div>
          </motion.div>
        </section>
        <div className="wrap showcase">
          {/* The adjacent Take a tour button already provides the keyboard stop. */}
          <MotionButton
            className="screen"
            aria-label="Open the workspace tour"
            tabIndex={-1}
            onClick={() => setTourOpen(true)}
          >
            <img src={overview.image} alt={overview.alt} width={1320} height={810} fetchPriority="high" />
          </MotionButton>
        </div>
        <Workspace />
        <Delivery />
        <section className="wrap local" id="local">
          <div>
            <h2>Local by default.</h2>
            <p>
              Span stores your workspace on your machine. You choose which accounts to connect and what
              context to share with AI providers.
            </p>
            <ScrambleAction
              href={security}
              label="Read about security"
              trailing={<ArrowUpRight size={16} />}
            />
          </div>
          <Shield />
        </section>
        <section className="launch">
          <h2>Try Span on your machine.</h2>
          <p>Start with the example workspace. Connect your accounts when you’re ready.</p>
          <ScrambleAction
            href={start}
            label="Get started"
            className="action primary"
            trailing={<ArrowRight size={17} />}
          />
        </section>
      </main>
      <Footer />
      {tourOpen && <Tour close={() => setTourOpen(false)} />}
    </div>
  )
}
