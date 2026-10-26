import { reactRouter } from '@react-router/dev/vite'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

const apiOrigin = process.env.SKILL_LAYER_API_ORIGIN ?? 'http://127.0.0.1:4186'
const devOrigin = 'http://127.0.0.1:5173'

export default defineConfig({
  plugins: [tailwindcss(), reactRouter()],
  resolve: { tsconfigPaths: true },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: apiOrigin,
        changeOrigin: true,
        configure(proxy) {
          proxy.on('proxyReq', (outgoing, incoming) => {
            const origin = incoming.headers.origin
            const referer = incoming.headers.referer
            if (
              incoming.headers.host !== new URL(devOrigin).host ||
              (origin && origin !== devOrigin) ||
              (referer && !referer.startsWith(`${devOrigin}/`))
            ) {
              outgoing.destroy(
                new Error('Cross-origin requests are not allowed.'),
              )
              return
            }
            if (origin) outgoing.setHeader('Origin', apiOrigin)
            if (referer) outgoing.setHeader('Referer', `${apiOrigin}/`)
          })
        },
      },
    },
  },
})
