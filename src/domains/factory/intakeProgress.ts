// Step markers come from the worker, never the model's draft or a timer.
const steps = new Map([
  ['speckit-discussion', ['Considering your message', 'Project context']],
  ['speckit-package', ['Preparing the specification, plan and tasks', 'Planning and coverage']],
  ['speckit-breakdown', ['Preparing tasks for the agreed plan', 'Task breakdown']],
  ['speckit-specify', ['Reviewing the request and project files', 'Request and project files']],
  ['speckit-clarify', ['Checking for open design decisions', 'Design decisions']],
  ['speckit-plan', ['Preparing the implementation plan', 'Implementation plan']],
  ['speckit-checklist', ['Reviewing the requirements checklist', 'Requirements checklist']],
  ['speckit-tasks', ['Breaking the plan into tasks', 'Task breakdown']],
  ['speckit-analyze', ['Checking tasks against the requirements', 'Coverage and consistency']],
])

export function intakeProgress(events: Record<string, unknown>[] = []) {
  const groups = new Map<string, string>()
  let step: string[] | undefined
  let status: string | undefined
  for (const event of events) {
    if (typeof event.intakeStep === 'string') {
      step = steps.get(event.intakeStep)
      status = step?.[0]
      const n = event.taskCount
      if (event.intakeStep === 'speckit-analyze' && typeof n === 'number' && Number.isSafeInteger(n) && n > 0)
        status = 'Checking ' + (n === 1 ? '1 task' : n + ' tasks') + ' against the requirements'
    }
    const tool = event.tool as { id?: unknown } | undefined
    if (step && typeof tool?.id === 'string') groups.set(tool.id, step[1])
  }
  return { groups, status }
}
