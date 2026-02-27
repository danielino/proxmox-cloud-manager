import { Label } from '@patternfly/react-core';

type Status = string;

function getStatusColor(status: Status): 'green' | 'grey' | 'red' | 'orange' | 'blue' {
  switch (status) {
    case 'running':
    case 'online':
    case 'connected':
    case 'active':
      return 'green';
    case 'stopped':
    case 'offline':
    case 'disconnected':
    case 'destroyed':
      return 'grey';
    case 'provisioning':
    case 'scaling':
    case 'recovering':
    case 'migrating':
    case 'maintenance':
      return 'blue';
    case 'degraded':
      return 'orange';
    case 'error':
      return 'red';
    default:
      return 'grey';
  }
}

interface StatusIndicatorProps {
  status: string;
  size?: 'sm' | 'md';
}

export function StatusIndicator({ status }: StatusIndicatorProps) {
  const color = getStatusColor(status);
  return (
    <Label color={color} isCompact style={{ textTransform: 'capitalize' }}>
      {status}
    </Label>
  );
}
