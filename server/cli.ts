#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { readFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { resolve, win32 } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs, styleText } from 'node:util'
import { auditSkills } from './audit.js'
import { formatAuditReport } from './audit-text.js'
import { hasCode } from './errors.js'
import { startServer } from './http.js'

const help = `Skill Layer local audit

Usage:
  npx skill-layer [--port PORT] [--no-open]
      Open the interactive audit in your browser.
  npx skill-layer audit [--project PATH | --user-only] [--json]
      Print the audit in the terminal.

Options:
  --port PORT     Port on 127.0.0.1 (default: $PORT if set, otherwise any
                  free port)
  --no-open       Print the URL without opening a browser
  --project PATH  Project folder to include (default: the current folder,
                  unless it is your home folder)
  --user-only     Check only your user and system skill folders
  --json          Print the complete report as JSON
  -v, --version   Show the version
  -h, --help      Show this help

Exit status is 0 when the audit ran, including when it reports findings, and 1
when it could not run.

Skill Layer only reads skill folders. It never installs, edits or removes skills.
`

const commandOptions = {
  open: new Set(['port', 'no-open']),
  audit: new Set(['project', 'user-only', 'json']),
}

function portNumber(value: string, fromEnvironment: boolean): number {
  if (!/^\d+$/.test(value) || Number(value) > 65_535)
    throw new Error(
      fromEnvironment
        ? 'The PORT environment variable must be an integer between 0 and 65535. Unset it or pass --port.'
        : 'Port must be an integer between 0 and 65535.',
    )
  return Number(value)
}

const parseErrors = new Set([
  'ERR_PARSE_ARGS_UNKNOWN_OPTION',
  'ERR_PARSE_ARGS_INVALID_OPTION_VALUE',
  'ERR_PARSE_ARGS_UNEXPECTED_POSITIONAL',
])

function version(): string {
  const manifest: unknown = JSON.parse(
    readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
  )
  return manifest &&
    typeof manifest === 'object' &&
    'version' in manifest &&
    typeof manifest.version === 'string'
    ? manifest.version
    : 'unknown'
}

function defaultProject(cwd: string): string | undefined {
  const folder = realpathSync(cwd)
  return folder === realpathSync(homedir()) ? undefined : folder
}

export function browserCommand(
  url: string,
  platform: NodeJS.Platform = process.platform,
  systemRoot = process.env.SystemRoot,
): [string, string[]] {
  if (platform === 'darwin') return ['open', [url]]
  if (platform !== 'win32') return ['xdg-open', [url]]
  // Windows looks for a bare program name in the current folder first.
  if (!systemRoot) throw new Error('SystemRoot is not set.')
  return [
    win32.join(systemRoot, 'System32', 'rundll32.exe'),
    ['url.dll,FileProtocolHandler', url],
  ]
}

async function openBrowser(url: string) {
  const [command, args] = browserCommand(url)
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

async function printAudit(values: {
  project?: string
  'user-only': boolean
  json: boolean
}) {
  if (values.project !== undefined && values['user-only'])
    throw new Error('Use either --project or --user-only, not both.')
  const projectPath = values['user-only']
    ? undefined
    : values.project === undefined
      ? defaultProject(process.cwd())
      : values.project.startsWith('~/')
        ? values.project
        : resolve(values.project)
  const report = await auditSkills(projectPath ? { projectPath } : {})
  process.stdout.write(
    values.json
      ? `${JSON.stringify(report, null, 2)}\n`
      : formatAuditReport(report, {
          home: realpathSync(homedir()),
          style: (format, text) =>
            styleText(format, text, { stream: process.stdout }),
          columns: process.stdout.isTTY ? process.stdout.columns : undefined,
        }),
  )
}

async function openAudit(values: { port?: string; 'no-open': boolean }) {
  const fromEnvironment = values.port === undefined && !!process.env.PORT
  const port = portNumber(
    values.port ?? process.env.PORT ?? '0',
    fromEnvironment,
  )
  const staticDir = fileURLToPath(new URL('../../build/audit', import.meta.url))
  let app: Awaited<ReturnType<typeof startServer>>
  try {
    app = await startServer({
      staticDir,
      port,
      defaultProject: defaultProject(process.cwd()),
    })
  } catch (error) {
    if (hasCode(error, 'EADDRINUSE'))
      throw new Error(
        fromEnvironment
          ? `Port ${port} from the PORT environment variable is already in use. Unset PORT or pass --port.`
          : `Port ${port} is already in use. Choose another with --port, or leave it out to use a free port.`,
      )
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
  process.stdout.write(`Skill Layer: ${app.url}\nPress Ctrl+C to stop.\n`)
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

function parse(args: string[]) {
  try {
    return parseArgs({
      args,
      options: {
        port: { type: 'string' },
        'no-open': { type: 'boolean', default: false },
        project: { type: 'string' },
        'user-only': { type: 'boolean', default: false },
        json: { type: 'boolean', default: false },
        version: { type: 'boolean', short: 'v', default: false },
        help: { type: 'boolean', short: 'h', default: false },
      },
      strict: true,
      allowPositionals: true,
      tokens: true,
    })
  } catch (error) {
    if (
      error instanceof Error &&
      'code' in error &&
      typeof error.code === 'string' &&
      parseErrors.has(error.code)
    )
      throw new Error(
        `${error.message.split(/\.\s|\n/)[0].replace(/\.?$/, '.')} Run npx skill-layer --help.`,
      )
    throw error
  }
}

export async function main(args: string[] = process.argv.slice(2)) {
  const { values, positionals, tokens } = parse(args)
  if (values.help) {
    process.stdout.write(help)
    return
  }
  if (values.version) {
    process.stdout.write(`${version()}\n`)
    return
  }
  if (positionals.length > 1 || (positionals[0] && positionals[0] !== 'audit'))
    throw new Error(
      `Unknown command '${positionals.join(' ')}'. Run npx skill-layer --help.`,
    )
  const command = positionals[0] === 'audit' ? 'audit' : 'open'
  for (const token of tokens)
    if (token.kind === 'option' && !commandOptions[command].has(token.name))
      throw new Error(
        command === 'audit'
          ? `--${token.name} applies to the browser audit, not npx skill-layer audit.`
          : `--${token.name} applies to npx skill-layer audit.`,
      )
  if (command === 'audit') await printAudit(values)
  else await openAudit(values)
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
