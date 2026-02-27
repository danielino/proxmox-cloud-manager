-- Migration 002: PaaS tables
-- Tables: paas_services, paas_replicas, backups, operation_logs

-- ─── PaaS Services ────────────────────────────────────────────────────────────

CREATE TABLE paas_services (
  id               UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  name             VARCHAR(64)   NOT NULL,
  cluster_id       UUID          NOT NULL REFERENCES clusters(id) ON DELETE CASCADE,
  plugin_type      VARCHAR(64)   NOT NULL,
  plugin_version   VARCHAR(20)   NOT NULL,
  state            VARCHAR(20)   NOT NULL DEFAULT 'provisioning'
                     CHECK (state IN ('provisioning','running','stopped','scaling','error','maintenance','degraded','recovering','migrating','destroyed')),
  network_id       UUID,
  node_name        VARCHAR(64)   NOT NULL,
  proxmox_vmid     INTEGER,
  proxmox_type     VARCHAR(10)   NOT NULL DEFAULT 'lxc'
                     CHECK (proxmox_type IN ('qemu','lxc')),
  config           JSONB         NOT NULL DEFAULT '{}',
  resources        JSONB         NOT NULL DEFAULT '{}',
  endpoint         VARCHAR(256),
  credentials      JSONB,
  ip_address       INET,
  operation_id     UUID,
  created_at       TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  destroyed_at     TIMESTAMPTZ,
  UNIQUE (cluster_id, name)
);

CREATE INDEX idx_paas_services_cluster_state      ON paas_services(cluster_id, state);
CREATE INDEX idx_paas_services_cluster_plugin_type ON paas_services(cluster_id, plugin_type);
CREATE INDEX idx_paas_services_network_id          ON paas_services(network_id);

-- ─── PaaS Replicas ────────────────────────────────────────────────────────────

CREATE TABLE paas_replicas (
  id             UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  service_id     UUID          NOT NULL REFERENCES paas_services(id) ON DELETE CASCADE,
  role           VARCHAR(20)   NOT NULL CHECK (role IN ('primary','replica','arbiter')),
  node_name      VARCHAR(64)   NOT NULL,
  proxmox_vmid   INTEGER       NOT NULL,
  ip_address     INET,
  state          VARCHAR(20)   NOT NULL DEFAULT 'provisioning',
  created_at     TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

-- ─── Backups ──────────────────────────────────────────────────────────────────

CREATE TABLE backups (
  id                  UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  service_id          UUID          NOT NULL REFERENCES paas_services(id) ON DELETE CASCADE,
  proxmox_backup_id   VARCHAR(256)  NOT NULL,
  size_bytes          BIGINT,
  state               VARCHAR(20)   NOT NULL DEFAULT 'creating'
                        CHECK (state IN ('creating','completed','failed','restoring','deleted')),
  created_at          TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  completed_at        TIMESTAMPTZ
);

-- ─── Operation Logs ───────────────────────────────────────────────────────────

CREATE TABLE operation_logs (
  id                UUID          PRIMARY KEY,
  service_id        UUID          NOT NULL REFERENCES paas_services(id) ON DELETE CASCADE,
  operation_type    VARCHAR(32)   NOT NULL
                      CHECK (operation_type IN ('provision','scale','backup','destroy','migrate')),
  state             VARCHAR(20)   NOT NULL DEFAULT 'in_progress'
                      CHECK (state IN ('in_progress','completed','failed','rolled_back')),
  steps_completed   JSONB         NOT NULL DEFAULT '[]',
  compensations     JSONB         NOT NULL DEFAULT '[]',
  started_at        TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  completed_at      TIMESTAMPTZ
);

CREATE INDEX idx_operation_logs_service_state      ON operation_logs(service_id, state);
CREATE INDEX idx_operation_logs_in_progress        ON operation_logs(state) WHERE state = 'in_progress';
