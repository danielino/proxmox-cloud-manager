import {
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
} from '@patternfly/react-core';
import { useNodes } from '@/features/clusters/api';

interface Props {
  clusterId: string;
  nodeName: string;
}

function pct(used: number, total: number): string {
  return total > 0 ? `${Math.round((used / total) * 100)}%` : '—';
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

function getStatusColor(status: string): 'green' | 'red' | 'grey' {
  if (status === 'online') return 'green';
  if (status === 'offline') return 'grey';
  return 'red';
}

export function NodeView({ clusterId, nodeName }: Props) {
  const { data: nodes, isLoading } = useNodes(clusterId);
  const node = nodes?.find((n) => n.name === nodeName);

  if (isLoading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', padding: '4rem' }}>
        <Spinner size="xl" />
      </div>
    );
  }

  if (!node) {
    return <div>Node "{nodeName}" not found.</div>;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
        <Title headingLevel="h1" size="xl">
          {node.name}
        </Title>
        <Label color={getStatusColor(node.status)} isCompact>
          {node.status}
        </Label>
      </div>

      <DescriptionList isHorizontal>
        <DescriptionListGroup>
          <DescriptionListTerm>Uptime</DescriptionListTerm>
          <DescriptionListDescription>{formatUptime(node.uptime)}</DescriptionListDescription>
        </DescriptionListGroup>
        <DescriptionListGroup>
          <DescriptionListTerm>CPU Cores</DescriptionListTerm>
          <DescriptionListDescription>{node.cpu.total}</DescriptionListDescription>
        </DescriptionListGroup>
        <DescriptionListGroup>
          <DescriptionListTerm>Memory</DescriptionListTerm>
          <DescriptionListDescription>
            {Math.round(node.memory.totalMB / 1024)} GB
          </DescriptionListDescription>
        </DescriptionListGroup>
        <DescriptionListGroup>
          <DescriptionListTerm>Storage</DescriptionListTerm>
          <DescriptionListDescription>{node.storage.totalGB} GB</DescriptionListDescription>
        </DescriptionListGroup>
      </DescriptionList>

      <Grid hasGutter>
        <GridItem span={4}>
          <Card>
            <CardBody>
              <div style={{ fontSize: '0.85rem', color: '#6c737a' }}>CPU Usage</div>
              <div style={{ fontSize: '1.5rem', fontWeight: 600 }}>
                {pct(node.cpu.usage * node.cpu.total, node.cpu.total)}
              </div>
              <div style={{ fontSize: '0.8rem', color: '#6c737a' }}>{node.cpu.total} cores</div>
            </CardBody>
          </Card>
        </GridItem>
        <GridItem span={4}>
          <Card>
            <CardBody>
              <div style={{ fontSize: '0.85rem', color: '#6c737a' }}>Memory Usage</div>
              <div style={{ fontSize: '1.5rem', fontWeight: 600 }}>
                {pct(node.memory.usedMB, node.memory.totalMB)}
              </div>
              <div style={{ fontSize: '0.8rem', color: '#6c737a' }}>
                {Math.round(node.memory.usedMB / 1024)} / {Math.round(node.memory.totalMB / 1024)} GB
              </div>
            </CardBody>
          </Card>
        </GridItem>
        <GridItem span={4}>
          <Card>
            <CardBody>
              <div style={{ fontSize: '0.85rem', color: '#6c737a' }}>Disk Usage</div>
              <div style={{ fontSize: '1.5rem', fontWeight: 600 }}>
                {pct(node.storage.usedGB, node.storage.totalGB)}
              </div>
              <div style={{ fontSize: '0.8rem', color: '#6c737a' }}>
                {Math.round(node.storage.usedGB)} / {Math.round(node.storage.totalGB)} GB
              </div>
            </CardBody>
          </Card>
        </GridItem>
      </Grid>
    </div>
  );
}
