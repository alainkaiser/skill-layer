import { useRef, useState } from 'react'
import type { LibraryDocument } from '~/data/library'
import type { SharedCollection } from '../../shared/collection-sharing'
import { importCollection, saveLibrary } from './api'

export function useLibrary(initial: LibraryDocument) {
  const [library, setLibrary] = useState(initial)
  const [saving, setSaving] = useState(false)
  const current = useRef(initial)
  const inFlight = useRef(false)

  async function persist<T>(
    operation: (
      value: LibraryDocument,
    ) => Promise<{ library: LibraryDocument; result: T }>,
  ) {
    if (inFlight.current)
      throw new Error('Wait for the current change to finish saving.')
    inFlight.current = true
    setSaving(true)
    try {
      const saved = await operation(current.current)
      current.current = saved.library
      setLibrary(saved.library)
      return saved.result
    } finally {
      inFlight.current = false
      setSaving(false)
    }
  }

  function update(change: (value: LibraryDocument) => LibraryDocument) {
    return persist(async (current) => ({
      library: await saveLibrary(change(current)),
      result: undefined,
    }))
  }
  function addSharedCollection(collection: SharedCollection) {
    return persist((current) => importCollection(collection, current.revision))
  }
  return { library, saving, update, addSharedCollection }
}
