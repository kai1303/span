import { useState, type ComponentProps } from 'react'
import { Button } from '../primitives'
import { composeMessage, type AgentMessage } from './agent'
import type { AgentPanel } from './AgentPanel'
import type { CornerMode } from './CornerPopover'
import { AgentTeamComposer } from './AgentTeamComposer'

const tasks = {
  Intake: 'Set the upload limit',
  Coding: 'Save the upload offset',
  Testing: 'Retry interrupted uploads',
  Delivery: 'Fix duplicate file names',
}
type Chat = keyof typeof tasks | 'Team'

function message(text: string, reply: string) {
  return { ...composeMessage({ text, context: false }), reply }
}

export function useTeamExample(
  enabled: boolean,
  change: (mode: CornerMode) => void,
  leave: () => void,
): Partial<ComponentProps<typeof AgentPanel>> {
  const [chat, select] = useState<Chat>('Team')
  const [waiting, setWaiting] = useState(true)
  const [testing, setTesting] = useState<'error' | 'working' | 'done'>('error')
  const [threads, update] = useState<Record<Chat, AgentMessage[]>>({
    Team: [
      message(
        'How are uploads going?',
        'Delivery fixed duplicate file names. Testing hit a timeout, and Intake needs a file size limit.',
      ),
    ],
    Intake: [message('Check the upload requirements.', 'What’s the largest file we should allow?')],
    Coding: [message('Save upload progress.', 'I’m recording the last successful chunk.')],
    Testing: [
      message('Check interrupted uploads.', 'The upload timed out at 60%. I couldn’t verify the retry.'),
    ],
    Delivery: [
      message(
        'What changed for duplicate file names?',
        'Both files are saved. A second report.pdf now becomes report (1).pdf.',
      ),
    ],
  })
  if (!enabled) return {}
  const append = (text: string, reply: string) =>
    update((old) => ({ ...old, [chat]: [...old[chat], message(text, reply)] }))
  const focusChat = (id: Chat, focus: () => void) => {
    select(id)
    requestAnimationFrame(focus)
  }
  const answerIntake = (text: string) => {
    setWaiting(false)
    append(text, 'I’ll check the client and server limits.')
  }
  const testAction = testing === 'error' ? 'Retry' : testing === 'working' ? 'Finish' : 'Reset'
  const result =
    testing === 'error'
      ? 'Retrying from the last saved chunk.'
      : testing === 'working'
        ? 'The upload finished without a duplicate.'
        : 'The upload timed out at 60%.'
  return {
    session: {
      threadId: chat,
      textOnly: true,
      title: (chat === 'Team' ? 'File uploads · Team chat' : chat + ' · ' + tasks[chat]) + ' · Simulation',
      content: null,
      change,
      leave,
      send: async (text) => {
        if (chat === 'Intake' && waiting) answerIntake(text)
        else append(text, 'Saved in this simulated conversation.')
        return true
      },
    },
    fixedContext: true,
    hideMessageCaptions: true,
    notice: undefined,
    renderHistory: () => null,
    transcript: () => ({ messages: threads[chat], followUps: [] }),
    placeholder: chat === 'Team' ? 'Message the team' : 'Message ' + chat,
    composerTeam: (focus, hasDraft) => (
      <AgentTeamComposer
        defaultExpanded
        selected={chat === 'Team' ? undefined : chat}
        open={(id) => focusChat(id as Chat, focus)}
        back={() => focusChat('Team', focus)}
        agents={(Object.keys(tasks) as (keyof typeof tasks)[]).map((name) => ({
          id: name,
          name,
          task: tasks[name],
          draft: hasDraft(name),
          total: 5,
          step:
            name === 'Intake' ? 1 : name === 'Coding' ? 2 : name === 'Testing' && testing !== 'done' ? 3 : 5,
          state:
            name === 'Intake' && waiting
              ? 'waiting'
              : name === 'Coding' || name === 'Intake'
                ? 'working'
                : name === 'Testing'
                  ? testing
                  : 'done',
          detail:
            name === 'Intake' && chat === 'Intake' ? (
              <Button
                variant="pill"
                onClick={() => {
                  if (waiting) return answerIntake('25 MB')
                  setWaiting(true)
                  append('Request input', 'What’s the largest file we should allow?')
                }}
              >
                {waiting ? '25 MB' : 'Request input'}
              </Button>
            ) : (
              name === 'Testing' && (
                <>
                  {testing === 'error' && <span>The upload timed out at 60%.</span>}
                  {chat === 'Testing' && testing === 'working' && (
                    <Button
                      variant="pill"
                      onClick={() => {
                        setTesting('error')
                        append('Simulate timeout', 'The upload timed out at 60%.')
                      }}
                    >
                      Simulate timeout
                    </Button>
                  )}
                  {chat === 'Testing' && (
                    <Button
                      variant="pill"
                      onClick={() => {
                        setTesting(testing === 'error' ? 'working' : testing === 'working' ? 'done' : 'error')
                        append(testAction, result)
                      }}
                    >
                      {testAction}
                    </Button>
                  )}
                </>
              )
            ),
        }))}
      />
    ),
  }
}
