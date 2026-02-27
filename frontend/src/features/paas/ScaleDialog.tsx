import { useState } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Modal,
  ModalVariant,
  Form,
  FormGroup,
  FormHelperText,
  HelperText,
  HelperTextItem,
  TextInput,
  Button,
  ActionGroup,
  Alert,
  Radio,
  Title,
} from '@patternfly/react-core';
import { useScaleService } from './api';
import type { PaaSServiceDetail } from '@cloud-manager/shared';

interface Props {
  clusterId: string;
  serviceId: string;
  service: PaaSServiceDetail;
  onClose: () => void;
}

const verticalSchema = z.object({
  cpu: z.coerce.number().int().min(1, 'At least 1 CPU core required'),
  memoryMB: z.coerce.number().int().min(128, 'At least 128 MB memory required'),
  storageMB: z.coerce.number().int().min(512, 'At least 512 MB storage required'),
});

const horizontalSchema = z.object({
  replicas: z.coerce.number().int().min(1).max(10, 'Maximum 10 replicas'),
});

type VerticalValues = z.infer<typeof verticalSchema>;
type HorizontalValues = z.infer<typeof horizontalSchema>;

type ScaleMode = 'vertical' | 'horizontal';

function VerticalForm({
  service,
  clusterId,
  serviceId,
  onClose,
}: {
  service: PaaSServiceDetail;
  clusterId: string;
  serviceId: string;
  onClose: () => void;
}) {
  const scaleService = useScaleService(clusterId);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<VerticalValues>({
    resolver: zodResolver(verticalSchema),
    defaultValues: {
      cpu: service.resources.cpu,
      memoryMB: service.resources.memoryMB,
      storageMB: service.resources.storageMB,
    },
  });

  const onSubmit = async (data: VerticalValues) => {
    try {
      await scaleService.mutateAsync({
        serviceId,
        data: {
          type: 'vertical',
          resources: {
            cpu: data.cpu,
            memoryMB: data.memoryMB,
            storageMB: data.storageMB,
          },
        },
      });
      onClose();
    } catch (err: unknown) {
      setError('root', { message: (err as Error).message });
    }
  };

  return (
    <Form onSubmit={handleSubmit(onSubmit)}>
      <FormGroup
        label={`CPU Cores (current: ${service.resources.cpu})`}
        fieldId="scale-cpu"
        isRequired
      >
        <TextInput
          id="scale-cpu"
          type="number"
          {...register('cpu', { valueAsNumber: true })}
          validated={errors.cpu ? 'error' : 'default'}
        />
        {errors.cpu && (
          <FormHelperText>
            <HelperText>
              <HelperTextItem variant="error">{errors.cpu.message}</HelperTextItem>
            </HelperText>
          </FormHelperText>
        )}
      </FormGroup>

      <FormGroup
        label={`Memory MB (current: ${service.resources.memoryMB})`}
        fieldId="scale-mem"
        isRequired
      >
        <TextInput
          id="scale-mem"
          type="number"
          {...register('memoryMB', { valueAsNumber: true })}
          validated={errors.memoryMB ? 'error' : 'default'}
        />
        {errors.memoryMB && (
          <FormHelperText>
            <HelperText>
              <HelperTextItem variant="error">{errors.memoryMB.message}</HelperTextItem>
            </HelperText>
          </FormHelperText>
        )}
      </FormGroup>

      <FormGroup
        label={`Storage MB (current: ${service.resources.storageMB})`}
        fieldId="scale-storage"
        isRequired
      >
        <TextInput
          id="scale-storage"
          type="number"
          {...register('storageMB', { valueAsNumber: true })}
          validated={errors.storageMB ? 'error' : 'default'}
        />
        {errors.storageMB && (
          <FormHelperText>
            <HelperText>
              <HelperTextItem variant="error">{errors.storageMB.message}</HelperTextItem>
            </HelperText>
          </FormHelperText>
        )}
      </FormGroup>

      {errors.root && <Alert variant="danger" isInline title={errors.root.message} />}

      <ActionGroup>
        <Button
          variant="primary"
          type="submit"
          isLoading={isSubmitting}
          isDisabled={isSubmitting}
        >
          {isSubmitting ? 'Scaling…' : 'Scale Vertically'}
        </Button>
        <Button variant="link" onClick={onClose}>
          Cancel
        </Button>
      </ActionGroup>
    </Form>
  );
}

function HorizontalForm({
  service,
  clusterId,
  serviceId,
  onClose,
}: {
  service: PaaSServiceDetail;
  clusterId: string;
  serviceId: string;
  onClose: () => void;
}) {
  const scaleService = useScaleService(clusterId);
  const currentReplicas = service.replicas.length || 1;

  const {
    control,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<HorizontalValues>({
    resolver: zodResolver(horizontalSchema),
    defaultValues: {
      replicas: currentReplicas,
    },
  });

  const onSubmit = async (data: HorizontalValues) => {
    try {
      await scaleService.mutateAsync({
        serviceId,
        data: {
          type: 'horizontal',
          replicas: data.replicas,
        },
      });
      onClose();
    } catch (err: unknown) {
      setError('root', { message: (err as Error).message });
    }
  };

  return (
    <Form onSubmit={handleSubmit(onSubmit)}>
      <FormGroup
        label={`Replica Count (current: ${currentReplicas})`}
        fieldId="scale-replicas"
        isRequired
      >
        <Controller
          name="replicas"
          control={control}
          render={({ field }) => (
            <TextInput
              id="scale-replicas"
              type="number"
              value={String(field.value)}
              onChange={(_e, val) => field.onChange(Number(val))}
              validated={errors.replicas ? 'error' : 'default'}
            />
          )}
        />
        {errors.replicas && (
          <FormHelperText>
            <HelperText>
              <HelperTextItem variant="error">{errors.replicas.message}</HelperTextItem>
            </HelperText>
          </FormHelperText>
        )}
      </FormGroup>

      {errors.root && <Alert variant="danger" isInline title={errors.root.message} />}

      <ActionGroup>
        <Button
          variant="primary"
          type="submit"
          isLoading={isSubmitting}
          isDisabled={isSubmitting}
        >
          {isSubmitting ? 'Scaling…' : 'Scale Horizontally'}
        </Button>
        <Button variant="link" onClick={onClose}>
          Cancel
        </Button>
      </ActionGroup>
    </Form>
  );
}

export function ScaleDialog({ clusterId, serviceId, service, onClose }: Props) {
  const [mode, setMode] = useState<ScaleMode>('vertical');

  // Determine if horizontal scaling is supported by checking if plugin supports it
  // We use replicas count > 0 as a proxy since we don't have plugin metadata here
  const supportsHorizontal = service.replicas.length > 0;

  return (
    <Modal
      variant={ModalVariant.medium}
      title={`Scale "${service.name}"`}
      isOpen
      onClose={onClose}
      aria-labelledby="scale-dialog-title"
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
        <div>
          <Title headingLevel="h4" size="md" style={{ marginBottom: '0.75rem' }}>
            Scaling Type
          </Title>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            <Radio
              id="scale-vertical"
              name="scaleMode"
              label="Vertical scaling (CPU / Memory / Storage)"
              isChecked={mode === 'vertical'}
              onChange={() => setMode('vertical')}
            />
            {supportsHorizontal && (
              <Radio
                id="scale-horizontal"
                name="scaleMode"
                label="Horizontal scaling (replica count)"
                isChecked={mode === 'horizontal'}
                onChange={() => setMode('horizontal')}
              />
            )}
          </div>
        </div>

        {mode === 'vertical' ? (
          <VerticalForm
            service={service}
            clusterId={clusterId}
            serviceId={serviceId}
            onClose={onClose}
          />
        ) : (
          <HorizontalForm
            service={service}
            clusterId={clusterId}
            serviceId={serviceId}
            onClose={onClose}
          />
        )}
      </div>
    </Modal>
  );
}
