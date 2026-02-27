-- Migration 003: SDN — virtual_networks, ip_allocations

CREATE EXTENSION IF NOT EXISTS "citext";

CREATE TABLE virtual_networks (
  id            UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  name          VARCHAR(64)   NOT NULL,
  cluster_id    UUID          NOT NULL REFERENCES clusters(id) ON DELETE CASCADE,
  cidr          CIDR          NOT NULL,
  gateway       INET          NOT NULL,
  vni           INTEGER       NOT NULL UNIQUE,
  pve_zone_id   VARCHAR(64)   NOT NULL,
  pve_vnet_id   VARCHAR(64)   NOT NULL,
  dhcp_enabled  BOOLEAN       NOT NULL DEFAULT false,
  dhcp_range_start INET,
  dhcp_range_end   INET,
  state         VARCHAR(20)   NOT NULL DEFAULT 'creating'
                  CHECK (state IN ('creating','active','deleting','error')),
  created_at    TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  UNIQUE (cluster_id, name)
);

CREATE INDEX idx_virtual_networks_cluster_id ON virtual_networks(cluster_id);
CREATE INDEX idx_virtual_networks_vni ON virtual_networks(vni);

CREATE TABLE ip_allocations (
  id            UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  network_id    UUID          NOT NULL REFERENCES virtual_networks(id) ON DELETE CASCADE,
  ip_address    INET          NOT NULL,
  mac_address   MACADDR,
  resource_type VARCHAR(20)   NOT NULL
                  CHECK (resource_type IN ('gateway','paas_service','replica','reserved')),
  resource_id   UUID,
  state         VARCHAR(20)   NOT NULL DEFAULT 'allocated'
                  CHECK (state IN ('allocated','released')),
  allocated_at  TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  released_at   TIMESTAMPTZ,
  UNIQUE (network_id, ip_address)
);

CREATE INDEX idx_ip_allocations_network_id ON ip_allocations(network_id);
CREATE INDEX idx_ip_allocations_resource_id ON ip_allocations(resource_id);
