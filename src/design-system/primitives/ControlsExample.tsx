import { useState } from 'react'
import { motion } from 'motion/react'
import { Check, SlidersHorizontal } from 'lucide-react'
import {
  Anchor,
  Button,
  DataTable,
  Field,
  Input,
  MotionButton,
  Panel,
  Pill,
  ProgressBar,
  Select,
  TextArea,
} from './index'
import { SpanBrand } from '../SpanBrand'
import { useControlMotion } from '../motion'

const sample = { title: 'Search migration', progress: 50, notes: 'Move the remaining indexes.' }

const tones = {
  positive: 'On track',
  warning: 'Due today',
  negative: 'Overdue',
  accent: '45% of target',
  neutral: 'Engineering',
}

export function ControlsExample() {
  const [tone, setTone] = useState<keyof typeof tones>('positive')
  const [progress, setProgress] = useState(String(sample.progress))
  const [preview, setPreview] = useState(sample)
  const { reveal, interactive } = useControlMotion()
  return (
    <Panel id="controls" aria-labelledby="controls-title">
      <div className="line lib-head">
        <SlidersHorizontal />
        <h2 id="controls-title">Form controls</h2>
        <Anchor className="line end" href="#tracking">
          <SpanBrand /> Project tracking
        </Anchor>
      </div>
      <div className="line lib-head" style={{ flexWrap: 'wrap' }}>
        <h2>Label pills</h2>
        <Select
          label="Label tone"
          value={tone}
          options={(Object.keys(tones) as (keyof typeof tones)[]).map((value) => ({
            value,
            label: value[0].toUpperCase() + value.slice(1),
          }))}
          onChange={setTone}
        />
        <Pill tone={tone}>{tones[tone]}</Pill>
      </div>
      <motion.form
        {...reveal}
        className="pane dialog-body"
        onReset={() => {
          setProgress(String(sample.progress))
          setPreview(sample)
        }}
        onSubmit={(event) => {
          event.preventDefault()
          const data = new FormData(event.currentTarget)
          setPreview({
            title: String(data.get('title')),
            progress: Number(data.get('progress')),
            notes: String(data.get('notes')),
          })
        }}
      >
        <div className="em-fields">
          <Field className="em-field">
            Project
            <Input name="title" defaultValue={sample.title} required />
          </Field>
          <div className="em-field">
            Progress
            <Select
              label="Progress"
              value={progress}
              options={[0, 25, 50, 75, 100].map((n) => ({ value: String(n), label: n + '%' }))}
              onChange={setProgress}
              name="progress"
            />
          </div>
          <Field className="em-field em-wide">
            Notes
            <TextArea name="notes" rows={2} defaultValue={sample.notes} />
          </Field>
        </div>
        <div className="line foot">
          <MotionButton {...interactive} type="reset" className="end" variant="quiet">
            Reset
          </MotionButton>
          <Button type="submit" variant="primary">
            <Check aria-hidden />
            Update preview
          </Button>
        </div>
        <div role="status" className="foot" style={{ display: 'grid', gap: 8, overflowWrap: 'anywhere' }}>
          <div className="line">
            <h2>{preview.title}</h2>
            <small className="end">{preview.progress}%</small>
          </div>
          <ProgressBar label="Project progress" value={preview.progress} />
          <small>{preview.notes}</small>
        </div>
      </motion.form>
      <DataTable matrix label="Rating comparison" columns={['Criteria', 'Reviewer A', 'Reviewer B']}>
        <tr>
          <th scope="row">Testing</th>
          {[4, 3].map((n, i) => (
            <td key={i}>
              <ProgressBar
                steps={5}
                role="meter"
                label={'Testing, reviewer ' + (i + 1)}
                value={n * 20}
                valueText={n + ' out of 5'}
              />
            </td>
          ))}
        </tr>
      </DataTable>
    </Panel>
  )
}
