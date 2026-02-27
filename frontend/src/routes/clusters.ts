import { createRoute } from '@tanstack/react-router';
import { lazy } from 'react';
import { rootRoute } from './root';

export const clustersListRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/clusters',
  component: lazy(() =>
    import('@/features/clusters/ClustersPage').then((m) => ({ default: m.ClustersPage })),
  ),
});

export const clusterDetailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/clusters/$clusterId',
  component: lazy(() =>
    import('@/features/clusters/ClusterDetailPage').then((m) => ({ default: m.ClusterDetailPage })),
  ),
});
