import airbnb from '@iconify-icons/logos/airbnb-icon'
import meta from '@iconify-icons/logos/meta-icon'
import netflix from '@iconify-icons/logos/netflix-icon'
import stripe from '@iconify-icons/simple-icons/stripe'
import uber from '@iconify-icons/simple-icons/uber'
import { logo } from '../logoData'

const marks = new Map([
  ['Airbnb', logo(airbnb)],
  ['Meta', logo(meta)],
  ['Netflix', logo(netflix)],
  ['Stripe', logo(stripe, '#fff')],
  ['Uber', logo(uber, '#fff')],
])

export function PublisherLogo({ source }: { source: string }) {
  const src = marks.get(source)
  return src ? <img className="blog-logo" data-publisher={source} src={src} alt="" /> : null
}
