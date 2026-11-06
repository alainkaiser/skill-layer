import { spawnSync } from 'node:child_process'
import { readdir } from 'node:fs/promises'

const paths = (
  await Promise.all(
    ['server', 'tests'].map(async (dir) =>
      (
        await readdir(dir)
      )
        .filter((name) => name.endsWith('.test.ts'))
        .map((name) => `dist/${dir}/${name.replace(/\.ts$/, '.js')}`),
    ),
  )
).flat()
const result = spawnSync(process.execPath, ['--test', ...paths], {
  stdio: 'inherit',
})
if (result.error) throw result.error
process.exitCode = result.status ?? 1
