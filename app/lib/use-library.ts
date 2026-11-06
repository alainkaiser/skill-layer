import { useRef, useState } from 'react'
import type { LibraryDocument } from '~/data/library'
import type { SharedCollection } from '../../shared/collection-sharing'
import { importCollection, saveLibrary, verifyAccount } from './api'

export type SaveStatus = 'idle' | 'saving' | 'unconfirmed'

export const UNCONFIRMED_SAVE_MESSAGE =
  'Your change was saved, but your session could not be confirmed. Reload to continue.'

export function useLibrary(initial: LibraryDocument, account: string) {
  const [library, setLibrary] = useState(initial)
  const [status, setStatus] = useState<SaveStatus>('idle')
  const current = useRef(initial)
  const inFlight = useRef<SaveStatus>('idle')

  function transition(next: SaveStatus) {
    inFlight.current = next
    setStatus(next)
  }

  async function persist<T>(
    operation: (
      value: LibraryDocument,
    ) => Promise<{ library: LibraryDocument; result: T }>,
  ) {
    const busy = inFlight.current
    if (busy === 'unconfirmed') throw new Error(UNCONFIRMED_SAVE_MESSAGE)
    if (busy === 'saving')
      throw new Error('Wait for the current change to finish saving.')
    transition('saving')
    try {
      const saved = await operation(current.current)
      try {
        await verifyAccount(account)
      } catch {
        transition('unconfirmed')
        throw new Error(UNCONFIRMED_SAVE_MESSAGE)
      }
      current.current = saved.library
      setLibrary(saved.library)
      return saved.result
    } finally {
      if (inFlight.current === 'saving') transition('idle')
    }
  }

  function update(change: (value: LibraryDocument) => LibraryDocument) {
    return persist(async (current) => ({
      library: await saveLibrary(change(current), account),
      result: undefined,
    }))
  }
  function addSharedCollection(collection: SharedCollection) {
    return persist((current) =>
      importCollection(collection, current.revision, account),
    )
  }
  return { library, status, update, addSharedCollection }
}
