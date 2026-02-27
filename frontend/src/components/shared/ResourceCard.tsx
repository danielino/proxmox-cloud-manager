interface ResourceGaugeProps {
  label: string;
  used: number;
  total: number;
  unit: string;
}

function ResourceGauge({ label, used, total, unit }: ResourceGaugeProps) {
  const pct = total > 0 ? Math.round((used / total) * 100) : 0;
  const color = pct > 90 ? '#c9190b' : pct > 70 ? '#f0ab00' : '#06c';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: '#6c737a' }}>
        <span>{label}</span>
        <span>
          {used.toLocaleString()} / {total.toLocaleString()} {unit} ({pct}%)
        </span>
      </div>
      <div style={{ height: 6, background: '#d2d2d2', borderRadius: 3, overflow: 'hidden' }}>
        <div style={{ height: '100%', width: `${pct}%`, background: color, borderRadius: 3, transition: 'width 0.3s' }} />
      </div>
    </div>
  );
}

interface ResourceCardProps {
  cpuUsed: number;
  cpuTotal: number;
  memoryUsedMB: number;
  memoryTotalMB: number;
  diskUsedMB?: number;
  diskTotalMB?: number;
}

export function ResourceCard({
  cpuUsed,
  cpuTotal,
  memoryUsedMB,
  memoryTotalMB,
  diskUsedMB,
  diskTotalMB,
}: ResourceCardProps) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: 16, border: '1px solid #d2d2d2', borderRadius: 4, background: '#fff' }}>
      <ResourceGauge label="CPU" used={cpuUsed} total={cpuTotal} unit="cores" />
      <ResourceGauge
        label="Memory"
        used={Math.round(memoryUsedMB / 1024)}
        total={Math.round(memoryTotalMB / 1024)}
        unit="GB"
      />
      {diskUsedMB !== undefined && diskTotalMB !== undefined && (
        <ResourceGauge
          label="Disk"
          used={Math.round(diskUsedMB / 1024)}
          total={Math.round(diskTotalMB / 1024)}
          unit="GB"
        />
      )}
    </div>
  );
}
