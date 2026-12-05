import { redirect } from 'react-router'
import { authContext } from '~/services/auth.server'
import type { Route } from './+types/auth'

export async function loader({ request, params, context }: Route.LoaderArgs) {
  if (params.operation === 'login' || params.operation === 'logout')
    return redirect('/', 303)
  if (params.operation !== 'callback')
    throw new Response('Not found.', { status: 404 })
  const url = new URL(request.url)
  const code = url.searchParams.get('code')
  if (!code || code.length > 4096 || url.searchParams.has('error'))
    return redirect('/?notice=sign-in-failed', 303)
  const scope = context.get(authContext)
  const { error } = await scope.client.auth.exchangeCodeForSession(code)
  if (error) return redirect('/?notice=sign-in-failed', 303)
  return redirect('/', 303)
}

export async function action({ request, params, context }: Route.ActionArgs) {
  if (request.method !== 'POST')
    throw new Response('Use POST.', { status: 405 })
  const scope = context.get(authContext)
  if (params.operation === 'login') {
    const { data, error } = await scope.client.auth.signInWithOAuth({
      provider: 'github',
      options: {
        redirectTo: `${scope.origin}/auth/callback`,
        skipBrowserRedirect: true,
      },
    })
    if (error || !data.url)
      throw new Response('GitHub sign-in could not be started.', {
        status: 502,
      })
    return redirect(data.url, 303)
  }
  if (params.operation === 'logout') {
    const form = await request.formData()
    const expected = form.get('account')
    let user: Awaited<ReturnType<typeof scope.currentUser>> | undefined
    try {
      user = await scope.currentUser()
    } catch (error) {
      if (!(error instanceof Response)) throw error
    }
    if (user && user.id !== expected) return redirect('/', 303)
    const { error } = await scope.client.auth.signOut({ scope: 'local' })
    return redirect(error ? '/?notice=signed-out-locally' : '/', 303)
  }
  throw new Response('Not found.', { status: 404 })
}
