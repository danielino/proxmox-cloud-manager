import { useState, useCallback } from 'react';
import {
  Button,
  Spinner,
  Tabs,
  Tab,
  TabTitleText,
  Progress,
  ProgressSize,
  Title,
  Alert,
} from '@patternfly/react-core';
import { useService, useServiceAction } from './api';
import { StatusIndicator } from '@/components/shared/StatusIndicator';
import { ErrorState } from '@/components/shared/ErrorState';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { ScaleDialog } from './ScaleDialog';
import { useRealtimeSubscription } from '@/hooks/useRealtimeSubscription';
import { serviceKeys } from '@/lib/query-keys';
import { useQueryClient } from '@tanstack/react-query';
import type { WSServerMessage } from '@cloud-manager/shared';

interface Props {
  clusterId: string;
  serviceId: string;
  onBack: () => void;
}

function CopyButton({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);

  const copy = () => {
    void navigator.clipboard.writeText(value).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2_000);
    });
  };

  return (
    <Button variant="plain" onClick={copy} aria-label="Copy to clipboard" size="sm">
      {copied ? '\u2713' : '\uD83D\uDCCB'}
    </Button>
  );
}

function OverviewTab({
  config,
  credentials,
  endpoint,
}: {
  config: Record<string, unknown>;
  credentials: Record<string, string> | null;
  endpoint: string | null;
}) {
  const [showPassword, setShowPassword] = useState(false);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', paddingTop: '1rem' }}>
      {/* Endpoint */}
      <div>
        <div style={{ fontWeight: 600, marginBottom: '0.5rem' }}>Endpoint</div>
        {endpoint ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <code style={{ fontFamily: 'monospace', fontSize: '0.875rem' }}>{endpoint}</code>
            <CopyButton value={endpoint} />
          </div>
        ) : (
          <span style={{ color: '#6c737a', fontSize: '0.875rem' }}>Not yet available</span>
        )}
      </div>

      {/* Credentials */}
      {credentials && Object.keys(credentials).length > 0 && (
        <div>
          <div style={{ fontWeight: 600, marginBottom: '0.5rem' }}>Credentials</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            {Object.entries(credentials).map(([key, value]) => {
              const isPassword =
                key.toLowerCase().includes('password') ||
                key.toLowerCase().includes('secret') ||
                key.toLowerCase().includes('token');

              return (
                <div
                  key={key}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.75rem',
                    padding: '0.5rem',
                    background: '#f8f8f8',
                    borderRadius: 4,
                    border: '1px solid #d2d2d2',
                  }}
                >
                  <span
                    style={{ fontSize: '0.8rem', color: '#6c737a', minWidth: 120, fontWeight: 500 }}
                  >
                    {key}
                  </span>
                  <span
                    style={{
                      fontFamily: 'monospace',
                      fontSize: '0.875rem',
                      filter: isPassword && !showPassword ? 'blur(4px)' : 'none',
                      cursor: isPassword ? 'pointer' : 'default',
                      userSelect: isPassword && !showPassword ? 'none' : 'auto',
                    }}
                    onClick={() => isPassword && setShowPassword((s) => !s)}
                    title={isPassword ? (showPassword ? 'Click to hide' : 'Click to reveal') : undefined}
                  >
                    {value}
                  </span>
                  <CopyButton value={value} />
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Config */}
      {Object.keys(config).length > 0 && (
        <div>
          <div style={{ fontWeight: 600, marginBottom: '0.5rem' }}>Configuration</div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'max-content 1fr',
              gap: '0.375rem 1rem',
              fontSize: '0.875rem',
            }}
          >
            {Object.entries(config).map(([k, v]) => (
              <>
                <span key={`k-${k}`} style={{ color: '#6c737a', fontWeight: 500 }}>
                  {k}
                </span>
                <span key={`v-${k}`} style={{ fontFamily: 'monospace' }}>
                  {JSON.stringify(v)}
                </span>
              </>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function ResourcesTab({
  resources,
}: {
  resources: { cpu: number; memoryMB: number; storageMB: number };
}) {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '1.25rem',
        paddingTop: '1rem',
        maxWidth: 480,
      }}
    >
      <div>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            fontSize: '0.875rem',
            marginBottom: '0.25rem',
          }}
        >
          <span style={{ fontWeight: 500 }}>CPU</span>
          <span style={{ color: '#6c737a' }}>{resources.cpu} cores allocated</span>
        </div>
        <Progress
          value={100}
          title={`${resources.cpu} cores`}
          size={ProgressSize.sm}
          aria-label="CPU allocation"
        />
      </div>

      <div>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            fontSize: '0.875rem',
            marginBottom: '0.25rem',
          }}
        >
          <span style={{ fontWeight: 500 }}>Memory</span>
          <span style={{ color: '#6c737a' }}>{resources.memoryMB} MB allocated</span>
        </div>
        <Progress
          value={100}
          title={`${resources.memoryMB} MB`}
          size={ProgressSize.sm}
          aria-label="Memory allocation"
        />
      </div>

      <div>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            fontSize: '0.875rem',
            marginBottom: '0.25rem',
          }}
        >
          <span style={{ fontWeight: 500 }}>Storage</span>
          <span style={{ color: '#6c737a' }}>
            {Math.round(resources.storageMB / 1024)} GB allocated
          </span>
        </div>
        <Progress
          value={100}
          title={`${resources.storageMB} MB`}
          size={ProgressSize.sm}
          aria-label="Storage allocation"
        />
      </div>

      <Alert
        variant="info"
        isInline
        title="Live usage metrics require real-time monitoring integration (coming in a future phase)."
      />
    </div>
  );
}

export function ServiceDetailPage({ clusterId, serviceId, onBack }: Props) {
  const qc = useQueryClient();
  const { data: service, isLoading, error, refetch } = useService(clusterId, serviceId);
  const serviceAction = useServiceAction(clusterId);

  const [activeTab, setActiveTab] = useState<string | number>('overview');
  const [showDestroyConfirm, setShowDestroyConfirm] = useState(false);
  const [showScaleDialog, setShowScaleDialog] = useState(false);

  const handleWsMessage = useCallback(
    (_msg: WSServerMessage) => {
      void qc.invalidateQueries({ queryKey: serviceKeys.detail(serviceId) });
    },
    [qc, serviceId],
  );

  useRealtimeSubscription(`services.${serviceId}.provision`, {
    onMessage: handleWsMessage,
  });

  if (isLoading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', padding: '4rem' }}>
        <Spinner size="xl" />
      </div>
    );
  }

  if (error || !service) {
    return (
      <ErrorState
        message={error ? String(error) : 'Service not found'}
        onRetry={() => void refetch()}
      />
    );
  }

  const allowedActions = service.allowedActions ?? [];

  const handleAction = (action: 'start' | 'stop' | 'destroy') => {
    if (action === 'destroy') {
      setShowDestroyConfirm(true);
    } else {
      void serviceAction.mutateAsync({ serviceId, action });
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      {/* Header */}
      <div>
        <Button variant="link" isInline onClick={onBack} style={{ marginBottom: '0.75rem' }}>
          &larr; Back to Services
        </Button>

        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
          <div>
            <Title headingLevel="h1" size="xl">
              {service.name}
            </Title>
            <p style={{ fontSize: '0.875rem', color: '#6c737a', margin: '0.25rem 0 0' }}>
              {service.pluginType} &middot; {service.nodeName}
            </p>
          </div>
          <StatusIndicator status={service.state} />

          <div style={{ display: 'flex', gap: '0.5rem', marginLeft: 'auto' }}>
            {allowedActions.includes('start') && (
              <Button
                variant="secondary"
                size="sm"
                isLoading={serviceAction.isPending}
                isDisabled={serviceAction.isPending}
                onClick={() => handleAction('start')}
              >
                Start
              </Button>
            )}
            {allowedActions.includes('stop') && (
              <Button
                variant="secondary"
                size="sm"
                isLoading={serviceAction.isPending}
                isDisabled={serviceAction.isPending}
                onClick={() => handleAction('stop')}
              >
                Stop
              </Button>
            )}
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setShowScaleDialog(true)}
            >
              Scale
            </Button>
            {allowedActions.includes('destroy') && (
              <Button
                variant="danger"
                size="sm"
                isLoading={serviceAction.isPending}
                isDisabled={serviceAction.isPending}
                onClick={() => handleAction('destroy')}
              >
                Destroy
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Tabs */}
      <Tabs
        activeKey={activeTab}
        onSelect={(_e, k) => setActiveTab(k)}
        aria-label="Service detail tabs"
      >
        <Tab eventKey="overview" title={<TabTitleText>Overview</TabTitleText>}>
          <OverviewTab
            config={service.config}
            credentials={service.credentials}
            endpoint={service.endpoint}
          />
        </Tab>
        <Tab eventKey="resources" title={<TabTitleText>Resources</TabTitleText>}>
          <ResourcesTab resources={service.resources} />
        </Tab>
        <Tab eventKey="backups" title={<TabTitleText>Backups</TabTitleText>}>
          <div
            style={{
              padding: '2rem',
              textAlign: 'center',
              color: '#6c737a',
              fontSize: '0.875rem',
            }}
          >
            Backup functionality coming soon.
          </div>
        </Tab>
      </Tabs>

      {/* Destroy Confirm */}
      <ConfirmDialog
        open={showDestroyConfirm}
        onOpenChange={setShowDestroyConfirm}
        title={`Destroy "${service.name}"`}
        description={`Are you sure you want to destroy "${service.name}"? This action cannot be undone and all data will be permanently lost.`}
        confirmLabel="Destroy"
        variant="destructive"
        onConfirm={() => {
          void serviceAction.mutateAsync({ serviceId, action: 'destroy' }).then(() => {
            onBack();
          });
        }}
      />

      {/* Scale Dialog */}
      {showScaleDialog && (
        <ScaleDialog
          clusterId={clusterId}
          serviceId={serviceId}
          service={service}
          onClose={() => setShowScaleDialog(false)}
        />
      )}
    </div>
  );
}
