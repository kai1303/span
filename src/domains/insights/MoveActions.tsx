import { useContext } from 'react'
import { ListPlus, MessageCircle } from 'lucide-react'
import { Button, toast } from '../../design-system/primitives'
import type { SummaryProps } from '../contracts'
import { MoveSession } from './moveSession'
import { followUp, type Move } from './moveRules'

export function MoveActions({
  move,
  draft = followUp(move),
  create,
  onDismiss,
}: Pick<SummaryProps, 'create'> & {
  move: Move
  draft?: ReturnType<typeof followUp>
  onDismiss?: () => void
}) {
  const session = useContext(MoveSession)!
  return (
    <>
      <Button variant="pill" onClick={() => create('issue', draft)}>
        <ListPlus /> Create task
      </Button>
      <Button
        variant="pill"
        onClick={() => {
          if (
            !session.agentDraft.current?.(
              'Suggest a concrete next step and how to verify it. Use only this evidence.\n\n' + draft.body,
            )
          )
            toast.info('Finish the current chat or clear its draft before asking about this move.')
        }}
      >
        <MessageCircle /> Ask agent
      </Button>
      <Button
        variant="quiet"
        onClick={() => {
          onDismiss?.()
          session.dismiss(move)
        }}
      >
        Dismiss
      </Button>
    </>
  )
}
