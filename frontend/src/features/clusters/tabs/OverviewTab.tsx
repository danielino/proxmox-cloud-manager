import { Spinner } from '@patternfly/react-core';
import { ResourceCard } from '@/components/shared/ResourceCard';
import { useNodes } from '../api';

interface Props {
  clusterId: string;
}

export function OverviewTab({ clusterId }: Props) {
  const { data: nodes, isLoading } = useNodes(clusterId);

  if (isLoading) return <Spinner size="md" />;

  if (!nodes?.length) {
    return <p style={{ color: '#6c737a', fontSize: '0.875rem' }}>No nodes available.</p>;
  }

  const totals = nodes.reduce(
    (acc, n) => ({
      cpuUsed: acc.cpuUsed + n.cpu.usage * n.cpu.total,
      cpuTotal: acc.cpuTotal + n.cpu.total,
      memUsed: acc.memUsed + n.memory.usedMB,
      memTotal: acc.memTotal + n.memory.totalMB,
      diskUsed: acc.diskUsed + n.storage.usedGB * 1024,
      diskTotal: acc.diskTotal + n.storage.totalGB * 1024,
    }),
    { cpuUsed: 0, cpuTotal: 0, memUsed: 0, memTotal: 0, diskUsed: 0, diskTotal: 0 },
  );

  const online = nodes.filter((n) => n.status === 'online').length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
        <Stat label="Nodes Online" value={`${online} / ${nodes.length}`} />
        <Stat label="Total CPUs" value={totals.cpuTotal.toString()} />
      </div>
      <div>
        <h3 style={{ fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.75rem' }}>Aggregate Resources</h3>
        <ResourceCard
          cpuUsed={Math.round(totals.cpuUsed)}
          cpuTotal={totals.cpuTotal}
          memoryUsedMB={totals.memUsed}
          memoryTotalMB={totals.memTotal}
          diskUsedMB={totals.diskUsed}
          diskTotalMB={totals.diskTotal}
        />
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ padding: '1rem', border: '1px solid #d2d2d2', borderRadius: 4, background: '#fff' }}>
      <p style={{ fontSize: '0.875rem', color: '#6c737a', margin: 0 }}>{label}</p>
      <p style={{ fontSize: '1.5rem', fontWeight: 600, margin: '0.25rem 0 0' }}>{value}</p>
    </div>
  );
}
