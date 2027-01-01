import { AnswerChart, type Answer } from './design-system/AnswerChart'
const labels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const week = [3, 5, 4, 7, 9, 2, 1]
const releases = week.reduce((a, b) => a + b, 0)
const failures = 2
const success = Math.round((100 * (releases - failures)) / releases)
const examples: Answer[] = [
  {
    question: 'How often did we deploy?',
    summary: `The team shipped ${releases} releases this week. Friday was busiest with 9.`,
    shape: 'line',
    labels,
    values: week,
    unit: '',
  },
  {
    question: 'How long did changes take?',
    summary: 'Median time from commit to production fell from 8 hours on Monday to 3 on Friday.',
    shape: 'columns',
    labels,
    values: [8, 6, 7, 4, 3, 4, 5],
    unit: 'h',
  },
  {
    question: 'How many releases went smoothly?',
    summary: `${releases - failures} of ${releases} releases needed no follow-up. The team rolled back ${failures}.`,
    shape: 'ring',
    labels: [],
    values: [success, 0, 0, 0, 0, 0, 0],
    unit: '%',
  },
]
export function Delivery() {
  return (
    <section id="delivery" className="wrap delivery-example" aria-label="Example delivery metrics">
      <AnswerChart answers={examples} />
    </section>
  )
}
