import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, open, realpath } from 'node:fs/promises'

export type RegularFile = {
  target: string
  size: number
  identity: string
  ino: number
  dev: number
}

export class FileChangedError extends Error {
  constructor() {
    super('The file changed or exceeded a size limit while it was read.')
    this.name = 'FileChangedError'
  }
}

/** Resolves links and returns the target only when it is a regular file. */
export async function inspectFile(path: string): Promise<RegularFile | null> {
  const link = await lstat(path)
  const target = await realpath(path)
  const info = link.isSymbolicLink() ? await lstat(target) : link
  if (!info.isFile()) return null
  return {
    target,
    size: info.size,
    ino: info.ino,
    dev: info.dev,
    identity: info.ino === 0 ? `path:${target}` : `${info.dev}:${info.ino}`,
  }
}

async function openInspected(file: RegularFile, maxBytes: number) {
  const handle = await open(
    file.target,
    constants.O_RDONLY |
      (constants.O_NOFOLLOW ?? 0) |
      (constants.O_NONBLOCK ?? 0),
  )
  try {
    const opened = await handle.stat()
    if (
      !opened.isFile() ||
      opened.ino !== file.ino ||
      opened.dev !== file.dev ||
      opened.size > maxBytes
    )
      throw new FileChangedError()
    return handle
  } catch (error) {
    await handle.close()
    throw error
  }
}

/** Reads an inspected regular file without following a replaced link, up to maxBytes. */
export async function readInspected(
  file: RegularFile,
  maxBytes: number,
  signal?: AbortSignal,
): Promise<Buffer> {
  const handle = await openInspected(file, maxBytes)
  try {
    const buffer = Buffer.alloc(maxBytes + 1)
    let length = 0
    while (length < buffer.length) {
      signal?.throwIfAborted()
      const { bytesRead } = await handle.read(
        buffer,
        length,
        buffer.length - length,
        null,
      )
      if (!bytesRead) break
      length += bytesRead
    }
    if (length > maxBytes) throw new FileChangedError()
    return buffer.subarray(0, length)
  } finally {
    await handle.close()
  }
}

/** Streams an inspected regular file into a SHA-256 digest and counts its lines. */
export async function digestInspected(
  file: RegularFile,
  maxBytes: number,
  signal?: AbortSignal,
): Promise<{ digest: string; bytes: number; lines: number | null }> {
  const handle = await openInspected(file, maxBytes)
  try {
    const hash = createHash('sha256')
    const buffer = Buffer.alloc(65_536)
    let bytes = 0
    let newlines = 0
    let binary = false
    let last = -1
    for (;;) {
      signal?.throwIfAborted()
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, null)
      if (!bytesRead) break
      bytes += bytesRead
      if (bytes > maxBytes) throw new FileChangedError()
      const chunk = buffer.subarray(0, bytesRead)
      hash.update(chunk)
      if (!binary && chunk.includes(0)) binary = true
      for (const byte of chunk) if (byte === 10) newlines++
      last = chunk[bytesRead - 1]
    }
    if (bytes !== file.size) throw new FileChangedError()
    return {
      digest: hash.digest('hex'),
      bytes,
      lines: binary ? null : bytes === 0 ? 0 : newlines + (last === 10 ? 0 : 1),
    }
  } finally {
    await handle.close()
  }
}
