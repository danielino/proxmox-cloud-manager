import { useState } from 'react';
import { Spinner, Button, TextInput, Label } from '@patternfly/react-core';
import { Table, Thead, Tbody, Tr, Th, Td } from '@patternfly/react-table';
import { ErrorState } from '@/components/shared/ErrorState';
import { useResources } from './api';
import { useRealtimeSubscription } from '@/hooks/useRealtimeSubscription';
import { clusterKeys } from '@/lib/query-keys';
import type { VmResource } from './api';

interface Props {
  clusterId: string;
  onVmSelect?: (vm: VmResource) => void;
}

function getStatusColor(status: string): 'green' | 'grey' | 'red' {
  if (status === 'running') return 'green';
  if (status === 'stopped') return 'grey';
  return 'red';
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
            background: '#06c',
            borderRadius: 3,
          }}
        />
      </div>
      <span style={{ fontSize: '0.75rem', color: '#6c737a', minWidth: 32 }}>{p}%</span>
    </div>
  );
}

export function ResourceList({ clusterId, onVmSelect }: Props) {
  const { data: resources, isLoading, error, refetch } = useResources(clusterId);
  const [filter, setFilter] = useState('');

  useRealtimeSubscription(`clusters.${clusterId}.resources`, {
    invalidateKeys: [clusterKeys.resources(clusterId)],
  });

  if (isLoading) return <Spinner size="md" />;
  if (error) return <ErrorState message={String(error)} onRetry={refetch} />;
  if (!resources?.length) {
    return <p style={{ color: '#6c737a', fontSize: '0.875rem' }}>No VMs or containers found.</p>;
  }

  const filtered = resources.filter(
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
            <Tr key={vm.id} style={{ cursor: onVmSelect ? 'pointer' : 'default' }}>
              <Td>
                {onVmSelect ? (
                  <Button variant="link" isInline onClick={() => onVmSelect(vm)}>
                    {vm.name}
                  </Button>
                ) : (
                  <span style={{ fontWeight: 500 }}>{vm.name}</span>
                )}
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
