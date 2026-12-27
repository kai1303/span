import { Button, notifyTask, toast } from './design-system'

function previewSave() {
  const sample = new Promise<void>((resolve) => window.setTimeout(resolve, 1500))
  void notifyTask(sample, { loading: 'Saving changes…', success: 'Changes saved', error: 'Save failed' })
}

export function ToastExamples() {
  return (
    <div className="line feedback-tools" role="group" aria-label="Toast previews" id="toasts">
      <strong>Toasts</strong>
      <Button variant="pill" onClick={() => toast.success('Link copied')}>
        Success
      </Button>
      <Button variant="pill" onClick={() => toast.info('Task changed in another tab')}>
        Info
      </Button>
      <Button variant="pill" onClick={() => toast.warning('Two meetings overlap')}>
        Warning
      </Button>
      <Button variant="pill" onClick={() => toast.error('Clipboard unavailable')}>
        Error
      </Button>
      <Button variant="pill" onClick={previewSave}>
        Saving
      </Button>
      <Button
        variant="pill"
        onClick={() =>
          toast.info('Task archived', {
            action: {
              label: 'Undo',
              onClick: () => ({ type: 'success', title: 'Task restored', action: null }),
            },
          })
        }
      >
        Undo action
      </Button>
    </div>
  )
}
