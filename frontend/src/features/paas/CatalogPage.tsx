import { useState } from 'react';
import {
  Card,
  CardBody,
  CardTitle,
  CardFooter,
  Button,
  Spinner,
  Tabs,
  Tab,
  TabTitleText,
  Badge,
  Title,
} from '@patternfly/react-core';
import { useCatalog } from './api';
import { EmptyState } from '@/components/shared/EmptyState';
import { ErrorState } from '@/components/shared/ErrorState';
import type { PluginCategory } from '@cloud-manager/shared';

interface Props {
  onSelectPlugin: (pluginType: string) => void;
  onBack: () => void;
}

type CategoryFilter = 'all' | PluginCategory;

const CATEGORY_TABS: { key: CategoryFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'database', label: 'Database' },
  { key: 'runtime', label: 'Runtime' },
  { key: 'orchestration', label: 'Orchestration' },
  { key: 'messaging', label: 'Messaging' },
];

function categoryIcon(category: PluginCategory): string {
  switch (category) {
    case 'database':
      return '\uD83D\uDDC4\uFE0F';
    case 'runtime':
      return '\u2699\uFE0F';
    case 'orchestration':
      return '\uD83C\uDF9B\uFE0F';
    case 'messaging':
      return '\uD83D\uDCE8';
    default:
      return '\uD83D\uDCE6';
  }
}

export function CatalogPage({ onSelectPlugin, onBack }: Props) {
  const { data: plugins, isLoading, error, refetch } = useCatalog();
  const [activeCategory, setActiveCategory] = useState<CategoryFilter>('all');

  if (isLoading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', padding: '4rem' }}>
        <Spinner size="xl" />
      </div>
    );
  }

  if (error) {
    return <ErrorState message={String(error)} onRetry={() => void refetch()} />;
  }

  const filtered =
    activeCategory === 'all'
      ? (plugins ?? [])
      : (plugins ?? []).filter((p) => p.category === activeCategory);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
        <Button variant="link" isInline onClick={onBack}>
          &larr; Back
        </Button>
        <Title headingLevel="h2" size="xl">
          Service Catalog
        </Title>
      </div>

      <Tabs
        activeKey={activeCategory}
        onSelect={(_e, k) => setActiveCategory(k as CategoryFilter)}
        aria-label="Plugin category filter"
      >
        {CATEGORY_TABS.map(({ key, label }) => (
          <Tab key={key} eventKey={key} title={<TabTitleText>{label}</TabTitleText>}>
            <div style={{ paddingTop: '1.25rem' }}>
              {filtered.length === 0 ? (
                <EmptyState
                  title="No plugins available"
                  description="No plugins found for this category."
                />
              ) : (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))',
                    gap: '1rem',
                  }}
                >
                  {filtered.map((plugin) => (
                    <Card key={plugin.name} isFullHeight>
                      <CardTitle>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                          <span style={{ fontSize: '1.5rem' }}>
                            {categoryIcon(plugin.category)}
                          </span>
                          <div>
                            <div style={{ fontWeight: 600 }}>{plugin.displayName}</div>
                            <Badge isRead style={{ fontSize: '0.7rem' }}>
                              v{plugin.version}
                            </Badge>
                          </div>
                        </div>
                      </CardTitle>
                      <CardBody>
                        <div
                          style={{
                            fontSize: '0.75rem',
                            color: '#6c737a',
                            textTransform: 'capitalize',
                            marginBottom: '0.5rem',
                          }}
                        >
                          {plugin.category}
                        </div>
                        <div style={{ fontSize: '0.875rem', color: '#3c3f42' }}>
                          {plugin.name}
                        </div>
                        {plugin.supportsHorizontalScaling && (
                          <div
                            style={{
                              fontSize: '0.75rem',
                              color: '#0066cc',
                              marginTop: '0.5rem',
                            }}
                          >
                            Horizontal scaling supported
                          </div>
                        )}
                      </CardBody>
                      <CardFooter>
                        <Button
                          variant="primary"
                          size="sm"
                          isDisabled={plugin.status === 'unavailable'}
                          onClick={() => onSelectPlugin(plugin.name)}
                        >
                          {plugin.status === 'unavailable' ? 'Unavailable' : 'Provision'}
                        </Button>
                      </CardFooter>
                    </Card>
                  ))}
                </div>
              )}
            </div>
          </Tab>
        ))}
      </Tabs>
    </div>
  );
}
