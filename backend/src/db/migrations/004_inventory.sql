-- Migration 004: Inventory — folders and VM placements

CREATE TABLE inventory_folders (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  cluster_id  UUID        NOT NULL REFERENCES clusters(id) ON DELETE CASCADE,
  parent_id   UUID        REFERENCES inventory_folders(id) ON DELETE CASCADE,
  name        VARCHAR(64) NOT NULL,
  sort_order  INTEGER     NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (cluster_id, parent_id, name)
);
CREATE INDEX idx_inventory_folders_cluster_id ON inventory_folders (cluster_id);
CREATE INDEX idx_inventory_folders_parent_id ON inventory_folders (parent_id);

CREATE TABLE inventory_vm_placements (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  cluster_id  UUID        NOT NULL REFERENCES clusters(id) ON DELETE CASCADE,
  vmid        INTEGER     NOT NULL,
  folder_id   UUID        REFERENCES inventory_folders(id) ON DELETE SET NULL,
  placed_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (cluster_id, vmid)
);
CREATE INDEX idx_inventory_vm_placements_cluster_id ON inventory_vm_placements (cluster_id);
CREATE INDEX idx_inventory_vm_placements_folder_id ON inventory_vm_placements (folder_id);
