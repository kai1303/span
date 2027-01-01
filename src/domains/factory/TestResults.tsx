import { useEffect, useId, useRef, useState } from 'react'
import {
  Check,
  ChevronRight,
  CircleAlert,
  Play,
  Monitor,
  Smartphone,
  CircleMinus,
  LoaderCircle,
  VideoOff,
} from 'lucide-react'
import { motion, useInView } from 'motion/react'
import { Button, Disclosure, useControlMotion } from '../../design-system'
import { toolIcon } from '../../design-system/replies/toolIcon'
import { runnerCommand } from './compactTesting'
import { endpoint } from '../workspace/repository'
import type { FactoryTurn, Run, Visit } from './model'
import {
  checkResult,
  reviewOutdated,
  recordingLabel,
  recordingNote,
  recoveredRecordings,
  failureClue,
  testingEvidence,
  testingTurn,
  verificationSummary,
} from './checkSummary'
import './testResults.css'

function Replay({ url, label }: { url: string; label: string }) {
  const frame = useRef<HTMLDivElement>(null)
  const player = useRef<HTMLVideoElement>(null)
  const visible = useInView(frame, { once: true, margin: '120px' })
  const [started, setStarted] = useState(false)
  const [duration, setDuration] = useState('')
  const { interactive, reveal } = useControlMotion()
  const [video, setVideo] = useState('')
  const [error, setError] = useState(false)
  useEffect(() => {
    if (!visible) return
    const request = new AbortController()
    let objectUrl = ''
    async function load() {
      try {
        const response = await fetch(url, { signal: request.signal })
        if (!response.ok || response.headers.get('content-type') !== 'video/webm') throw Error()
        const blob = await response.blob()
        if (request.signal.aborted) return
        objectUrl = URL.createObjectURL(blob)
        setVideo(objectUrl)
      } catch {
        if (!request.signal.aborted) setError(true)
      }
    }
    void load()
    return () => {
      request.abort()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [url, visible])

  function play() {
    const el = player.current
    if (!el) return
    el.currentTime = 0
    el.controls = true
    el.focus({ preventScroll: true })
    void el.play().catch(() => {
      // Native controls remain available if playback needs another gesture.
      setStarted(true)
    })
  }

  return (
    <div ref={frame} className="sf-recording-frame">
      {error ? (
        <span role="status">
          <VideoOff aria-hidden />
          Recording unavailable
        </span>
      ) : !video ? (
        <span role="status">Loading recording…</span>
      ) : (
        <>
          <video
            ref={player}
            src={video}
            muted
            playsInline
            controls={started}
            tabIndex={started ? 0 : -1}
            aria-label={'Browser test recording · ' + label}
            onLoadedMetadata={({ currentTarget: el }) => {
              if (!Number.isFinite(el.duration)) return
              const seconds = Math.round(el.duration)
              setDuration(Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0'))
              // Playwright's first frames can be blank while the page loads.
              if (el.paused && !el.controls) el.currentTime = Math.min(1, el.duration / 2)
            }}
            onPlay={() => setStarted(true)}
            onError={() => setError(true)}
          />
          {!started && (
            <Button className="sf-recording-play" aria-label={'Play recording · ' + label} onClick={play}>
              <motion.span {...interactive} {...reveal}>
                <Play fill="currentColor" aria-hidden />
              </motion.span>
              {duration && <time>{duration}</time>}
            </Button>
          )}
        </>
      )}
    </div>
  )
}

export function Verification({ visit }: { visit: Visit }) {
  const { run, attempt, index } = visit
  if (run.check !== 'auto') return null
  const turn = index === 0 ? undefined : testingTurn(run, attempt)
  const evidence = turn && testingEvidence(run, turn)
  if (evidence) return <TestResults key={turn?.started} run={run} turn={turn} evidence={evidence} />
  const pinned = run.verification
  return pinned ? (
    <Disclosure label={'Autonomous plan · ' + pinned.base.slice(0, 9)}>
      {pinned.plan.map((item) => (
        <p key={item.id}>
          <strong>{item.id}</strong> · {item.required ? 'Required' : 'Not selected at Intake'} · {item.reason}
        </p>
      ))}
    </Disclosure>
  ) : (
    <small>No Autonomous plan recorded.</small>
  )
}

function CheckRows({ turn, pending }: { turn: FactoryTurn; pending: boolean }) {
  const { reduced } = useControlMotion()
  const data = turn.evidence!
  return (
    <div className="sf-test-note">
      {data.plan.map((item) => {
        const result = checkResult(data, item.id)
        const status = result?.status ?? 'Missing'
        const scope = item.required ? 'Required' : item.applicable ? 'QA gap' : 'Not applicable'
        const elapsed = result?.reusedFrom
          ? ' · reused from verification ' + result.reusedFrom
          : result && status !== 'skipped'
            ? ' · ' + result.elapsedMs + ' ms'
            : ''
        // Browser checks already have their own live Playwright tool.
        const active = pending && status === 'running' && item.id !== 'browser'
        const label = active ? (
          <span className="line">
            {toolIcon({ icon: 'shell', provider: undefined }, !reduced)}
            <span className="ar-tool-progress" data-running={!reduced || undefined}>
              Running {item.id} check
            </span>
          </span>
        ) : (
          [item.id, scope, status + elapsed].join(' · ')
        )
        return (
          <Disclosure key={item.id} label={label}>
            <p>{item.reason}</p>
            {!!result?.retries && <small>Sandbox retries: {result.retries}</small>}
            {result && result.detail !== item.reason && <pre className="sf-test-output">{result.detail}</pre>}
          </Disclosure>
        )
      })}
      <Disclosure label="Verification details">
        Tree {data.tree.slice(0, 12)} · Verification {data.generation}
      </Disclosure>
    </div>
  )
}

export function TestResults({
  run,
  turn,
  evidence,
  pending = false,
}: {
  run: Run
  pending?: boolean
  turn?: FactoryTurn
  evidence: NonNullable<ReturnType<typeof testingEvidence>>
}) {
  const id = useId()
  const { reveal } = useControlMotion()
  const [open, show] = useState(false)
  const playing = useRef<HTMLVideoElement | null>(null)
  const { log, running, videos, summary } = evidence
  const command = runnerCommand[evidence.check]
  const label = running
    ? 'Running ' + command
    : summary?.label + (evidence.check === 'patch' && !turn?.evidence ? ' · No runtime tests run' : '')
  const patchPassed =
    evidence.completed &&
    !summary?.failed &&
    (evidence.check === 'node' || evidence.check === 'npm') &&
    log.split('\n', 1)[0] === 'Git patch check and ' + command + ' passed.'
  const data = turn?.evidence
  const failure = data?.plan.map((item) => checkResult(data, item.id)).find((row) => row?.status === 'failed')
  const clue = summary?.failed && (failureClue(failure?.detail || log) || failure?.detail.slice(0, 240))
  const StatusIcon = running
    ? LoaderCircle
    : summary?.failed
      ? CircleAlert
      : summary?.skippedOnly
        ? CircleMinus
        : Check
  const note = turn && !videos.length && !running && recordingNote(run, turn)
  const recordings =
    turn &&
    videos.map((v, i) => {
      const { attempt, outcome } = recordingLabel(videos, i)
      const mobile = v.viewport.startsWith('Mobile')
      const Device = mobile ? Smartphone : Monitor
      const label = [v.viewport, attempt !== 'Recording' && attempt, outcome].filter(Boolean).join(' · ')
      const url =
        endpoint +
        '/factory/runs/' +
        encodeURIComponent(run.id) +
        '/recordings/' +
        turn.started +
        '/' +
        v.index
      return (
        <figure key={url} className="sf-recording" data-mobile={mobile || undefined}>
          <Replay url={url} label={label} />
          <figcaption>
            <span>
              <Device aria-hidden />
              {v.viewport}
              {attempt === 'Recording' ? ' recording' : ' · ' + attempt}
            </span>
            <span className="sf-test-status" data-failed={!v.passed || undefined}>
              {v.passed ? <Check /> : <CircleAlert />}
              {outcome}
            </span>
          </figcaption>
        </figure>
      )
    })
  return (
    <motion.div
      {...reveal}
      className="sf-test-results"
      data-video-only={(!!recordings?.length && !turn?.evidence && !summary) || undefined}
      role="group"
      aria-label="Test evidence"
    >
      {clue && <div className="sf-test-clue">{clue}</div>}
      {turn?.evidence ? (
        <>
          <div className="sf-test-note" role="status">
            {(reviewOutdated(run) || turn.attempt !== (run.repairs?.length ?? 0)) && 'Previous evidence · '}
            {verificationSummary(turn.evidence)}
          </div>
          <CheckRows turn={turn} pending={pending} />
        </>
      ) : (
        summary && (
          <>
            <Button
              variant="quiet"
              className="sf-test-row"
              onClick={() => show(!open)}
              aria-expanded={open}
              aria-controls={open ? id : undefined}
              aria-label={(open ? 'Hide' : 'Show') + ' test output · ' + label}
            >
              <StatusIcon
                aria-hidden
                className={running ? 'sf-test-wait' : undefined}
                data-failed={summary.failed || undefined}
              />
              <span className="sf-test-title" role={running ? 'status' : undefined}>
                {label}
              </span>
              <ChevronRight aria-hidden />
            </Button>
            {patchPassed && (
              <div className="line sf-test-patch">
                <Check aria-hidden />
                Git patch check passed
              </div>
            )}
            {open && (
              <pre id={id} tabIndex={0} className="sf-test-output">
                <strong>$ {command}</strong>
                {'\n'}
                {log || (running ? 'Waiting for output…' : 'No output captured.')}
              </pre>
            )}
          </>
        )
      )}
      {note && (
        <div className="line sf-recording-note">
          <VideoOff aria-hidden />
          {note}
        </div>
      )}
      {!!recordings?.length && (
        <div
          className="sf-recordings"
          onPlayCapture={(event) => {
            if (!(event.target instanceof HTMLVideoElement)) return
            if (playing.current !== event.target) playing.current?.pause()
            playing.current = event.target
          }}
        >
          {recoveredRecordings(videos) && <span>Browser passed on retry</span>}
          {recordings}
        </div>
      )}
    </motion.div>
  )
}
