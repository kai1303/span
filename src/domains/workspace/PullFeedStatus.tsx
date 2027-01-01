import { LoadingIndicator } from '../../design-system/primitives'
import { loadingPulls } from './personalPulls'

export function PullFeedStatus({ issue }: { issue: string }) {
  return issue === loadingPulls ? <LoadingIndicator label={loadingPulls} /> : issue
}
