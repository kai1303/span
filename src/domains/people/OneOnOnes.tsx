import type { Drafts } from '../../editor/drafts'
import type { DetailProps } from '../contracts'
import { conversations } from './conversations'
import { Conversation } from './Conversation'
import './one-on-ones.css'

export function OneOnOnes(props: DetailProps & { now: Date; drafts: Drafts }) {
  const { items, now, item } = props
  const row = conversations(items, now, item.id).selected
  return row ? <Conversation {...props} row={row} /> : null
}
