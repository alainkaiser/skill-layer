import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
} from 'react-router'
import { Toaster } from 'sonner'
import type { Route } from './+types/root'
import { authMiddleware } from './services/auth.server'
import './app.css'

export const middleware = [authMiddleware]

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="theme-color" content="#f7f6f1" />
        <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
        <Meta />
        <Links />
      </head>
      <body>
        <div className="isolate">{children}</div>
        <Toaster
          position="bottom-right"
          offset={{
            bottom:
              'calc(var(--selection-bar-height, 0px) + 24px + env(safe-area-inset-bottom, 0px))',
          }}
          mobileOffset={{
            bottom:
              'calc(var(--selection-bar-height, 0px) + 16px + env(safe-area-inset-bottom, 0px))',
          }}
          toastOptions={{ className: 'font-sans' }}
        />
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
      <h1 className="font-semibold text-xl">
        {notFound ? 'Page not found' : 'Something went wrong'}
      </h1>
      <p className="text-muted-foreground">
        {notFound
          ? 'This address does not exist.'
          : error instanceof Error
            ? error.message
            : 'The server could not open your library. Your saved data has not been reset.'}
      </p>
      <a
        href="/"
        className="font-medium text-primary underline underline-offset-2"
      >
        Try again
      </a>
      {import.meta.env.DEV && error instanceof Error && (
        <pre className="overflow-auto text-xs">{error.stack}</pre>
      )}
    </main>
  )
}
