import { rm } from 'node:fs/promises'

await Promise.all(
  ['server', 'shared', 'tests'].map((directory) =>
    rm(new URL(`../dist/${directory}`, import.meta.url), {
      recursive: true,
      force: true,
    }),
  ),
)
