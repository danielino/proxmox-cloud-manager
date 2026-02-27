import { Spinner } from '@patternfly/react-core';

interface LoadingStateProps {
  message?: string;
}

export function LoadingState({ message = 'Loading…' }: LoadingStateProps) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '4rem', gap: '1rem' }}>
      <Spinner size="xl" />
      <p style={{ fontSize: '0.875rem', color: '#6c737a' }}>{message}</p>
    </div>
  );
}
