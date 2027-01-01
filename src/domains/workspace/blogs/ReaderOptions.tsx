import { Anchor, Field, Modal, Toggle } from '../../../design-system/primitives'
import type { Source } from './model'
import { PublisherLogo } from './PublisherLogo'

const sites: Record<string, string> = {
  Netflix: 'https://netflixtechblog.com/',
  Uber: 'https://www.uber.com/us/en/blog/engineering/',
  Meta: 'https://engineering.fb.com/',
  Airbnb: 'https://airbnb.tech/',
  Stripe: 'https://stripe.dev/blog/topic/engineering',
}
export function Sources({
  sources,
  toggle,
  pending,
  close,
  error,
}: {
  sources: Source[]
  toggle: (source: Source) => void
  pending: boolean
  close: () => void
  error: string
}) {
  return (
    <Modal title="Blog sources" size="compact" onClose={close}>
      <p className="blog-note">
        Span checks selected sources every 30 minutes while the local API is running. Pause a source to hide
        its posts from the feed.
      </p>
      {sources.map((s) => (
        <div className="line blog-source" key={s.name}>
          <PublisherLogo source={s.name} />
          <div>
            <Anchor href={sites[s.name]} target="_blank" rel="noopener noreferrer">
              {s.name}
            </Anchor>
            <small>
              {!s.enabled
                ? 'Paused'
                : s.failed
                  ? 'Last check failed'
                  : s.checked
                    ? 'Checked ' + new Date(s.checked).toLocaleString()
                    : 'Waiting for first sync'}
            </small>
          </div>
          <Field className="end">
            <Toggle aria-label={s.name} checked={s.enabled} onChange={() => toggle(s)} disabled={pending} />
          </Field>
        </div>
      ))}
      {error && <p role="alert">{error}</p>}
    </Modal>
  )
}
