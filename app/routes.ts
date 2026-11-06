import { index, type RouteConfig, route } from '@react-router/dev/routes'

export default [
  index('routes/home.tsx'),
  route('auth/:operation', 'routes/auth.ts'),
  route('api/:operation', 'routes/api.ts'),
] satisfies RouteConfig
