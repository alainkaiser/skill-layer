import { readFile } from 'node:fs/promises'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  root: 'audit',
  plugins: [
    tailwindcss(),
    {
      name: 'font-license-notices',
      apply: 'build',
      async generateBundle() {
        const notices = await Promise.all(
          ['geist', 'geist-mono'].map(async (font) => {
            const name = `@fontsource-variable/${font}`
            return `${name}\n\n${await readFile(new URL(`./node_modules/${name}/LICENSE`, import.meta.url), 'utf8')}`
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
  resolve: { tsconfigPaths: true },
  build: {
    outDir: '../build/audit',
    emptyOutDir: true,
    license: { fileName: 'THIRD-PARTY-NOTICES.md' },
  },
})
