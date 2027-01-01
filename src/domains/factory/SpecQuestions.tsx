import { useEffect, useId, useRef } from 'react'
import { motion } from 'motion/react'
import { ArrowLeft, ArrowRight, Check, MessageCircleQuestion, X } from 'lucide-react'
import { Button, Field, Notice, Radio, TextArea, Tooltip, useControlMotion } from '../../design-system'
import { answerText, revisionFeedback, type Clarification, type Reply } from './clarifications'
import { useFactoryScope } from './FactoryScope'

export function SpecQuestions({
  runId,
  revision,
  questions,
  disabled,
}: {
  runId: string
  revision: number
  questions: Clarification[]
  disabled: boolean
}) {
  const draftKey = runId + ':' + revision
  const scope = useFactoryScope()
  const name = useId()
  const reopen = useRef<HTMLButtonElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const custom = useRef<HTMLTextAreaElement>(null)
  const { update, reduced, transition } = useControlMotion()
  const draft = scope?.answers[draftKey] ?? { index: 0, replies: {} }
  const { index, replies, closed } = draft
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const title = closed ? reopen.current : heading.current
      if (!title || title.closest('[inert]')) return
      const dialog = title.closest('[role="dialog"], dialog')
      if (dialog && !dialog.contains(document.activeElement) && document.activeElement !== document.body)
        return
      title.focus()
    })
    return () => cancelAnimationFrame(frame)
  }, [draftKey, index, closed])
  if (!scope) return null
  const { answer, revise } = scope
  const question = questions[index]
  const reply = replies[index] ?? {}
  const last = index === questions.length - 1
  const feedback = revisionFeedback(questions, draft)
  const skipped: Reply = { option: 'skipped' }
  const withoutCurrent = { ...replies, [index]: skipped }
  const skipFeedback = last ? revisionFeedback(questions, { ...draft, replies: withoutCurrent }) : ''
  const skipTooLong = new TextEncoder().encode(skipFeedback).length > 3000
  const tooLong = feedback ? new TextEncoder().encode(feedback).length > 3000 : skipTooLong
  const skipBlocked = last && (disabled || !skipFeedback || skipTooLong)
  const blocked = last ? disabled || !feedback || tooLong : !answerText(question, reply)

  function close() {
    answer(draftKey, { ...draft, closed: true })
  }
  function skip() {
    if (skipBlocked) return
    if (!last) answer(draftKey, { index: index + 1, replies: withoutCurrent })
    else void revise(runId, revision, skipFeedback)
  }
  function select(value: Reply) {
    answer(draftKey, { index, replies: { ...replies, [index]: value } })
  }
  function move(to: number) {
    answer(draftKey, { index: to, replies })
  }
  function advance() {
    if (blocked) return
    if (last) void revise(runId, revision, feedback)
    else move(index + 1)
  }

  if (closed) {
    return (
      <Button
        ref={reopen}
        data-initial
        variant="pill"
        className="sf-resume-questions"
        onClick={() => answer(draftKey, { index, replies })}
      >
        <MessageCircleQuestion /> Resume questions
      </Button>
    )
  }

  return (
    <div
      className="sf-questions"
      role="group"
      aria-labelledby={name}
      onKeyDown={(event) => {
        if (
          event.altKey ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey ||
          event.nativeEvent.isComposing ||
          event.repeat
        )
          return
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          close()
          return
        }
        if (event.key === 'Enter' && !(event.target instanceof HTMLButtonElement)) {
          event.preventDefault()
          advance()
          return
        }
        if (event.target instanceof HTMLTextAreaElement) return
        const option = Number(event.key) - 1
        if (question.options[option] !== undefined) {
          event.preventDefault()
          const input = event.currentTarget.querySelectorAll<HTMLInputElement>('input[type="radio"]')[option]
          input.focus()
          select({ option })
        }
      }}
    >
      <motion.div
        initial={reduced ? false : { height: 0 }}
        animate={{ height: 'auto' }}
        transition={transition}
        style={{ overflow: 'clip' }}
      >
        <motion.div className="sf-question" key={index} {...update}>
          <div className="line sf-question-step">
            {index > 0 && (
              <Button variant="quiet" onClick={() => move(index - 1)}>
                <ArrowLeft /> Back
              </Button>
            )}
            <small>
              {questions.length > 1 ? 'Question ' + (index + 1) + ' of ' + questions.length : 'Question'}
            </small>
            <Tooltip
              variant="quiet"
              className="sf-skip"
              hint={last ? 'Let the agent decide and revise the spec' : 'Let the agent decide this question'}
              aria-label="Skip"
              disabled={skipBlocked}
              onClick={skip}
            >
              Skip
            </Tooltip>
            <Tooltip
              variant="quiet"
              hint="Close and keep the agent waiting"
              aria-label="Close questions"
              onClick={close}
            >
              <X />
            </Tooltip>
          </div>
          <h3 data-initial tabIndex={-1} ref={heading} id={name}>
            {question.question}
          </h3>
          <div className="sf-answers" role="radiogroup" aria-labelledby={name}>
            {question.options.map((label, i) => (
              <Field key={i} className="sf-answer">
                <Radio
                  name={name}
                  aria-keyshortcuts={String(i + 1)}
                  checked={reply.option === i}
                  onChange={() => select({ option: i })}
                />
                <kbd aria-hidden="true">{i + 1}</kbd>
                <span>
                  {label}
                  {i === 0 && question.recommendFirst && <small> Recommended</small>}
                </span>
                {reply.option === i && <Check aria-hidden="true" />}
              </Field>
            ))}
          </div>
          {reply.option === 'custom' && (
            <TextArea
              ref={custom}
              aria-label="Custom answer"
              placeholder="Your answer to this question"
              value={reply.custom ?? ''}
              rows={2}
              onChange={(event) => select({ option: 'custom', custom: event.target.value })}
            />
          )}
          {scope.error && <Notice role="alert">{scope.error}</Notice>}
          {tooLong && <Notice role="alert">Shorten the combined answers to 3,000 bytes.</Notice>}
        </motion.div>
      </motion.div>
      <div className="sf-reply">
        <Button
          variant="quiet"
          aria-expanded={reply.option === 'custom'}
          onClick={() => {
            if (reply.option === 'custom') select({})
            else {
              select({ option: 'custom' })
              requestAnimationFrame(() => custom.current?.focus())
            }
          }}
        >
          {reply.option === 'custom' ? 'Cancel answer' : 'Other…'}
        </Button>
        <Button variant="primary" disabled={blocked} onClick={advance}>
          {last ? 'Update spec' : 'Next'} <ArrowRight />
        </Button>
      </div>
    </div>
  )
}
