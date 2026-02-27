import { useState } from 'react';
import { useParams } from '@tanstack/react-router';
import { Tabs, Tab, TabTitleText, Title, Spinner } from '@patternfly/react-core';
import { useCluster } from './api';
import { StatusIndicator } from '@/components/shared/StatusIndicator';
import { ErrorState } from '@/components/shared/ErrorState';
import { OverviewTab } from './tabs/OverviewTab';
import { NodesTab } from './tabs/NodesTab';
import { ResourceList } from './ResourceList';

export function ClusterDetailPage() {
  const { clusterId } = useParams({ strict: false }) as { clusterId: string };
  const [activeTab, setActiveTab] = useState<number | string>(0);

  const { data: cluster, isLoading, error } = useCluster(clusterId);

  if (isLoading) return <Spinner size="xl" />;
  if (error || !cluster) return <ErrorState message={error ? String(error) : 'Cluster not found'} />;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
        <div>
          <Title headingLevel="h1" size="xl">{cluster.name}</Title>
          <p style={{ fontSize: '0.875rem', color: '#6c737a', margin: '0.25rem 0 0' }}>
            Proxmox {cluster.proxmoxVersion ?? 'version unknown'} &middot; {cluster.nodeCount} node{cluster.nodeCount !== 1 ? 's' : ''}
          </p>
        </div>
        <StatusIndicator status={cluster.status} />
      </div>

      <Tabs activeKey={activeTab} onSelect={(_evt, key) => setActiveTab(key)} aria-label="Cluster tabs">
        <Tab eventKey={0} title={<TabTitleText>Overview</TabTitleText>}>
          <div style={{ paddingTop: '1rem' }}>
            <OverviewTab clusterId={clusterId} />
          </div>
        </Tab>
        <Tab eventKey={1} title={<TabTitleText>Nodes</TabTitleText>}>
          <div style={{ paddingTop: '1rem' }}>
            <NodesTab clusterId={clusterId} />
          </div>
        </Tab>
        <Tab eventKey={2} title={<TabTitleText>VMs</TabTitleText>}>
          <div style={{ paddingTop: '1rem' }}>
            <ResourceList clusterId={clusterId} />
          </div>
        </Tab>
        <Tab eventKey={3} title={<TabTitleText>Storage</TabTitleText>}>
          <div style={{ paddingTop: '1rem', color: '#6c737a', fontSize: '0.875rem' }}>
            Storage view coming soon.
          </div>
        </Tab>
      </Tabs>
    </div>
  );
}
