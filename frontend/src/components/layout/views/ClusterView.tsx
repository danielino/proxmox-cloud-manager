import { useState } from 'react';
import {
  Tabs,
  Tab,
  TabTitleText,
  Title,
  Label,
  Spinner,
  DescriptionList,
  DescriptionListGroup,
  DescriptionListTerm,
  DescriptionListDescription,
  Card,
  CardBody,
  Grid,
  GridItem,
  Button,
  TextInput,
} from '@patternfly/react-core';
import { Table, Thead, Tbody, Tr, Th, Td } from '@patternfly/react-table';
import { useCluster, useNodes, useResources } from '@/features/clusters/api';
import { useRealtimeSubscription } from '@/hooks/useRealtimeSubscription';
import { clusterKeys } from '@/lib/query-keys';
import type { VmResource } from '@/features/clusters/api';

interface Props {
  clusterId: string;
  onVmSelect: (vmid: number, node: string) => void;
}

function getStatusColor(status: string): 'green' | 'red' | 'grey' {
  if (status === 'connected' || status === 'online' || status === 'running') return 'green';
  if (status === 'stopped' || status === 'offline') return 'grey';
  return 'red';
}

function formatUptime(seconds: number): string {
  if (seconds <= 0) return '—';
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const parts: string[] = [];
  if (d > 0) parts.push(`${d}d`);
  if (h > 0) parts.push(`${h}h`);
  if (m > 0 || parts.length === 0) parts.push(`${m}m`);
  return parts.join(' ');
}

function pct(used: number, total: number): string {
  return total > 0 ? `${Math.round((used / total) * 100)}%` : '—';
}

function PctBar({ used, total }: { used: number; total: number }) {
  const p = total > 0 ? Math.round((used / total) * 100) : 0;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <div
        style={{
          width: 64,
          height: 6,
          background: '#d2d2d2',
          borderRadius: 3,
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            height: '100%',
            width: `${p}%`,
            background: p > 90 ? '#c9190b' : p > 70 ? '#f0ab00' : '#06c',
            borderRadius: 3,
          }}
        />
      </div>
      <span style={{ fontSize: '0.8rem', color: '#6c737a', minWidth: 32 }}>{p}%</span>
    </div>
  );
}

function SummaryTab({ clusterId }: { clusterId: string }) {
  const { data: cluster } = useCluster(clusterId);
  const { data: nodes } = useNodes(clusterId);

  if (!cluster) return <Spinner size="md" />;

  const totals = (nodes ?? []).reduce(
    (acc, n) => ({
      cpuUsed: acc.cpuUsed + n.cpu.usage * n.cpu.total,
      cpuTotal: acc.cpuTotal + n.cpu.total,
      memUsed: acc.memUsed + n.memory.usedMB,
      memTotal: acc.memTotal + n.memory.totalMB,
      diskUsed: acc.diskUsed + n.storage.usedGB,
      diskTotal: acc.diskTotal + n.storage.totalGB,
    }),
    { cpuUsed: 0, cpuTotal: 0, memUsed: 0, memTotal: 0, diskUsed: 0, diskTotal: 0 },
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      <DescriptionList isHorizontal>
        <DescriptionListGroup>
          <DescriptionListTerm>Name</DescriptionListTerm>
          <DescriptionListDescription>{cluster.name}</DescriptionListDescription>
        </DescriptionListGroup>
        <DescriptionListGroup>
          <DescriptionListTerm>Status</DescriptionListTerm>
          <DescriptionListDescription>
            <Label color={getStatusColor(cluster.status)} isCompact>
              {cluster.status}
            </Label>
          </DescriptionListDescription>
        </DescriptionListGroup>
        <DescriptionListGroup>
          <DescriptionListTerm>Proxmox Version</DescriptionListTerm>
          <DescriptionListDescription>{cluster.proxmoxVersion ?? '—'}</DescriptionListDescription>
        </DescriptionListGroup>
        <DescriptionListGroup>
          <DescriptionListTerm>Nodes</DescriptionListTerm>
          <DescriptionListDescription>{cluster.nodeCount}</DescriptionListDescription>
        </DescriptionListGroup>
      </DescriptionList>

      <Grid hasGutter>
        <GridItem span={4}>
          <Card>
            <CardBody>
              <div style={{ fontSize: '0.85rem', color: '#6c737a' }}>CPU Usage</div>
              <div style={{ fontSize: '1.5rem', fontWeight: 600 }}>
                {pct(totals.cpuUsed, totals.cpuTotal)}
              </div>
              <div style={{ fontSize: '0.8rem', color: '#6c737a' }}>{totals.cpuTotal} total cores</div>
            </CardBody>
          </Card>
        </GridItem>
        <GridItem span={4}>
          <Card>
            <CardBody>
              <div style={{ fontSize: '0.85rem', color: '#6c737a' }}>Memory Usage</div>
              <div style={{ fontSize: '1.5rem', fontWeight: 600 }}>
                {pct(totals.memUsed, totals.memTotal)}
              </div>
              <div style={{ fontSize: '0.8rem', color: '#6c737a' }}>
                {Math.round(totals.memTotal / 1024)} GB total
              </div>
            </CardBody>
          </Card>
        </GridItem>
        <GridItem span={4}>
          <Card>
            <CardBody>
              <div style={{ fontSize: '0.85rem', color: '#6c737a' }}>Storage Usage</div>
              <div style={{ fontSize: '1.5rem', fontWeight: 600 }}>
                {pct(totals.diskUsed, totals.diskTotal)}
              </div>
              <div style={{ fontSize: '0.8rem', color: '#6c737a' }}>
                {Math.round(totals.diskTotal)} GB total
              </div>
            </CardBody>
          </Card>
        </GridItem>
      </Grid>
    </div>
  );
}

function NodesTab({ clusterId }: { clusterId: string }) {
  const { data: nodes, isLoading } = useNodes(clusterId);

  useRealtimeSubscription(`clusters.${clusterId}.resources`, {
    invalidateKeys: [clusterKeys.nodes(clusterId)],
  });

  if (isLoading) return <Spinner size="md" />;

  return (
    <Table aria-label="Nodes table">
      <Thead>
        <Tr>
          <Th>Node</Th>
          <Th>Status</Th>
          <Th>CPU</Th>
          <Th>Memory</Th>
          <Th>Storage</Th>
          <Th>Uptime</Th>
        </Tr>
      </Thead>
      <Tbody>
        {(nodes ?? []).map((node) => (
          <Tr key={node.name}>
            <Td>{node.name}</Td>
            <Td>
              <Label color={getStatusColor(node.status)} isCompact>
                {node.status}
              </Label>
            </Td>
            <Td>
              <PctBar used={node.cpu.usage * node.cpu.total} total={node.cpu.total} />
            </Td>
            <Td>
              <PctBar used={node.memory.usedMB} total={node.memory.totalMB} />
            </Td>
            <Td>
              <PctBar used={node.storage.usedGB} total={node.storage.totalGB} />
            </Td>
            <Td>{formatUptime(node.uptime)}</Td>
          </Tr>
        ))}
      </Tbody>
    </Table>
  );
}

function VmsTab({
  clusterId,
  onVmSelect,
}: {
  clusterId: string;
  onVmSelect: (vmid: number, node: string) => void;
}) {
  const { data: resources, isLoading } = useResources(clusterId);
  const [filter, setFilter] = useState('');

  useRealtimeSubscription(`clusters.${clusterId}.resources`, {
    invalidateKeys: [clusterKeys.resources(clusterId)],
  });

  if (isLoading) return <Spinner size="md" />;

  const filtered = (resources ?? []).filter(
    (r) =>
      !filter ||
      r.name.toLowerCase().includes(filter.toLowerCase()) ||
      String(r.vmid).includes(filter),
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
      <TextInput
        value={filter}
        onChange={(_evt, val) => setFilter(val)}
        placeholder="Filter VMs…"
        aria-label="Filter VMs"
        style={{ maxWidth: 320 }}
      />
      <Table aria-label="VMs table">
        <Thead>
          <Tr>
            <Th>Name</Th>
            <Th>Type</Th>
            <Th>Node</Th>
            <Th>Status</Th>
            <Th>CPU</Th>
            <Th>Memory</Th>
          </Tr>
        </Thead>
        <Tbody>
          {filtered.map((vm: VmResource) => (
            <Tr
              key={vm.id}
              style={{ cursor: 'pointer' }}
              onRowClick={() => onVmSelect(vm.vmid, vm.node)}
            >
              <Td>
                <Button
                  variant="link"
                  isInline
                  onClick={() => onVmSelect(vm.vmid, vm.node)}
                >
                  {vm.name}
                </Button>
              </Td>
              <Td style={{ color: '#6c737a', textTransform: 'capitalize' }}>{vm.type}</Td>
              <Td style={{ color: '#6c737a' }}>{vm.node}</Td>
              <Td>
                <Label color={getStatusColor(vm.status)} isCompact>
                  {vm.status}
                </Label>
              </Td>
              <Td>
                <PctBar used={vm.cpu.usage * 100} total={100} />
              </Td>
              <Td>
                <PctBar used={vm.memory.usedMB} total={vm.memory.totalMB} />
              </Td>
            </Tr>
          ))}
        </Tbody>
      </Table>
    </div>
  );
}

function ConfigureTab({ clusterId }: { clusterId: string }) {
  const { data: cluster } = useCluster(clusterId);

  if (!cluster) return <Spinner size="md" />;

  const endpoints = cluster.endpoints ?? [];

  return (
    <DescriptionList isHorizontal>
      <DescriptionListGroup>
        <DescriptionListTerm>Cluster ID</DescriptionListTerm>
        <DescriptionListDescription>
          <code>{cluster.id}</code>
        </DescriptionListDescription>
      </DescriptionListGroup>
      <DescriptionListGroup>
        <DescriptionListTerm>API Endpoints</DescriptionListTerm>
        <DescriptionListDescription>
          {endpoints.map((ep: { host: string; port: number }, i: number) => (
            <div key={i}>
              {ep.host}:{ep.port}
            </div>
          ))}
        </DescriptionListDescription>
      </DescriptionListGroup>
      <DescriptionListGroup>
        <DescriptionListTerm>TLS Verification</DescriptionListTerm>
        <DescriptionListDescription>
          {cluster.tlsVerify ? 'Enabled' : 'Disabled'}
        </DescriptionListDescription>
      </DescriptionListGroup>
      <DescriptionListGroup>
        <DescriptionListTerm>Created</DescriptionListTerm>
        <DescriptionListDescription>
          {new Date(cluster.createdAt).toLocaleString()}
        </DescriptionListDescription>
      </DescriptionListGroup>
    </DescriptionList>
  );
}

export function ClusterView({ clusterId, onVmSelect }: Props) {
  const { data: cluster, isLoading } = useCluster(clusterId);
  const [activeTab, setActiveTab] = useState<number | string>(0);

  if (isLoading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', padding: '4rem' }}>
        <Spinner size="xl" />
      </div>
    );
  }

  if (!cluster) {
    return <div>Cluster not found.</div>;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
        <Title headingLevel="h1" size="xl">
          {cluster.name}
        </Title>
        <Label color={getStatusColor(cluster.status)} isCompact>
          {cluster.status}
        </Label>
        <span style={{ fontSize: '0.85rem', color: '#6c737a' }}>
          PVE {cluster.proxmoxVersion ?? '?'} &middot; {cluster.nodeCount} node
          {cluster.nodeCount !== 1 ? 's' : ''}
        </span>
      </div>

      <Tabs
        activeKey={activeTab}
        onSelect={(_evt, key) => setActiveTab(key)}
        aria-label="Cluster tabs"
      >
        <Tab eventKey={0} title={<TabTitleText>Summary</TabTitleText>}>
          <div style={{ paddingTop: '1rem' }}>
            <SummaryTab clusterId={clusterId} />
          </div>
        </Tab>
        <Tab eventKey={1} title={<TabTitleText>Nodes</TabTitleText>}>
          <div style={{ paddingTop: '1rem' }}>
            <NodesTab clusterId={clusterId} />
          </div>
        </Tab>
        <Tab eventKey={2} title={<TabTitleText>VMs</TabTitleText>}>
          <div style={{ paddingTop: '1rem' }}>
            <VmsTab clusterId={clusterId} onVmSelect={onVmSelect} />
          </div>
        </Tab>
        <Tab eventKey={3} title={<TabTitleText>Storage</TabTitleText>}>
          <div style={{ paddingTop: '1rem', color: '#6c737a' }}>
            Storage view coming soon.
          </div>
        </Tab>
        <Tab eventKey={4} title={<TabTitleText>Configure</TabTitleText>}>
          <div style={{ paddingTop: '1rem' }}>
            <ConfigureTab clusterId={clusterId} />
          </div>
        </Tab>
      </Tabs>
    </div>
  );
}
