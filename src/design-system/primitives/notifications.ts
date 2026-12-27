import { toast } from '@yusufceng1z/ding-react'

export { toast }

type Messages = { loading: string; success: string; error: string }
let sequence = 0

export async function notifyTask<T>(task: Promise<T>, messages: Messages): Promise<T> {
  // Ding merges identical titles. Give each pending operation its own update handle.
  const id = toast.loading(messages.loading, { id: 'workspace-action-' + ++sequence })
  try {
    const value = await task
    toast.update(id, { type: 'success', title: messages.success })
    return value
  } catch (error) {
    toast.update(id, { type: 'error', title: messages.error })
    throw error
  }
}
