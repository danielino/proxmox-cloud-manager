import { createRoute, createRouter, redirect } from '@tanstack/react-router';
import { lazy } from 'react';
import { rootRoute } from './root';
import { AppShell } from '@/components/layout/AppShell';

function isTokenValid(token: string | null): boolean {
  if (!token) return false;
  try {
    const payload = JSON.parse(atob(token.split('.')[1]!)) as { exp?: number };
    return !payload.exp || payload.exp * 1000 > Date.now();
  } catch {
    return false;
  }
}

// Protected route — redirects to /login if no token or token expired
const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: AppShell,
  beforeLoad: () => {
    const token = localStorage.getItem('auth_token');
    if (!isTokenValid(token)) {
      localStorage.removeItem('auth_token');
      throw redirect({ to: '/login' });
    }
  },
});

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  component: lazy(() =>
    import('@/features/settings/LoginPage').then((m) => ({ default: m.LoginPage })),
  ),
});

const routeTree = rootRoute.addChildren([appRoute, loginRoute]);

export const router = createRouter({
  routeTree,
  defaultNotFoundComponent: () => null,
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
