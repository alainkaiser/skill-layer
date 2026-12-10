import geist from '@fontsource-variable/geist/files/geist-latin-wght-normal.woff2?url'
import geistMono from '@fontsource-variable/geist-mono/files/geist-mono-latin-wght-normal.woff2?url'
import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
} from 'react-router'
import type { Route } from './+types/root'
import { buttonClassName } from './components/ui/button'
import { Toaster } from './components/ui/toaster'
import { Wordmark } from './components/ui/wordmark'
import { authMiddleware } from './services/auth.server'
import './app.css'

export const middleware = [authMiddleware]

export const meta: Route.MetaFunction = () => [{ title: 'Skill Layer' }]

export const links: Route.LinksFunction = () =>
  [geist, geistMono].map((href) => ({
    rel: 'preload',
    href,
    as: 'font',
    type: 'font/woff2',
    crossOrigin: 'anonymous',
  }))

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="theme-color" content="#1a1918" />
        <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        <Meta />
        {/* Links would copy the CSP nonce, which browsers hide after load, so
            hydration would report a mismatch; 'self' already allows them. */}
        <Links nonce="" />
      </head>
      <body>
        <div className="isolate">{children}</div>
        <Toaster />
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  )
}

export default function App() {
  return <Outlet />
}

export function HydrateFallback() {
  return (
    <p role="status" className="p-6 text-muted-foreground">
      Opening your library…
    </p>
  )
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  const notFound = isRouteErrorResponse(error) && error.status === 404
  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center gap-3 p-6">
      <Wordmark className="mb-6 text-xl" />
      <h1 className="text-balance font-[520] text-[1.75rem] leading-tight tracking-[-0.02em]">
        {notFound ? 'Page not found' : 'Something went wrong'}
      </h1>
      <p className="text-muted-foreground">
        {notFound
          ? 'There is no page at this address.'
          : 'Skill Layer hit an unexpected error.'}
      </p>
      <div className="mt-3">
        <a href="/" className={buttonClassName({ variant: 'primary' })}>
          {notFound ? 'Back to Skill Layer' : 'Try again'}
        </a>
      </div>
      {import.meta.env.DEV && error instanceof Error && (
        <pre className="overflow-auto text-xs">{error.stack}</pre>
      )}
    </main>
  )
}
