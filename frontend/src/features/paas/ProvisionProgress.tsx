import { useState, useCallback } from 'react';
import { Spinner } from '@patternfly/react-core';
import { useRealtimeSubscription } from '@/hooks/useRealtimeSubscription';
import type { WSServerMessage } from '@cloud-manager/shared';

interface Props {
  serviceId: string;
  onComplete?: () => void;
}

type StepStatus = 'in_progress' | 'completed' | 'failed';

interface ProgressStep {
  label: string;
  status: StepStatus;
}

interface ProvisionPayload {
  status?: string;
  step?: string;
  steps?: string[];
  error?: string;
}

function stepIcon(status: StepStatus): string {
  switch (status) {
    case 'completed':
      return '\u2713';
    case 'failed':
      return '\u2717';
    default:
      return '';
  }
}

function stepColor(status: StepStatus): string {
  switch (status) {
    case 'completed':
      return '#3e8635';
    case 'failed':
      return '#c9190b';
    default:
      return '#1f70c1';
  }
}

export function ProvisionProgress({ serviceId, onComplete }: Props) {
  const [steps, setSteps] = useState<ProgressStep[]>([]);
  const [overallStatus, setOverallStatus] = useState<'in_progress' | 'completed' | 'failed'>(
    'in_progress',
  );

  const handleMessage = useCallback(
    (message: WSServerMessage) => {
      const payload = message.payload as ProvisionPayload;

      if (payload.step) {
        setSteps((prev) => {
          const existing = prev.findIndex((s) => s.label === payload.step);
          if (existing >= 0) {
            const updated = [...prev];
            updated[existing] = { ...updated[existing], status: 'completed' };
            return updated;
          }
          return [...prev, { label: payload.step!, status: 'in_progress' }];
        });
      }

      if (payload.steps) {
        setSteps(
          payload.steps.map((s, i, arr) => ({
            label: s,
            status: i < arr.length - 1 ? 'completed' : 'in_progress',
          })),
        );
      }

      if (payload.status === 'completed' || payload.status === 'failed') {
        const finalStatus = payload.status as 'completed' | 'failed';
        setOverallStatus(finalStatus);
        setSteps((prev) =>
          prev.map((s) =>
            s.status === 'in_progress'
              ? { ...s, status: finalStatus === 'completed' ? 'completed' : 'failed' }
              : s,
          ),
        );
        onComplete?.();
      }

      if (payload.error) {
        setSteps((prev) =>
          prev.map((s) => (s.status === 'in_progress' ? { ...s, status: 'failed' } : s)),
        );
        setOverallStatus('failed');
        onComplete?.();
      }
    },
    [onComplete],
  );

  useRealtimeSubscription(`services.${serviceId}.provision`, {
    onMessage: handleMessage,
  });

  return (
    <div
      style={{
        padding: '1rem',
        border: '1px solid #d2d2d2',
        borderRadius: 8,
        background: '#f8f8f8',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '0.5rem',
          marginBottom: '1rem',
          fontWeight: 600,
        }}
      >
        {overallStatus === 'in_progress' && <Spinner size="sm" />}
        <span>
          {overallStatus === 'in_progress'
            ? 'Provisioning…'
            : overallStatus === 'completed'
              ? 'Provisioning complete'
              : 'Provisioning failed'}
        </span>
      </div>

      {steps.length === 0 && overallStatus === 'in_progress' && (
        <div style={{ color: '#6c737a', fontSize: '0.875rem' }}>Waiting for steps…</div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
        {steps.map((step, idx) => (
          <div
            key={idx}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              fontSize: '0.875rem',
            }}
          >
            <span style={{ width: 20, textAlign: 'center', color: stepColor(step.status) }}>
              {step.status === 'in_progress' ? (
                <Spinner size="sm" />
              ) : (
                stepIcon(step.status)
              )}
            </span>
            <span style={{ color: stepColor(step.status) }}>{step.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
