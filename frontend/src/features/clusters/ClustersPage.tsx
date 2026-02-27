import { useState } from 'react';
import { Title, Button, Spinner, EmptyState, EmptyStateBody } from '@patternfly/react-core';
import { Table, Thead, Tbody, Tr, Th, Td } from '@patternfly/react-table';
import { useClusters, useDeleteCluster } from './api';
import { StatusIndicator } from '@/components/shared/StatusIndicator';
import { ErrorState } from '@/components/shared/ErrorState';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { AddClusterDialog } from './AddClusterDialog';
import type { Cluster } from '@cloud-manager/shared';

export function ClustersPage() {
  const { data: clusters, isLoading, error, refetch } = useClusters();
  const deleteCluster = useDeleteCluster();
  const [addOpen, setAddOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Cluster | null>(null);

  if (isLoading) return <Spinner size="xl" />;
  if (error) return <ErrorState message={String(error)} onRetry={refetch} />;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <Title headingLevel="h1" size="xl">Clusters</Title>
        <Button variant="primary" onClick={() => setAddOpen(true)}>
          + Add Cluster
        </Button>
      </div>

      {!clusters?.length ? (
        <EmptyState>
          <Title headingLevel="h2" size="lg">No clusters connected</Title>
          <EmptyStateBody>
            Add a Proxmox cluster to start managing your infrastructure.
          </EmptyStateBody>
          <Button variant="primary" onClick={() => setAddOpen(true)}>
            Add Cluster
          </Button>
        </EmptyState>
      ) : (
        <Table aria-label="Clusters table">
          <Thead>
            <Tr>
              <Th>Name</Th>
              <Th>Status</Th>
              <Th>Version</Th>
              <Th>Nodes</Th>
              <Th>Created</Th>
              <Th />
            </Tr>
          </Thead>
          <Tbody>
            {clusters.map((cluster) => (
              <Tr key={cluster.id}>
                <Td>
                  <span style={{ fontWeight: 500 }}>{cluster.name}</span>
                </Td>
                <Td>
                  <StatusIndicator status={cluster.status} />
                </Td>
                <Td style={{ color: '#6c737a' }}>{cluster.proxmoxVersion ?? '—'}</Td>
                <Td>{cluster.nodeCount}</Td>
                <Td style={{ color: '#6c737a' }}>
                  {new Date(cluster.createdAt).toLocaleDateString()}
                </Td>
                <Td>
                  <Button
                    variant="link"
                    isDanger
                    isInline
                    onClick={() => setDeleteTarget(cluster)}
                  >
                    Remove
                  </Button>
                </Td>
              </Tr>
            ))}
          </Tbody>
        </Table>
      )}

      <AddClusterDialog open={addOpen} onOpenChange={setAddOpen} />

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title={`Remove "${deleteTarget?.name}"?`}
        description="This will disconnect the cluster from Cloud Manager. Your Proxmox data is not affected."
        confirmLabel="Remove"
        variant="destructive"
        onConfirm={async () => {
          if (deleteTarget) {
            await deleteCluster.mutateAsync(deleteTarget.id);
            setDeleteTarget(null);
          }
        }}
      />
    </div>
  );
}
