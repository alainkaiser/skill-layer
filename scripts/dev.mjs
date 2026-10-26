import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const children = new Set()
let stopping = false
function stop(code = 0) {
  if (stopping) return
  stopping = true
  process.exitCode = code
  for (const child of children) child.kill('SIGTERM')
}
function run(args, options = {}) {
  const child = spawn(process.execPath, args, {
    cwd: root,
    stdio: 'inherit',
    ...options,
  })
  children.add(child)
  child.once('error', (error) => {
    process.stderr.write(`${error.message}\n`)
    stop(1)
  })
  child.once('exit', (code) => {
    children.delete(child)
    if (!stopping) stop(code ?? 1)
  })
  return child
}
const shutdownSignals = ['SIGINT', 'SIGTERM', 'SIGHUP']
if (process.platform === 'win32') shutdownSignals.push('SIGBREAK')
for (const signal of shutdownSignals) process.on(signal, () => stop())

const build = spawn(
  process.execPath,
  ['node_modules/typescript/bin/tsc', '-p', 'tsconfig.server.json'],
  { cwd: root, stdio: 'inherit' },
)
children.add(build)
build.once('error', (error) => {
  process.stderr.write(`${error.message}\n`)
  process.exitCode = 1
})
build.once('exit', (code) => {
  children.delete(build)
  if (code !== 0 || stopping) {
    process.exitCode = code ?? 1
    return
  }
  const port = process.env.SKILL_LAYER_DEV_PORT ?? '4186'
  run(['--watch', 'dist/server/cli.js', '--port', port, '--no-open'])
  run([
    'node_modules/typescript/bin/tsc',
    '-p',
    'tsconfig.server.json',
    '--watch',
    '--preserveWatchOutput',
  ])
  run(
    [
      'node_modules/@react-router/dev/bin.cjs',
      'dev',
      '--host',
      '127.0.0.1',
      '--port',
      '5173',
      '--strictPort',
    ],
    {
      env: {
        ...process.env,
        SKILL_LAYER_API_ORIGIN: `http://127.0.0.1:${port}`,
      },
    },
  )
})
