import { Spinner, Label } from '@patternfly/react-core';
import { Table, Thead, Tbody, Tr, Th, Td } from '@patternfly/react-table';
import { useClusterNetworks, useClusters } from '@/features/clusters/api';
import type { NodeNetworkIface } from '@/features/clusters/api';

function typeColor(type: string): 'blue' | 'cyan' | 'purple' | 'grey' {
  if (type === 'bridge') return 'blue';
  if (type === 'bond') return 'cyan';
  if (type === 'vlan') return 'purple';
  return 'grey';
}

function ClusterNetworkPanel({ clusterId }: { clusterId: string }) {
  const { data: perNode, isLoading } = useClusterNetworks(clusterId);

  if (isLoading) return <Spinner size="md" />;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      {(perNode ?? []).map(({ node, interfaces }) => (
        <div key={node}>
          <div
            style={{
              fontSize: '0.72rem',
              fontWeight: 700,
              letterSpacing: '0.06em',
              textTransform: 'uppercase',
              color: '#6a6e73',
              marginBottom: 8,
            }}
          >
            {node}
          </div>
          <Table aria-label={`${node} network interfaces`} variant="compact">
            <Thead>
              <Tr>
                <Th>Interface</Th>
                <Th>Type</Th>
                <Th>Address</Th>
                <Th>Gateway</Th>
                <Th>Bridge Ports / Bond Slaves</Th>
                <Th>Status</Th>
              </Tr>
            </Thead>
            <Tbody>
              {(interfaces as NodeNetworkIface[])
                .filter((i) => ['bridge', 'bond', 'eth', 'vlan', 'alias', 'OVSBridge', 'OVSBond', 'OVSIntPort'].includes(i.type))
                .map((iface) => (
                  <Tr key={iface.name}>
                    <Td>
                      <code style={{ fontSize: '0.82rem' }}>{iface.name}</code>
                    </Td>
                    <Td>
                      <Label isCompact color={typeColor(iface.type)}>{iface.type}</Label>
                    </Td>
                    <Td style={{ fontFamily: 'monospace', fontSize: '0.82rem' }}>
                      {iface.address ?? '—'}
                    </Td>
                    <Td style={{ fontFamily: 'monospace', fontSize: '0.82rem' }}>
                      {iface.gateway ?? '—'}
                    </Td>
                    <Td style={{ fontFamily: 'monospace', fontSize: '0.82rem' }}>
                      {iface.bridgePorts ?? iface.bondSlaves ?? '—'}
                    </Td>
                    <Td>
                      <Label isCompact color={iface.active ? 'green' : 'grey'}>
                        {iface.active ? 'Active' : 'Down'}
                      </Label>
                    </Td>
                  </Tr>
                ))}
            </Tbody>
          </Table>
        </div>
      ))}
    </div>
  );
}

export type NetworkViewSelection =
  | { kind: 'network-root' }
  | { kind: 'network-cluster'; clusterId: string };

export function NetworkView({ selection }: { selection: NetworkViewSelection }) {
  const { data: clusters } = useClusters();

  if (selection.kind === 'network-root') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <div style={{ fontSize: '1.1rem', fontWeight: 700 }}>Network</div>
        <div style={{ fontSize: '0.85rem', color: '#6c737a' }}>
          Select a cluster in the sidebar to view its network configuration.
        </div>
      </div>
    );
  }

  const cluster = clusters?.find((c) => c.id === selection.clusterId);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <span style={{ fontSize: '1.1rem', fontWeight: 700 }}>
          Network — {cluster?.name ?? selection.clusterId}
        </span>
        {cluster && (
          <Label isCompact color={cluster.status === 'connected' ? 'green' : 'grey'}>
            {cluster.status}
          </Label>
        )}
      </div>
      <ClusterNetworkPanel clusterId={selection.clusterId} />
    </div>
  );
}
