#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { startServer } from './http.js'
import { resolveSkills } from './resolve.js'
import { openLibraryStore } from './store.js'

const help = `Skill Layer — a local skill reference library

Usage: skill-layer [--port PORT] [--data-dir PATH] [--no-open]

  --port PORT      Listen on 127.0.0.1 (default: PORT or 0, an available port)
  --data-dir PATH  Library directory (overrides SKILL_LAYER_DATA_DIR)
  --no-open        Print the URL without opening a browser
  --help          Show this help without starting the app

Default data directory: XDG_DATA_HOME/skill-layer or ~/.local/share/skill-layer.
On Windows: LOCALAPPDATA/skill-layer or ~/AppData/Local/skill-layer.
Skill Layer stores references; it never runs skill installation commands.
`

export function defaultDataDir(
  environment: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  home = homedir(),
): string {
  if (platform === 'win32')
    return join(
      environment.LOCALAPPDATA || join(home, 'AppData', 'Local'),
      'skill-layer',
    )
  const xdg = environment.XDG_DATA_HOME
  return join(
    xdg && isAbsolute(xdg) ? xdg : join(home, '.local', 'share'),
    'skill-layer',
  )
}

function portNumber(value: string): number {
  if (!/^\d+$/.test(value) || Number(value) > 65_535)
    throw new Error('Port must be an integer between 0 and 65535.')
  return Number(value)
}

async function openBrowser(url: string) {
  let command: string
  let args: string[]
  if (process.platform === 'darwin') {
    command = 'open'
    args = [url]
  } else if (process.platform === 'win32') {
    command = 'rundll32.exe'
    args = ['url.dll,FileProtocolHandler', url]
  } else {
    command = 'xdg-open'
    args = [url]
  }
  await new Promise<void>((resolveOpened, reject) => {
    const child = spawn(command, args, {
      stdio: 'ignore',
      shell: false,
      windowsHide: true,
    })
    child.once('error', reject)
    child.once('exit', (code) =>
      code === 0
        ? resolveOpened()
        : reject(new Error(`Browser opener exited with code ${code}.`)),
    )
  })
}

export async function main(args: string[] = process.argv.slice(2)) {
  const { values } = parseArgs({
    args,
    options: {
      port: { type: 'string' },
      'data-dir': { type: 'string' },
      'no-open': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
    strict: true,
    allowPositionals: false,
  })
  if (values.help) {
    process.stdout.write(help)
    return
  }
  const port = portNumber(values.port ?? process.env.PORT ?? '0')
  const configuredDir = values['data-dir'] ?? process.env.SKILL_LAYER_DATA_DIR
  if (configuredDir !== undefined && !configuredDir.trim())
    throw new Error('Data directory must not be empty.')
  const dataDir = resolve(configuredDir ?? defaultDataDir())
  const staticDir = fileURLToPath(
    new URL('../../build/client', import.meta.url),
  )
  const store = await openLibraryStore(dataDir)
  let app: Awaited<ReturnType<typeof startServer>>
  try {
    app = await startServer({ store, resolveSkills, staticDir, port })
  } catch (error) {
    await store.close()
    throw error
  }
  let shuttingDown = false
  const shutdownSignals: NodeJS.Signals[] = ['SIGINT', 'SIGTERM', 'SIGHUP']
  if (process.platform === 'win32') shutdownSignals.push('SIGBREAK')
  const shutdown = () => {
    if (shuttingDown) return
    shuttingDown = true
    void app
      .close()
      .then(() => {
        for (const signal of shutdownSignals) process.off(signal, shutdown)
      })
      .catch((error: unknown) => {
        process.stderr.write(
          `Could not close Skill Layer: ${error instanceof Error ? error.message : String(error)}\n`,
        )
        process.exitCode = 1
      })
  }
  for (const signal of shutdownSignals) process.on(signal, shutdown)
  process.stdout.write(`Skill Layer: ${app.url}\nLibrary: ${store.path}\n`)
  if (!values['no-open']) {
    try {
      await openBrowser(app.url)
    } catch (error) {
      process.stderr.write(
        `Could not open a browser; open the URL above. ${error instanceof Error ? error.message : String(error)}\n`,
      )
    }
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  void main().catch((error: unknown) => {
    process.stderr.write(
      `Skill Layer: ${error instanceof Error ? error.message : String(error)}\n`,
    )
    process.exitCode = 1
  })
}
