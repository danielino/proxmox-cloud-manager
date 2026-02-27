import {
  EmptyState as PfEmptyState,
  EmptyStateBody,
  Title,
} from '@patternfly/react-core';

interface EmptyStateProps {
  title: string;
  description?: string;
  action?: React.ReactNode;
}

export function EmptyState({ title, description, action }: EmptyStateProps) {
  return (
    <PfEmptyState>
      <Title headingLevel="h2" size="lg">
        {title}
      </Title>
      {description && <EmptyStateBody>{description}</EmptyStateBody>}
      {action && <div style={{ marginTop: '1rem' }}>{action}</div>}
    </PfEmptyState>
  );
}
