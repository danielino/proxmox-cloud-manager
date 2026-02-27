import { lazy, Suspense } from 'react';
import { Spinner } from '@patternfly/react-core';
import type { SelectionState } from '../AppShell';
import { useInventoryFolders, useInventoryPlacements } from '@/features/inventory/api';
import { useClusters, useResources } from '@/features/clusters/api';

const VmView = lazy(() =>
  import('./VmView').then((m) => ({ default: m.VmView })),
);

// ─── Cluster summary panel ────────────────────────────────────────────────────

function ClusterSummary({ clusterId }: { clusterId: string }) {
  const { data: clusters } = useClusters();
  const { data: folders } = useInventoryFolders(clusterId);
  const { data: resources } = useResources(clusterId);

  const cluster = clusters?.find((c) => c.id === clusterId);
  const folderCount = folders?.length ?? 0;
  const vmCount = resources?.length ?? 0;

  return (
    <div style={{ padding: '24px 32px' }}>
      <h2 style={{ margin: '0 0 4px', fontSize: '1.25rem', fontWeight: 700 }}>
        {cluster?.name ?? clusterId}
      </h2>
      <p style={{ margin: '0 0 24px', color: '#6a6e73', fontSize: '0.875rem' }}>Inventory overview</p>
      <div style={{ display: 'flex', gap: 24 }}>
        <StatCard label="Folders" value={folderCount} />
        <StatCard label="VMs / Containers" value={vmCount} />
      </div>
    </div>
  );
}

function StatCard({ label, value }: { label: string; value: number }) {
  return (
    <div
      style={{
        background: '#f5f5f5',
        borderRadius: 8,
        padding: '16px 24px',
        minWidth: 120,
        textAlign: 'center',
      }}
    >
      <div style={{ fontSize: '1.75rem', fontWeight: 700, color: '#151515' }}>{value}</div>
      <div style={{ fontSize: '0.8rem', color: '#6a6e73', marginTop: 4 }}>{label}</div>
    </div>
  );
}

// ─── Folder detail panel ──────────────────────────────────────────────────────

function FolderPanel({
  clusterId,
  folderId,
  onVmSelect,
}: {
  clusterId: string;
  folderId: string;
  onVmSelect: (vmid: number, node: string) => void;
}) {
  const { data: folders } = useInventoryFolders(clusterId);
  const { data: placements } = useInventoryPlacements(clusterId);
  const { data: resources } = useResources(clusterId);

  const folder = folders?.find((f) => f.id === folderId);
  const subfolders = folders?.filter((f) => f.parentId === folderId) ?? [];
  const folderVmids = new Set(
    (placements ?? []).filter((p) => p.folderId === folderId).map((p) => p.vmid),
  );
  const vms = (resources ?? []).filter((r) => folderVmids.has(r.vmid));

  if (!folder) return <div style={{ padding: 24, color: '#6a6e73' }}>Folder not found.</div>;

  return (
    <div style={{ padding: '24px 32px' }}>
      <h2 style={{ margin: '0 0 4px', fontSize: '1.25rem', fontWeight: 700 }}>
        📁 {folder.name}
      </h2>
      <p style={{ margin: '0 0 24px', color: '#6a6e73', fontSize: '0.875rem' }}>
        {subfolders.length} subfolder{subfolders.length !== 1 ? 's' : ''}, {vms.length} VM{vms.length !== 1 ? 's' : ''}
      </p>
      {subfolders.length > 0 && (
        <section style={{ marginBottom: 24 }}>
          <div style={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', color: '#6a6e73', marginBottom: 8, letterSpacing: '0.06em' }}>
            Subfolders
          </div>
          {subfolders.map((sf) => (
            <div key={sf.id} style={{ padding: '6px 0', fontSize: '0.875rem' }}>📁 {sf.name}</div>
          ))}
        </section>
      )}
      {vms.length > 0 && (
        <section>
          <div style={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', color: '#6a6e73', marginBottom: 8, letterSpacing: '0.06em' }}>
            Virtual Machines
          </div>
          {vms.map((vm) => (
            <div
              key={vm.id}
              style={{ padding: '6px 0', fontSize: '0.875rem', cursor: 'pointer', color: '#0066cc' }}
              onClick={() => onVmSelect(vm.vmid, vm.node)}
            >
              💻 {vm.name} <span style={{ color: '#6a6e73' }}>#{vm.vmid}</span>
            </div>
          ))}
        </section>
      )}
      {vms.length === 0 && subfolders.length === 0 && (
        <p style={{ color: '#6a6e73', fontSize: '0.875rem' }}>This folder is empty.</p>
      )}
    </div>
  );
}

// ─── Root summary ─────────────────────────────────────────────────────────────

function InventoryRoot() {
  const { data: clusters } = useClusters();
  return (
    <div style={{ padding: '24px 32px' }}>
      <h2 style={{ margin: '0 0 4px', fontSize: '1.25rem', fontWeight: 700 }}>Inventory</h2>
      <p style={{ margin: '0 0 24px', color: '#6a6e73', fontSize: '0.875rem' }}>
        Organise VMs into folders across {clusters?.length ?? 0} cluster{(clusters?.length ?? 0) !== 1 ? 's' : ''}.
      </p>
      <p style={{ color: '#6a6e73', fontSize: '0.875rem' }}>
        Select a cluster or folder in the sidebar to explore.
      </p>
    </div>
  );
}

// ─── InventoryView ────────────────────────────────────────────────────────────

export function InventoryView({
  selection,
  onSelectionChange,
}: {
  selection: SelectionState;
  onSelectionChange: (sel: SelectionState) => void;
}) {
  if (selection.kind === 'inventory-vm') {
    return (
      <Suspense fallback={<Spinner size="xl" />}>
        <VmView
          clusterId={selection.clusterId}
          vmid={selection.vmid}
          node={selection.node}
          onBack={() =>
            onSelectionChange({ kind: 'inventory-cluster', clusterId: selection.clusterId })
          }
        />
      </Suspense>
    );
  }

  if (selection.kind === 'inventory-folder') {
    return (
      <FolderPanel
        clusterId={selection.clusterId}
        folderId={selection.folderId}
        onVmSelect={(vmid, node) =>
          onSelectionChange({
            kind: 'inventory-vm',
            clusterId: selection.clusterId,
            vmid,
            node,
          })
        }
      />
    );
  }

  if (selection.kind === 'inventory-cluster') {
    return <ClusterSummary clusterId={selection.clusterId} />;
  }

  return <InventoryRoot />;
}
