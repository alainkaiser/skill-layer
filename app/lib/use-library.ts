import { useRef, useState } from 'react'
import type { LibraryDocument } from '~/data/library'
import { saveLibrary } from './api'

export function useLibrary(initial: LibraryDocument) {
  const [library, setLibrary] = useState(initial)
  const [saving, setSaving] = useState(false)
  const current = useRef(initial)
  const inFlight = useRef(false)

  async function update(change: (value: LibraryDocument) => LibraryDocument) {
    if (inFlight.current)
      throw new Error('Wait for the current change to finish saving.')
    inFlight.current = true
    setSaving(true)
    try {
      const saved = await saveLibrary(change(current.current))
      current.current = saved
      setLibrary(saved)
    } finally {
      inFlight.current = false
      setSaving(false)
    }
  }

  return { library, saving, update }
}
