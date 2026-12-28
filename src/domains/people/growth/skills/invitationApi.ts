import { endpoint } from '../../../workspace/repository'
import type { Invitation, Link, ResponseData } from './invitations'

type Requests = { requests: Invitation[]; local: boolean }
export function invitationApi(person: string) {
  const root = endpoint + '/assessment-requests/' + encodeURIComponent(person)
  let revision = ''
  async function call<T>(method: string, path = '', body?: unknown): Promise<T> {
    const response = await fetch(root + path, {
      method,
      cache: 'no-store',
      headers: {
        ...(method !== 'GET' && { 'If-Match': revision }),
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
      },
      body: JSON.stringify(body),
    })
    if (!response.ok) {
      const error = await response.json().catch(() => null)
      throw Error(error?.title || 'Assessment service unavailable. Check that the Span API is running.')
    }
    revision = response.headers.get('etag') ?? ''
    return response.status === 204 ? (undefined as T) : response.json()
  }
  return {
    list: () => call<Requests>('GET'),
    create: (quarter: string) => call<Link>('POST', '', { quarter }),
    read: (id: string) => call<ResponseData>('GET', '/' + id),
    remove: (id: string) => call<void>('DELETE', '/' + id),
  }
}
