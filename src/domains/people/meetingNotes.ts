export type Topic = { title: string; done: boolean }

// Keep the checklist readable in Calendar and the shared meeting editor.
export function readAgenda(
  body: string,
  heading: 'Agenda' | 'Milestones' = 'Agenda',
): { topics: Topic[]; notes: string } {
  if (!body.startsWith('## ' + heading)) return { topics: [], notes: body }
  const header =
    /^## (?:Agenda|Milestones)\r?\n((?:- \[[ xX]\] [^\r\n]+\r?\n)+)\r?\n## Notes(?:\r?\n|$)/.exec(body)
  if (!header) return { topics: [], notes: body }
  const topics = header[1]
    .trimEnd()
    .split(/\r?\n/)
    .map((line) => ({
      done: line[3] !== ' ',
      title: line.slice(6),
    }))
  return { topics, notes: body.slice(header[0].length) }
}

export function meetingBody(topics: Topic[], notes: string, heading: 'Agenda' | 'Milestones' = 'Agenda') {
  if (!topics.length) return notes
  const list = topics.map((t) => '- [' + (t.done ? 'x' : ' ') + '] ' + t.title.replace(/[\r\n]+/g, ' '))
  return '## ' + heading + '\n' + list.join('\n') + '\n\n## Notes\n' + notes
}
