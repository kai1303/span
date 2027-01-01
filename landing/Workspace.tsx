import { useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { ScrambleAction } from './design-system/ScrambleAction'
import { Modal } from '../src/design-system/primitives/Modal'
import { FeatureTile } from './design-system/FeatureTile'
import { Workshop, type TaskStep } from './design-system/Workshop'
import { features } from './Tour'

const walkthrough: TaskStep[] = [
  {
    at: 'plan',
    label: 'Task',
    detail: 'Find slow searches without logging what people search for.',
    action: 'Run example',
  },
  {
    at: 'write',
    label: 'Code',
    detail: 'The agent adds a timer. Searches taking 200 ms or more report only their duration.',
    action: 'Run checks',
  },
  {
    at: 'test',
    label: 'Review',
    detail:
      'Tests pass at 199, 200, and 201 ms. No query text appears in the log. Approve the example patch?',
    action: 'Approve example',
  },
  {
    at: 'sum',
    label: 'Delivery',
    detail: 'The example patch is ready for delivery. This demo leaves your repositories untouched.',
    action: 'Start over',
  },
]
export function Workspace() {
  const [demo, setDemo] = useState(false)
  const [knowledge, factory, infra] = features
  return (
    <section id="workspace" className="wrap features">
      <div className="feature-heading">
        <h2>
          From a decision
          <br /> to a deployment.
        </h2>
        <div>
          <p>See how Span connects the people behind a change to the code and services it affects.</p>
          <ScrambleAction
            className="action primary"
            onClick={() => setDemo(true)}
            label="Try an agent task"
            trailing={<ArrowRight size={15} />}
          />
        </div>
      </div>
      <div className="feature-grid">
        <FeatureTile
          art="pipeline"
          title={factory.title}
          detail="Follow a task through coding, testing, review, and delivery."
        />
        <FeatureTile
          art="gateway"
          title={infra.title}
          detail="Trace an incident to the affected services and their owners."
        />
        <FeatureTile
          art="privacy"
          title="Local workspace"
          detail="Keep records on your machine and choose what to share."
        />
        <FeatureTile
          art="history"
          title={knowledge.title}
          detail="Connect code changes to the decisions behind them."
        />
        <FeatureTile
          art="agent"
          title="Agent review"
          detail="Try a sample task and decide whether to approve the patch."
        />
      </div>
      {demo && (
        <Modal title="Software Factory · Example task" onClose={() => setDemo(false)}>
          <Workshop steps={walkthrough} />
        </Modal>
      )}
    </section>
  )
}
