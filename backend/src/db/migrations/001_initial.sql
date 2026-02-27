-- Migration 001: Initial schema
-- Tables: clusters, users, user_cluster_access, audit_log_entries

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ─── Clusters ─────────────────────────────────────────────────────────────────

CREATE TABLE clusters (
  id              UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  name            VARCHAR(64)   NOT NULL UNIQUE,
  endpoints       JSONB         NOT NULL,
  api_token_id    VARCHAR(256)  NOT NULL,
  api_token_secret VARCHAR(256) NOT NULL,
  tls_verify      BOOLEAN       NOT NULL DEFAULT false,
  tls_fingerprint VARCHAR(128),
  status          VARCHAR(20)   NOT NULL DEFAULT 'disconnected'
                    CHECK (status IN ('connected', 'disconnected', 'error')),
  proxmox_version VARCHAR(20),
  created_at      TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

-- ─── Users ────────────────────────────────────────────────────────────────────

CREATE TABLE users (
  id            UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  username      VARCHAR(64)   NOT NULL UNIQUE,
  email         VARCHAR(256)  NOT NULL UNIQUE,
  password_hash VARCHAR(256),
  role          VARCHAR(20)   NOT NULL DEFAULT 'developer'
                  CHECK (role IN ('admin', 'operator', 'developer')),
  auth_provider VARCHAR(20)   NOT NULL DEFAULT 'local'
                  CHECK (auth_provider IN ('local', 'ldap')),
  last_login_at TIMESTAMPTZ,
  created_at    TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

-- ─── User Cluster Access ──────────────────────────────────────────────────────

CREATE TABLE user_cluster_access (
  user_id    UUID  NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cluster_id UUID  NOT NULL REFERENCES clusters(id) ON DELETE CASCADE,
  granted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, cluster_id)
);

-- ─── Audit Log ────────────────────────────────────────────────────────────────

CREATE TABLE audit_log_entries (
  id            UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID          REFERENCES users(id) ON DELETE SET NULL,
  username      VARCHAR(64)   NOT NULL,
  action        VARCHAR(128)  NOT NULL,
  resource_type VARCHAR(64)   NOT NULL,
  resource_id   UUID,
  resource_name VARCHAR(256),
  cluster_id    UUID          REFERENCES clusters(id) ON DELETE SET NULL,
  details       JSONB,
  ip_address    INET,
  user_agent    TEXT,
  created_at    TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_audit_log_user_id    ON audit_log_entries(user_id);
CREATE INDEX idx_audit_log_created_at ON audit_log_entries(created_at DESC);
CREATE INDEX idx_audit_log_resource   ON audit_log_entries(resource_type, resource_id);
CREATE INDEX idx_audit_log_cluster_id ON audit_log_entries(cluster_id);

