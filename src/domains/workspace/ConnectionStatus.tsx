import { loadingConnection } from './appConnections'
import { LoadingIndicator } from '../../design-system/primitives'

export function ConnectionStatus({ state }: { state: string }) {
  return state === loadingConnection ? <LoadingIndicator label="Loading connection" /> : state
}
