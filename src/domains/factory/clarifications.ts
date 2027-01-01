export type Clarification = {
  question: string
  options: string[]
  recommendFirst: boolean
}

export type Reply = { option?: number | 'custom' | 'skipped'; custom?: string }
export type AnswerDraft = { index: number; replies: Record<number, Reply>; closed?: boolean }

export function answerText(question: Clarification, reply?: Reply) {
  if (reply?.option === 'custom') return reply.custom?.trim() ?? ''
  return typeof reply?.option === 'number' ? (question.options[reply.option] ?? '') : ''
}

// Preserve the existing revision contract and keep each answer tied to its question.
export function revisionFeedback(questions: Clarification[], answers: AnswerDraft) {
  const replies = questions.map((q, i) => {
    const reply = answers.replies[i]
    return reply?.option === 'skipped' ? null : answerText(q, reply)
  })
  if (answers.closed || !replies.length || replies.includes('')) return ''
  if (replies.length === 1 && replies[0]) return replies[0]
  const feedback = questions.map((q, i) => q.question + '\n' + (replies[i] ?? 'Skipped')).join('\n\n')
  if (!replies.includes(null)) return feedback
  return [
    'For each skipped question, make a reasonable assumption based on the ticket and repository. Record each assumption and its rationale under ## Assumptions in spec.md.',
    feedback,
  ].join('\n\n')
}
