import { randomUUID } from 'node:crypto'
import { link, open, unlink } from 'node:fs/promises'
import { hasCode } from './errors.js'

type Owner = { pid: number; token: string }

async function readOwner(path: string): Promise<Owner | undefined> {
  let value: unknown
  try {
    const file = await open(path, 'r')
    try {
      if ((await file.stat()).size > 1_024)
        throw new Error('Lock file is too large.')
      value = JSON.parse(await file.readFile('utf8'))
    } finally {
      await file.close()
    }
  } catch (error) {
    if (hasCode(error, 'ENOENT')) return undefined
    throw new Error(`Cannot read library lock: ${path}`, { cause: error })
  }
  if (
    typeof value !== 'object' ||
    value === null ||
    !('pid' in value) ||
    typeof value.pid !== 'number' ||
    !Number.isSafeInteger(value.pid) ||
    value.pid <= 0 ||
    !('token' in value) ||
    typeof value.token !== 'string' ||
    !/^[a-f0-9-]{36}$/.test(value.token)
  )
    throw new Error(`Invalid library lock; inspect it before retrying: ${path}`)
  return { pid: value.pid, token: value.token }
}

function isRunning(pid: number) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    if (hasCode(error, 'ESRCH')) return false
    if (hasCode(error, 'EPERM')) return true
    throw error
  }
}

export async function acquireLock(
  path: string,
  depth = 0,
): Promise<() => Promise<void>> {
  if (depth > 8)
    throw new Error(`Too many interrupted lock recoveries: ${path}`)
  const owner = { pid: process.pid, token: randomUUID() }
  const candidate = `${path}.${owner.token}.tmp`
  const file = await open(candidate, 'wx', 0o600)
  try {
    await file.writeFile(JSON.stringify(owner))
    await file.sync()
  } finally {
    await file.close()
  }
  try {
    for (let attempt = 0; attempt < 8; attempt++) {
      try {
        // Link publishes a complete owner record atomically, including across processes.
        await link(candidate, path)
        let released = false
        return async () => {
          if (released) return
          const current = await readOwner(path)
          if (current?.token !== owner.token)
            throw new Error(`Library lock ownership changed: ${path}`)
          await unlink(path)
          released = true
        }
      } catch (error) {
        if (!hasCode(error, 'EEXIST')) throw error
      }
      const previous = await readOwner(path)
      if (!previous) continue
      if (isRunning(previous.pid)) {
        throw new Error(
          `Library may already be open in process ${previous.pid}. Close the other Skill Layer instance and try again. If you have verified that no Skill Layer instance is using this library, remove the stale lock file and retry: ${path}`,
        )
      }
      // Recovery itself is locked so two stale readers cannot unlink a new owner's lock.
      const releaseRecovery = await acquireLock(
        `${path}.${previous.token}.recovery`,
        depth + 1,
      )
      try {
        const current = await readOwner(path)
        if (current?.token === previous.token) await unlink(path)
      } finally {
        await releaseRecovery()
      }
    }
    throw new Error(`Library lock changed repeatedly; try again: ${path}`)
  } finally {
    await unlink(candidate)
  }
}
