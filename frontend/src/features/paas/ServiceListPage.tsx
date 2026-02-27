import { useState } from 'react';
import {
  Button,
  Spinner,
  Toolbar,
  ToolbarContent,
  ToolbarItem,
  Select,
  SelectOption,
  MenuToggle,
  type MenuToggleElement,
} from '@patternfly/react-core';
import { Table, Thead, Tbody, Tr, Th, Td, ActionsColumn } from '@patternfly/react-table';
import { useServices, useServiceAction } from './api';
import { StatusIndicator } from '@/components/shared/StatusIndicator';
import { EmptyState } from '@/components/shared/EmptyState';
import { ErrorState } from '@/components/shared/ErrorState';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import type { PaaSService, ServiceState } from '@cloud-manager/shared';

interface Props {
  clusterId: string;
  onServiceSelect: (serviceId: string) => void;
  onProvision: () => void;
}

type StateFilter = 'all' | ServiceState;

const STATE_FILTER_OPTIONS: { key: StateFilter; label: string }[] = [
  { key: 'all', label: 'All States' },
  { key: 'running', label: 'Running' },
  { key: 'stopped', label: 'Stopped' },
  { key: 'error', label: 'Error' },
  { key: 'provisioning', label: 'Provisioning' },
];

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function ServiceListPage({ clusterId, onServiceSelect, onProvision }: Props) {
  const { data: services, isLoading, error, refetch } = useServices(clusterId);
  const serviceAction = useServiceAction(clusterId);

  const [stateFilter, setStateFilter] = useState<StateFilter>('all');
  const [filterOpen, setFilterOpen] = useState(false);
  const [destroyTarget, setDestroyTarget] = useState<PaaSService | null>(null);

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
    stateFilter === 'all'
      ? (services ?? [])
      : (services ?? []).filter((s) => s.state === stateFilter);

  const selectedLabel =
    STATE_FILTER_OPTIONS.find((o) => o.key === stateFilter)?.label ?? 'All States';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <Toolbar>
        <ToolbarContent>
          <ToolbarItem>
            <Select
              isOpen={filterOpen}
              onOpenChange={(open) => setFilterOpen(open)}
              onSelect={(_e, val) => {
                setStateFilter(val as StateFilter);
                setFilterOpen(false);
              }}
              selected={stateFilter}
              toggle={(ref: React.Ref<MenuToggleElement>) => (
                <MenuToggle
                  ref={ref}
                  onClick={() => setFilterOpen(!filterOpen)}
                  isExpanded={filterOpen}
                >
                  {selectedLabel}
                </MenuToggle>
              )}
            >
              {STATE_FILTER_OPTIONS.map(({ key, label }) => (
                <SelectOption key={key} value={key}>
                  {label}
                </SelectOption>
              ))}
            </Select>
          </ToolbarItem>
          <ToolbarItem align={{ default: 'alignRight' }}>
            <Button variant="primary" onClick={onProvision}>
              Provision Service
            </Button>
          </ToolbarItem>
        </ToolbarContent>
      </Toolbar>

      {filtered.length === 0 ? (
        <EmptyState
          title="No services found"
          description={
            stateFilter === 'all'
              ? 'Provision your first PaaS service to get started.'
              : `No services with state "${stateFilter}".`
          }
          action={
            stateFilter === 'all' ? (
              <Button variant="primary" onClick={onProvision}>
                Provision Service
              </Button>
            ) : undefined
          }
        />
      ) : (
        <Table aria-label="PaaS services">
          <Thead>
            <Tr>
              <Th>Name</Th>
              <Th>Type</Th>
              <Th>State</Th>
              <Th>Node</Th>
              <Th>Endpoint</Th>
              <Th>Created</Th>
              <Th />
            </Tr>
          </Thead>
          <Tbody>
            {filtered.map((svc) => (
              <Tr
                key={svc.id}
                style={{ cursor: 'pointer' }}
                onClick={() => onServiceSelect(svc.id)}
              >
                <Td>
                  <Button
                    variant="link"
                    isInline
                    onClick={(e) => {
                      e.stopPropagation();
                      onServiceSelect(svc.id);
                    }}
                  >
                    {svc.name}
                  </Button>
                </Td>
                <Td style={{ color: '#6c737a' }}>{svc.pluginType}</Td>
                <Td>
                  <StatusIndicator status={svc.state} />
                </Td>
                <Td style={{ color: '#6c737a' }}>{svc.nodeName}</Td>
                <Td style={{ color: '#6c737a', fontFamily: 'monospace', fontSize: '0.8rem' }}>
                  {svc.endpoint ?? '—'}
                </Td>
                <Td style={{ color: '#6c737a', fontSize: '0.85rem' }}>
                  {formatDate(svc.createdAt)}
                </Td>
                <Td isActionCell onClick={(e) => e.stopPropagation()}>
                  <ActionsColumn
                    items={[
                      {
                        title: 'Destroy',
                        onClick: () => setDestroyTarget(svc),
                        isDanger: true,
                      },
                    ]}
                  />
                </Td>
              </Tr>
            ))}
          </Tbody>
        </Table>
      )}

      {destroyTarget && (
        <ConfirmDialog
          open
          onOpenChange={(open) => {
            if (!open) setDestroyTarget(null);
          }}
          title={`Destroy "${destroyTarget.name}"`}
          description={`Are you sure you want to destroy the service "${destroyTarget.name}"? This action cannot be undone and all data will be lost.`}
          confirmLabel="Destroy"
          variant="destructive"
          onConfirm={() => {
            void serviceAction.mutateAsync({
              serviceId: destroyTarget.id,
              action: 'destroy',
            });
            setDestroyTarget(null);
          }}
        />
      )}
    </div>
  );
}
