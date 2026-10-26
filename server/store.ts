import { randomUUID } from 'node:crypto'
import { constants, type Stats } from 'node:fs'
import {
  type FileHandle,
  lstat,
  mkdir,
  open,
  realpath,
  rename,
  unlink,
} from 'node:fs/promises'
import { join } from 'node:path'
import type { LibraryDocument } from '../shared/library.js'
import { MAX_LIBRARY_BYTES, parseLibrary } from '../shared/library-schema.js'
import { HttpError, hasCode } from './errors.js'
import { acquireLock } from './lock.js'

export { parseLibrary } from '../shared/library-schema.js'

export type LibraryStore = {
  path: string
  read: () => Promise<LibraryDocument>
  update: (value: unknown) => Promise<LibraryDocument>
  close: () => Promise<void>
}

async function readLibrary(path: string): Promise<LibraryDocument> {
  let entry: Stats
  try {
    entry = await lstat(path)
  } catch (error) {
    if (hasCode(error, 'ENOENT'))
      return { version: 1, revision: 0, skills: [], collections: [] }
    throw error
  }
  let file: FileHandle | undefined
  try {
    if (!entry.isFile())
      throw new Error(
        'Library entry must be a regular file, not a symlink or directory.',
      )
    file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
    const stat = await file.stat()
    if (!stat.isFile() || stat.size > MAX_LIBRARY_BYTES)
      throw new Error(
        'Library file is not a regular file within the size limit.',
      )
    return parseLibrary(JSON.parse(await file.readFile('utf8')))
  } catch (error) {
    throw new Error(
      `Cannot read existing library; it has not been reset: ${path}`,
      { cause: error },
    )
  } finally {
    await file?.close()
  }
}

async function saveLibrary(
  path: string,
  dataDir: string,
  document: LibraryDocument,
) {
  const serialized = `${JSON.stringify(document)}\n`
  if (Buffer.byteLength(serialized) > MAX_LIBRARY_BYTES)
    throw new HttpError(413, 'Library exceeds the 1 MiB size limit.')
  const temporary = `${path}.${randomUUID()}.tmp`
  try {
    const file = await open(temporary, 'wx', 0o600)
    try {
      await file.writeFile(serialized, 'utf8')
      await file.sync()
    } finally {
      await file.close()
    }
    await rename(temporary, path)
    if (process.platform !== 'win32') {
      const directory = await open(dataDir, 'r')
      try {
        await directory.sync()
      } finally {
        await directory.close()
      }
    }
  } finally {
    await unlink(temporary).catch((error: unknown) => {
      if (!hasCode(error, 'ENOENT')) throw error
    })
  }
}

export async function openLibraryStore(dataDir: string): Promise<LibraryStore> {
  await mkdir(dataDir, { recursive: true, mode: 0o700 })
  const canonicalDir = await realpath(dataDir)
  const path = join(canonicalDir, 'library.json')
  const release = await acquireLock(join(canonicalDir, 'library.lock'))
  try {
    await readLibrary(path)
  } catch (error) {
    await release()
    throw error
  }
  let pending: Promise<void> = Promise.resolve()
  let closing: Promise<void> | undefined
  function serial<T>(operation: () => Promise<T>): Promise<T> {
    if (closing) return Promise.reject(new Error('Library store is closed.'))
    const result = pending.then(operation)
    pending = result.then(
      () => undefined,
      () => undefined,
    )
    return result
  }
  return {
    path,
    read: () => serial(() => readLibrary(path)),
    update: (value) => {
      let next: LibraryDocument
      try {
        next = parseLibrary(value)
      } catch (error) {
        return Promise.reject(
          new HttpError(
            400,
            error instanceof Error
              ? error.message
              : 'Invalid library document.',
          ),
        )
      }
      return serial(async () => {
        const current = await readLibrary(path)
        if (next.revision !== current.revision)
          throw new HttpError(
            409,
            'Library changed in another tab. Reload it before saving again.',
          )
        if (current.revision === Number.MAX_SAFE_INTEGER)
          throw new HttpError(
            409,
            'Library revision limit reached; the document has not been changed.',
          )
        const updated: LibraryDocument = {
          ...next,
          revision: current.revision + 1,
        }
        await saveLibrary(path, canonicalDir, updated)
        return updated
      })
    },
    close: () => {
      closing ??= pending.then(release)
      return closing
    },
  }
}
