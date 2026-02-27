# Cloud Manager

Advanced web console for Proxmox VE with PaaS provisioning and SDN abstraction.

## Prerequisites

- **Node.js** 20 LTS + **npm** 10+ (local dev)
- **Docker** 24+ + **Docker Compose** v2 (containerized)
- A running **Proxmox VE** 8.x instance (optional for development — can mock)

---

## Docker (recommended)

### Production stack

Starts PostgreSQL + backend + frontend (nginx), everything wired together.

```bash
# Copy and edit env (set JWT_SECRET at minimum)
cp .env.example .env

# Build and start
docker compose up -d

# Apply migrations
docker compose exec backend node backend/dist/db/migrate.js
```

| Service  | URL                        |
|----------|----------------------------|
| Frontend | http://localhost:8080       |
| Backend  | http://localhost:3001       |
| Health   | http://localhost:3001/health |

Override ports via env:

```bash
FRONTEND_PORT=9090 BACKEND_PORT=4000 docker compose up -d
```

### Dev — only the database

Spin up PostgreSQL (and a separate test DB) while running the app locally:

```bash
docker compose -f docker-compose.dev.yml up -d
```

| Service       | Host          | Port |
|---------------|---------------|------|
| Dev DB        | localhost     | 5432 |
| Test DB       | localhost     | 5433 |

---

## Local development (without Docker)

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment

```bash
cp .env.example .env
```

Edit `.env` and set at minimum:

```env
DATABASE_URL=postgresql://cloudmanager:cloudmanager@localhost:5432/cloudmanager
JWT_SECRET=<random string, at least 32 chars>
```

### 3. Start the database

```bash
docker compose -f docker-compose.dev.yml up -d
```

Or manually create the PostgreSQL database:

```bash
psql -U postgres -c "CREATE USER cloudmanager WITH PASSWORD 'cloudmanager';"
psql -U postgres -c "CREATE DATABASE cloudmanager OWNER cloudmanager;"
```

### 4. Run migrations

```bash
npm run db:migrate
```

### 5. Start the dev servers

```bash
npm run dev
```

This starts both servers in parallel:

| Service  | URL                          |
|----------|------------------------------|
| Backend  | http://localhost:3001         |
| Frontend | http://localhost:5174         |
| Health   | http://localhost:3001/health  |

> **Note:** if port `5173` is already in use, Vite automatically picks the next available port (5174, 5175, …). Set `VITE_PORT=5174` in `.env` or pass `--port` to override explicitly.

---

## Project structure

```
cloud-manager/
├── backend/          Node.js + Fastify API server
│   ├── src/
│   │   ├── api/      HTTP route handlers (auth, clusters, nodes, resources)
│   │   ├── core/     Business logic (auth, paas, proxmox, sdn, audit)
│   │   ├── db/       Migrations, connection pool, query helpers
│   │   └── ws/       WebSocket server, topic manager, resource poller
│   └── tests/
│       ├── unit/     Unit tests (Vitest)
│       ├── integration/  Integration tests (requires DB)
│       └── fixtures/ Mock API responses
│
├── frontend/         React 18 + Vite SPA
│   ├── src/
│   │   ├── features/ Feature modules (clusters, paas, sdn, monitoring)
│   │   ├── components/shared/  Reusable UI components
│   │   ├── hooks/    Custom React hooks
│   │   ├── lib/      API client, query client, WebSocket manager
│   │   └── routes/   TanStack Router route tree
│   └── tests/
│       ├── unit/     Component and hook tests (Vitest + Testing Library)
│       └── e2e/      End-to-end tests (Playwright)
│
├── shared/           TypeScript types shared between backend and frontend
│   └── types/        models.ts, api.ts, ws.ts, plugin.ts
│
└── specs/            Feature specifications and implementation plans
    └── 001-proxmox-cloud-console/
```

---

## Available commands

### Development

```bash
npm run dev              # Start backend + frontend concurrently
npm run dev:backend      # Backend only (tsx watch, hot reload)
npm run dev:frontend     # Frontend only (Vite HMR)
```

### Building

```bash
npm run build            # Build all workspaces (shared → backend → frontend)
npm run build:backend    # Build backend only
npm run build:frontend   # Build frontend only
```

### Testing

```bash
npm run test             # Run all tests across workspaces
npm run test:unit        # Unit tests only
npm run test:integration # Integration tests (requires DATABASE_URL)
npm run test:e2e         # Playwright e2e tests (requires running servers)
npm run test:coverage    # Unit tests with coverage report
```

For integration tests, set a separate test database:

```bash
TEST_DATABASE_URL=postgresql://cloudmanager:password@localhost:5432/cloudmanager_test \
  npm run test:integration
```

### Code quality

```bash
npm run lint             # ESLint across all workspaces
npm run lint:fix         # Auto-fix lint issues
npm run format           # Prettier (formats TS, TSX, JSON, MD)
npm run typecheck        # TypeScript strict check, no emit
```

### Database

```bash
npm run db:migrate       # Apply pending SQL migrations
npm run db:seed          # Seed with development data
```

---

## Environment variables

All variables live in `.env` at the project root. See `.env.example` for the full list.

| Variable | Required | Description |
|----------|----------|-------------|
| `DATABASE_URL` | Yes | PostgreSQL connection string |
| `JWT_SECRET` | Yes | Secret for signing JWTs (min 32 chars) |
| `JWT_EXPIRES_IN` | No | Token lifetime, default `8h` |
| `PORT` | No | Backend port, default `3001` |
| `HOST` | No | Bind address, default `0.0.0.0` |
| `NODE_ENV` | No | `development` or `production` |
| `VITE_API_BASE_URL` | No | Backend URL seen by browser, default `/api` |
| `VITE_WS_URL` | No | WebSocket URL seen by browser |
| `LOG_LEVEL` | No | `trace` / `debug` / `info` / `warn` / `error` |
| `LDAP_URL` | No | LDAP server URL (optional auth provider) |

---

## Adding a Proxmox cluster

1. Open the UI at http://localhost:5173
2. Log in (default admin user created by seed)
3. Go to **Clusters → Add Cluster**
4. Enter:
   - Cluster name
   - Proxmox node endpoints (host + port `8006`)
   - API token: create one in Proxmox under *Datacenter → API Tokens*
   - Token format: `user@realm!tokenid`
5. Click **Add Cluster** — the system validates the connection before saving

---

## Plugin system

PaaS plugins live in `backend/src/plugins/<name>/`. Each plugin requires:

```
plugins/
└── postgresql/
    ├── manifest.json      # Metadata, config schema, resource requirements
    ├── postgresql.plugin.ts  # Implements IPaaSPlugin interface
    └── index.ts
```

Plugins are loaded automatically at server startup. See `backend/src/core/paas/plugin-registry.ts`.

---

## Architecture overview

```
Browser
  └── React SPA (TanStack Router + Query)
        ├── REST: /api/v1/*  (Fastify)
        └── WS:  /ws         (Fastify WebSocket)

Fastify API Server
  ├── Auth (JWT + RBAC)
  ├── Cluster routes  →  ProxmoxClient (per cluster, with failover)
  ├── PaaS orchestrator  →  Plugin registry  →  Plugins
  ├── SDN service  →  Proxmox SDN API + IPAM
  └── WebSocket server  →  TopicManager  ←  ResourcePoller

PostgreSQL
  ├── clusters, users, user_cluster_access, audit_log_entries
  ├── paas_services, paas_replicas, backups, operation_logs
  └── virtual_networks, ip_allocations, firewall_rules, security_groups
```

Real-time updates flow: **ResourcePoller** polls Proxmox every 8s → diffs state → emits to **TopicManager** → pushed to subscribed browser clients → **TanStack Query** cache invalidated.
