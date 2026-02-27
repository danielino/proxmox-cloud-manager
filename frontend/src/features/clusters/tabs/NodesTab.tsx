import { Spinner } from '@patternfly/react-core';
import { Table, Thead, Tbody, Tr, Th, Td } from '@patternfly/react-table';
import { StatusIndicator } from '@/components/shared/StatusIndicator';
import { ErrorState } from '@/components/shared/ErrorState';
import { useRealtimeSubscription } from '@/hooks/useRealtimeSubscription';
import { clusterKeys } from '@/lib/query-keys';
import { useNodes } from '../api';

interface Props {
  clusterId: string;
}

function formatUptime(seconds: number): string {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  if (d > 0) return `${d}d ${h}h`;
  return `${h}h`;
}

function pct(used: number, total: number): string {
  return total > 0 ? `${Math.round((used / total) * 100)}%` : '—';
}

export function NodesTab({ clusterId }: Props) {
  const { data: nodes, isLoading, error, refetch } = useNodes(clusterId);

  // Live updates via WebSocket
  useRealtimeSubscription(`clusters.${clusterId}.resources`, {
    invalidateKeys: [clusterKeys.nodes(clusterId)],
  });

  if (isLoading) return <Spinner size="md" />;
  if (error) return <ErrorState message={String(error)} onRetry={refetch} />;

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
        {nodes?.map((node) => (
          <Tr key={node.name}>
            <Td>{node.name}</Td>
            <Td>
              <StatusIndicator status={node.status as 'online' | 'offline'} />
            </Td>
            <Td style={{ color: '#6c737a' }}>
              {pct(node.cpu.usage * node.cpu.total, node.cpu.total)} ({node.cpu.total} cores)
            </Td>
            <Td style={{ color: '#6c737a' }}>
              {pct(node.memory.usedMB, node.memory.totalMB)} ({Math.round(node.memory.totalMB / 1024)} GB)
            </Td>
            <Td style={{ color: '#6c737a' }}>
              {pct(node.storage.usedGB, node.storage.totalGB)} ({node.storage.totalGB} GB)
            </Td>
            <Td style={{ color: '#6c737a' }}>{formatUptime(node.uptime)}</Td>
          </Tr>
        ))}
      </Tbody>
    </Table>
  );
}
