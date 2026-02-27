import { useState } from 'react';
import {
  Card,
  CardTitle,
  CardBody,
  CardFooter,
  Gallery,
  GalleryItem,
  Button,
  Label,
  Title,
  Spinner,
  EmptyState,
  EmptyStateBody,
} from '@patternfly/react-core';
import { useClusters, useDeleteCluster } from '@/features/clusters/api';
import { AddClusterDialog } from '@/features/clusters/AddClusterDialog';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import type { Cluster } from '@cloud-manager/shared';

interface Props {
  onClusterSelect: (clusterId: string) => void;
}

function getStatusColor(status: string): 'green' | 'red' | 'grey' {
  if (status === 'connected' || status === 'online') return 'green';
  if (status === 'disconnected' || status === 'error') return 'red';
  return 'grey';
}

export function RootView({ onClusterSelect }: Props) {
  const { data: clusters, isLoading } = useClusters();
  const deleteCluster = useDeleteCluster();
  const [addOpen, setAddOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Cluster | null>(null);

  if (isLoading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', padding: '4rem' }}>
        <Spinner size="xl" />
      </div>
    );
  }

  if (!clusters?.length) {
    return (
      <EmptyState>
        <Title headingLevel="h2" size="lg">
          No clusters connected
        </Title>
        <EmptyStateBody>
          Add a Proxmox cluster to start managing your infrastructure.
        </EmptyStateBody>
        <Button variant="primary" onClick={() => setAddOpen(true)}>
          Add Cluster
        </Button>
        <AddClusterDialog open={addOpen} onOpenChange={setAddOpen} />
      </EmptyState>
    );
  }

  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1rem' }}>
        <Title headingLevel="h1" size="xl">
          Clusters
        </Title>
        <Button variant="primary" onClick={() => setAddOpen(true)}>
          + Add Cluster
        </Button>
      </div>

      <Gallery hasGutter minWidths={{ default: '280px' }}>
        {clusters.map((cluster) => (
          <GalleryItem key={cluster.id}>
            <Card
              isClickable
              isSelectable
              style={{ cursor: 'pointer' }}
              onClick={() => onClusterSelect(cluster.id)}
            >
              <CardTitle>
                <span style={{ fontWeight: 600 }}>{cluster.name}</span>
              </CardTitle>
              <CardBody>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem' }}>
                  <Label color={getStatusColor(cluster.status)} isCompact>
                    {cluster.status}
                  </Label>
                  <span style={{ fontSize: '0.85rem', color: '#6c737a' }}>
                    {cluster.nodeCount} node{cluster.nodeCount !== 1 ? 's' : ''}
                  </span>
                </div>
                {cluster.proxmoxVersion && (
                  <div style={{ fontSize: '0.8rem', color: '#6c737a' }}>
                    PVE {cluster.proxmoxVersion}
                  </div>
                )}
              </CardBody>
              <CardFooter>
                <Button
                  variant="link"
                  isDanger
                  style={{ padding: 0, fontSize: '0.8rem' }}
                  onClick={(e) => {
                    e.stopPropagation();
                    setDeleteTarget(cluster);
                  }}
                >
                  Remove
                </Button>
              </CardFooter>
            </Card>
          </GalleryItem>
        ))}
        <GalleryItem>
          <Card
            isClickable
            style={{ cursor: 'pointer', border: '2px dashed #d2d2d2', minHeight: 120 }}
            onClick={() => setAddOpen(true)}
          >
            <CardBody
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                height: '100%',
                color: '#6c737a',
              }}
            >
              + Add Cluster
            </CardBody>
          </Card>
        </GalleryItem>
      </Gallery>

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
    </>
  );
}
