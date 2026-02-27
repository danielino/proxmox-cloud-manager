# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Cloud Manager is an advanced web console for Proxmox VE that extends the default management interface with:
- Infrastructure management (clusters, nodes, VMs, LXC, storage)
- PaaS provisioning (multiple service types on top of Proxmox infrastructure)
- Software-Defined Networking (SDN) abstraction layer over Proxmox networking

The project is actively developed. Phases 1–3 are complete and running. Phase 4+ (PaaS, SDN, monitoring) is next.

## Dev Environment

```bash
# Start DB (port 5434)
docker compose -f docker-compose.dev.yml up -d postgres

# Run migrations + seed admin user
npm run db:migrate
npm run db:seed        # creates admin / admin123

# Start backend (port 3001) + frontend (port 5173)
npm run dev
```

**DB connection**: `postgresql://cloudmanager:cloudmanager@localhost:5434/cloudmanager`
**Login**: `admin` / `admin123`

## Architecture

### Monorepo layout
```
backend/   — Fastify 5, Node.js 20, TypeScript strict
frontend/  — React 18, Vite 6, TypeScript strict
shared/    — @cloud-manager/shared: types (models, api, ws, plugin)
specs/     — Feature specifications (speckit workflow)
```

### Backend (`backend/src/`)
- `api/auth/` — JWT login/refresh/me routes
- `api/clusters/` — clusters, nodes, resources, tasks routes
- `core/auth/` — JWT (sign/verify), RBAC (3 roles), user-service (local + LDAP placeholder)
- `core/proxmox/` — ProxmoxClient (axios + token auth), ClusterManager (failover), rate-limiter (p-queue), task-poller (UPID, exp. backoff), cluster-service
- `core/audit/` — audit-service (logAction, queryAuditLog)
- `core/errors.ts` — PaaSError hierarchy (code, httpStatus, retryable, toJSON)
- `core/plugins/` — plugin-registry, config-validator (ajv), base-plugin, rollback-tracker (LIFO), state-machine (10 states)
- `db/` — pool.ts (queryOne/queryMany/execute), migrate.ts (auto-run on startup), seed.ts, migrations/, queries/clusters.ts
- `ws/` — WebSocket server (JWT auth), topic-manager (pub/sub), resource-poller (diff-emit), vnc-proxy

### Frontend (`frontend/src/`)
- `components/layout/AppShell.tsx` — main shell: PatternFly Page + custom sidebar nav tree + masthead + bottom tasks panel
- `components/layout/views/` — RootView, ClusterView, NodeView, VmView (tabs: overview, hardware, network, storage, console, options, snapshots), StorageView
- `components/shared/` — ConfirmDialog, EmptyState, ErrorState, LoadingState, ResourceCard, StatusIndicator
- `features/clusters/` — ClustersPage, ClusterDetailPage, ResourceList (TanStack Table), VmActions, AddClusterDialog, VmDetailPanel, api.ts (hooks + query keys)
- `features/services/` — ServicesPage (placeholder)
- `features/networks/` — NetworksPage (placeholder)
- `features/monitoring/` — MonitoringPage (placeholder)
- `features/settings/` — LoginPage, SettingsPage
- `lib/` — api-client.ts (axios, unwraps .data), query-client.ts, ws-manager.ts, query-keys.ts, utils.ts
- `hooks/` — useRealtimeSubscription
- `routes/` — TanStack Router (/, /login), AppShell as root protected route

### VNC Console
- Backend: `ws/vnc-proxy.ts` — WebSocket proxy to Proxmox `vncwebsocket` endpoint
- Auth: `PVEAPIToken=user@realm!tokenname=secret` header (note: `=` not space after PVEAPIToken)
- Frontend: `public/novnc/vnc.html` — static page, loads `/novnc/rfb.bundle.js`
- Bundle: esbuild compiles `@novnc/novnc/lib/rfb.js` → `public/novnc/rfb.bundle.js` at Vite startup (gitignored)
- Import pattern: `const mod = await import('/novnc/rfb.bundle.js'); const RFB = mod.default?.default ?? mod.default;`

## Key Patterns

- **RBAC**: `authenticate` preHandler extracts JWT; `requirePermission(p)` checks role matrix
- **DB helpers**: `queryOne<T>`, `queryMany<T>`, `execute` from `backend/src/db/pool.ts`
- **Frontend API**: `apiClient.get/post/put/delete` unwraps `.data`; React Query hooks in `features/*/api.ts`
- **WebSocket**: `wsManager.subscribe(topic, handler)` in frontend; `topicManager.publish(topic, payload)` in backend
- **Selection state**: AppShell manages `SelectionState` (root/cluster/node/vm/services/networks/monitoring/settings), persisted in sessionStorage
- **Plugin interface**: `IPaaSPlugin` in shared, `BasePaaSPlugin` abstract in backend

## Speckit Workflow

Feature development follows a specification-first pipeline:

1. `/speckit.specify` — Create feature spec
2. `/speckit.clarify` — Refine underspecified areas
3. `/speckit.plan` — Generate implementation plan
4. `/speckit.tasks` — Generate dependency-ordered tasks
5. `/speckit.implement` — Execute tasks
6. `/speckit.checklist` — Validate the feature
7. `/speckit.analyze` — Cross-artifact consistency check
8. `/speckit.taskstoissues` — Convert tasks to GitHub issues

Artifacts: `specs/<number>-<short-name>/spec.md`, `plan.md`, `tasks.md`, `checklists/`

## Implementation Status (001-proxmox-cloud-console)

- **Phase 1** (Setup): COMPLETE
- **Phase 2** (Foundation — auth, DB, Proxmox client, WebSocket, plugins, frontend shell): COMPLETE
- **Phase 3** (US1 — cluster/node/VM infrastructure management): COMPLETE
- **Phase 4+** (PaaS services, SDN, monitoring, settings): NOT STARTED — next tasks T075+

## Branching

Gitflow: `main` and `develop` protected. Active branch: `001-proxmox-cloud-console`. All merges to `main` tagged with SemVer.

## Constitution Standards

- Cyclomatic complexity ≤ 10 per function
- WCAG 2.1 AA accessibility
- LCP < 2.5s, API p95 < 200ms, interactions < 100ms
- Bundle size increases > 5% require justification
