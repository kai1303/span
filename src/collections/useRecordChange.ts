import { useState } from 'react'
import type { RecordItem } from '../workspace'

export function useRecordChange(save: (item: RecordItem) => Promise<void>) {
  const [saving, setSaving] = useState(false)
  const [error, fail] = useState('')
  async function change(row: RecordItem) {
    if (saving) return
    setSaving(true)
    fail('')
    try {
      await save(row)
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Could not save. Try again.')
    } finally {
      setSaving(false)
    }
  }
  return { change, saving, error }
}
