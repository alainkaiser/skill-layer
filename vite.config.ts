import { readFile } from 'node:fs/promises'
import { reactRouter } from '@react-router/dev/vite'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

export default defineConfig(({ command }) => ({
  ssr: command === 'build' ? { noExternal: true } : undefined,
  plugins: [
    tailwindcss(),
    reactRouter(),
    {
      name: 'font-license-notices',
      apply: 'build',
      async generateBundle() {
        const notices = await Promise.all(
          ['geist', 'geist-mono'].map(async (font) => {
            const name = `@fontsource-variable/${font}`
            const license = await readFile(
              new URL(`./node_modules/${name}/LICENSE`, import.meta.url),
              'utf8',
            )
            return `${name}\n\n${license}`
          }),
        )
        this.emitFile({
          type: 'asset',
          fileName: 'FONT-LICENSES.txt',
          source: notices.join('\n\n---\n\n'),
        })
      },
    },
  ],
  build: { license: { fileName: 'THIRD-PARTY-NOTICES.md' } },
  resolve: { tsconfigPaths: true },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
}))
