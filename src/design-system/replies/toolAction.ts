// Describe the call itself. A request to start work can finish before the work does.
const actions = new Map<string, [string, string]>([
  ['factory_discover_context', ['Checking tickets and repositories', 'Checked tickets and repositories']],
  ['factory_inspect_repository', ['Reading committed source', 'Read committed source']],
  ['factory_generate_tasks', ['Starting the task breakdown', 'Started preparing tasks']],
  ['factory_get_session', ['Checking Factory progress', 'Checked Factory progress']],
  ['factory_generate_spec', ['Starting a spec draft', 'Started drafting the spec']],
  ['factory_revise_spec', ['Starting a spec revision', 'Started revising the spec']],
  ['factory_start_coding', ['Requesting approval to start', 'Started Coding and Testing']],
  ['span_search', ['Searching Span', 'Searched Span']],
  ['span_get_record', ['Reading a Span record', 'Read a Span record']],
  ['span_draft_task', ['Drafting a task', 'Drafted a task']],
  ['span_draft_task_update', ['Drafting task changes', 'Drafted task changes']],
  ['span_draft_record_update', ['Drafting record changes', 'Drafted record changes']],
  ['get_session', ['Checking session status', 'Checked session status']],
  ['get_spec', ['Reading the spec', 'Read the spec']],
  ['get_artifact', ['Checking the patch and test results', 'Checked the patch and test results']],
  ['handoff', ['Preparing a handoff', 'Prepared a handoff']],
  ['request_human_input', ['Asking for input', 'Asked for input']],
  ['request_changes', ['Requesting changes from Coding', 'Requested changes from Coding']],
  ['git_diff_check', ['Checking the Git diff', 'Checked the Git diff']],
  ['node_test', ['Running Node tests', 'Ran Node tests']],
  ['npm_test', ['Running npm tests', 'Ran npm tests']],
  ['run_checks', ['Running Factory checks', 'Ran Factory checks']],
  ['run_playwright', ['Running browser tests', 'Ran browser tests']],
  ['browser_click', ['Clicking a page element', 'Clicked a page element']],
  ['browser_navigate', ['Opening a page', 'Opened a page']],
  ['browser_snapshot', ['Inspecting the page', 'Inspected the page']],
  ['browser_take_screenshot', ['Taking a screenshot', 'Took a screenshot']],
  ['browser_type', ['Entering text', 'Entered text']],
  ['browser_fill_form', ['Filling out a form', 'Filled out a form']],
  ['browser_press_key', ['Pressing a key', 'Pressed a key']],
  ['search_tools', ['Finding available tools', 'Checked available tools']],
  ['call_tool', ['Calling a connected tool', 'Called a connected tool']],
  ['call_personal_tool', ['Calling a personal tool', 'Called a personal tool']],
  ['call_workspace_tool', ['Calling a workspace tool', 'Called a workspace tool']],
  ['view_image', ['Viewing an image', 'Viewed an image']],
  ['apply_patch', ['Applying a patch', 'Applied a patch']],
  ['create_directory', ['Creating a folder', 'Created a folder']],
  ['get_file_info', ['Checking file details', 'Checked file details']],
  ['read_multiple_files', ['Reading files', 'Read files']],
])

const outcomeSubjects = new Map([
  ['factory_discover_context', 'Ticket and repository check'],
  ['factory_generate_spec', 'Draft spec request'],
  ['factory_generate_tasks', 'Task generation request'],
  ['factory_revise_spec', 'Spec revision request'],
  ['factory_start_coding', 'Request to start Coding and Testing'],
  ['node_test', 'Node tests'],
  ['npm_test', 'npm tests'],
  ['run_checks', 'Factory checks'],
  ['run_playwright', 'Browser tests'],
  ['git_diff_check', 'Git diff check'],
  ['handoff', 'Handoff'],
])

export function toolOutcome(name: string, action: string, outcome: 'failed' | 'declined' | 'stopped') {
  const subject = outcomeSubjects.get(name)
  if (subject) return subject + ' ' + outcome
  const detail = action[0].toLowerCase() + action.slice(1)
  if (outcome === 'declined') return 'Declined permission for ' + detail
  return (outcome === 'failed' ? 'Failed while ' : 'Stopped while ') + detail
}

const verbs = new Map<string, [string, string]>([
  ['list', ['Listing', 'Listed']],
  ['get', ['Retrieving', 'Retrieved']],
  ['fetch', ['Fetching', 'Fetched']],
  ['read', ['Reading', 'Read']],
  ['find', ['Looking for', 'Looked for']],
  ['search', ['Searching', 'Searched']],
  ['create', ['Creating', 'Created']],
  ['update', ['Updating', 'Updated']],
  ['open', ['Opening', 'Opened']],
  ['check', ['Checking', 'Checked']],
  ['run', ['Running', 'Ran']],
  ['send', ['Sending', 'Sent']],
])

const brands = new Map([
  ['github', 'GitHub'],
  ['gitlab', 'GitLab'],
  ['googledrive', 'Google Drive'],
  ['googlecalendar', 'Google Calendar'],
  ['googledocs', 'Google Docs'],
  ['googlesheets', 'Google Sheets'],
  ['googlemeet', 'Google Meet'],
  ['gmail', 'Gmail'],
  ['clickup', 'ClickUp'],
  ['hubspot', 'HubSpot'],
  ['pagerduty', 'PagerDuty'],
  ['freshbooks', 'FreshBooks'],
  ['metaads', 'Meta Ads'],
])

export function toolAction(name: string, provider: string | undefined, running: boolean, failed: boolean) {
  const index = running || failed ? 0 : 1
  const local = !provider || provider === 'span'
  const key = name.replace(/^(?:mcp__.+?__|[\w-]+\.)/, '')
  const known = actions.get(key)
  if (known && (local || key.startsWith('browser_') || (key === name && name.startsWith('call_'))))
    return known[index]
  if (local && ['web_search', 'WebSearch', 'webSearch'].includes(key))
    return index ? 'Searched the web' : 'Searching the web'
  if (local && ['web_fetch', 'WebFetch'].includes(key))
    return index ? 'Fetched a web page' : 'Fetching a web page'

  // Only format the identifier. Arguments and results may contain private data.
  const words = key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[_.\s-]+/)
    .filter(Boolean)
  const verb = words[0]?.toLowerCase()
  const action = verbs.get(verb)
  const service =
    provider && provider !== 'unknown'
      ? (brands.get(provider) ?? provider[0].toUpperCase() + provider.slice(1))
      : ''
  const detail = words
    .slice(action ? 1 : 0)
    .join(' ')
    .toLowerCase()
  if (action) {
    if (!detail && verb === 'search' && service) return action[index] + ' ' + service
    const target = detail === 'issue' ? 'an issue' : detail || (verb === 'run' ? 'a tool' : 'data')
    const prep = ['get', 'fetch', 'read'].includes(verb) ? ' from ' : ' in '
    return action[index] + ' ' + target + (service ? prep + service : '')
  }
  const title = detail || 'tool'
  return (index ? 'Ran ' : 'Running ') + (service ? service + ' · ' : '') + title
}
