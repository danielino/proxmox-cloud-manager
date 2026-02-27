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
  FormSelect,
  FormSelectOption,
  Button,
  ActionGroup,
  Alert,
  Spinner,
} from '@patternfly/react-core';
import { useCatalog, useProvisionService } from './api';
import { useNodes } from '@/features/clusters/api';

interface Props {
  clusterId: string;
  pluginType: string;
  onClose: () => void;
  onProvisioned?: (serviceId: string) => void;
}

interface ConfigSchemaProperty {
  type?: string;
  enum?: string[];
  description?: string;
  default?: unknown;
  items?: { type?: string };
}

interface ConfigSchema {
  properties?: Record<string, ConfigSchemaProperty>;
  required?: string[];
}

const baseSchema = z.object({
  name: z
    .string()
    .min(1, 'Name is required')
    .max(64, 'Name must be at most 64 characters')
    .regex(
      /^[a-z][a-z0-9-]*$/,
      'Name must start with a letter and contain only lowercase letters, numbers, and hyphens',
    ),
  nodeName: z.string().min(1, 'Node is required'),
  cpu: z.coerce.number().int().min(1, 'CPU must be at least 1'),
  memoryMB: z.coerce.number().int().min(128, 'Memory must be at least 128 MB'),
  storageMB: z.coerce.number().int().min(512, 'Storage must be at least 512 MB'),
});

type BaseFormValues = z.infer<typeof baseSchema>;

export function ProvisionForm({ clusterId, pluginType, onClose, onProvisioned }: Props) {
  const { data: catalog, isLoading: catalogLoading } = useCatalog();
  const { data: nodes, isLoading: nodesLoading } = useNodes(clusterId);
  const provisionService = useProvisionService(clusterId);

  const plugin = catalog?.find((p) => p.name === pluginType);
  const configSchema = plugin?.configSchema as ConfigSchema | undefined;
  const schemaProperties = configSchema?.properties ?? {};

  // Dynamic config state stored separately to avoid TypeScript inference issues
  const [pluginConfig, setPluginConfig] = useState<Record<string, unknown>>(() => {
    const initial: Record<string, unknown> = {};
    if (configSchema?.properties) {
      for (const [key, prop] of Object.entries(configSchema.properties)) {
        if (prop.default !== undefined) {
          initial[key] = prop.default;
        } else if (prop.enum && prop.enum.length > 0) {
          initial[key] = prop.enum[0];
        }
      }
    }
    return initial;
  });

  const [rootError, setRootError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    control,
    formState: { errors, isSubmitting },
  } = useForm<BaseFormValues>({
    resolver: zodResolver(baseSchema),
    defaultValues: {
      name: '',
      nodeName: '',
      cpu: plugin?.minimumResources.cpu ?? 1,
      memoryMB: plugin?.minimumResources.memoryMB ?? 512,
      storageMB: plugin?.minimumResources.storageMB ?? 1024,
    },
  });

  const onSubmit = async (data: BaseFormValues) => {
    try {
      setRootError(null);
      const result = await provisionService.mutateAsync({
        name: data.name,
        pluginType,
        nodeName: data.nodeName,
        resources: {
          cpu: data.cpu,
          memoryMB: data.memoryMB,
          storageMB: data.storageMB,
        },
        config: pluginConfig,
      });
      onProvisioned?.(result.id);
    } catch (err: unknown) {
      setRootError((err as Error).message);
    }
  };

  if (catalogLoading || nodesLoading) {
    return (
      <Modal
        variant={ModalVariant.medium}
        title={`Provision ${pluginType}`}
        isOpen
        onClose={onClose}
        aria-labelledby="provision-form-title"
      >
        <div style={{ display: 'flex', justifyContent: 'center', padding: '2rem' }}>
          <Spinner size="lg" />
        </div>
      </Modal>
    );
  }

  const minCpu = plugin?.minimumResources.cpu ?? 1;
  const minMemoryMB = plugin?.minimumResources.memoryMB ?? 128;
  const minStorageMB = plugin?.minimumResources.storageMB ?? 512;

  const setConfigField = (key: string, value: unknown) => {
    setPluginConfig((prev) => ({ ...prev, [key]: value }));
  };

  return (
    <Modal
      variant={ModalVariant.medium}
      title={`Provision ${plugin?.displayName ?? pluginType}`}
      isOpen
      onClose={onClose}
      aria-labelledby="provision-form-title"
    >
      <Form onSubmit={handleSubmit(onSubmit)}>
        {/* Service Name */}
        <FormGroup label="Service Name" fieldId="svc-name" isRequired>
          <TextInput
            id="svc-name"
            placeholder="my-service"
            {...register('name')}
            validated={errors.name ? 'error' : 'default'}
          />
          {errors.name && (
            <FormHelperText>
              <HelperText>
                <HelperTextItem variant="error">{errors.name.message}</HelperTextItem>
              </HelperText>
            </FormHelperText>
          )}
        </FormGroup>

        {/* Target Node */}
        <FormGroup label="Target Node" fieldId="svc-node" isRequired>
          <Controller
            name="nodeName"
            control={control}
            render={({ field }) => (
              <FormSelect
                id="svc-node"
                value={field.value}
                onChange={(_e, val) => field.onChange(val)}
                aria-label="Target node"
                validated={errors.nodeName ? 'error' : 'default'}
              >
                <FormSelectOption value="" label="Select a node" isDisabled />
                {(nodes ?? []).map((n) => (
                  <FormSelectOption
                    key={n.name}
                    value={n.name}
                    label={`${n.name} (${n.status})`}
                    isDisabled={n.status !== 'online'}
                  />
                ))}
              </FormSelect>
            )}
          />
          {errors.nodeName && (
            <FormHelperText>
              <HelperText>
                <HelperTextItem variant="error">{errors.nodeName.message}</HelperTextItem>
              </HelperText>
            </FormHelperText>
          )}
        </FormGroup>

        {/* Resources */}
        <FormGroup label={`CPU Cores (min ${minCpu})`} fieldId="svc-cpu" isRequired>
          <TextInput
            id="svc-cpu"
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

        <FormGroup label={`Memory MB (min ${minMemoryMB})`} fieldId="svc-mem" isRequired>
          <TextInput
            id="svc-mem"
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

        <FormGroup label={`Storage MB (min ${minStorageMB})`} fieldId="svc-storage" isRequired>
          <TextInput
            id="svc-storage"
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

        {/* Dynamic Plugin Config Fields */}
        {Object.entries(schemaProperties).map(([key, prop]) => {
          const fieldId = `svc-cfg-${key}`;
          const label = key.charAt(0).toUpperCase() + key.slice(1).replace(/_/g, ' ');
          const currentValue = pluginConfig[key];
          const hint =
            prop.description ??
            (prop.default !== undefined ? `Default: ${String(prop.default)}` : undefined);

          if (prop.enum && prop.enum.length > 0) {
            return (
              <FormGroup key={key} label={label} fieldId={fieldId}>
                <FormSelect
                  id={fieldId}
                  value={String(currentValue ?? prop.enum[0] ?? '')}
                  onChange={(_e, val) => setConfigField(key, val)}
                  aria-label={label}
                >
                  {prop.enum.map((opt) => (
                    <FormSelectOption key={opt} value={opt} label={opt} />
                  ))}
                </FormSelect>
                {hint && (
                  <FormHelperText>
                    <HelperText>
                      <HelperTextItem>{hint}</HelperTextItem>
                    </HelperText>
                  </FormHelperText>
                )}
              </FormGroup>
            );
          }

          if (prop.type === 'integer' || prop.type === 'number') {
            return (
              <FormGroup key={key} label={label} fieldId={fieldId}>
                <TextInput
                  id={fieldId}
                  type="number"
                  value={currentValue !== undefined ? String(currentValue) : ''}
                  onChange={(_e, val) =>
                    setConfigField(key, val === '' ? undefined : Number(val))
                  }
                  aria-label={label}
                />
                {hint && (
                  <FormHelperText>
                    <HelperText>
                      <HelperTextItem>{hint}</HelperTextItem>
                    </HelperText>
                  </FormHelperText>
                )}
              </FormGroup>
            );
          }

          if (prop.type === 'array') {
            return (
              <FormGroup key={key} label={`${label} (comma-separated)`} fieldId={fieldId}>
                <TextInput
                  id={fieldId}
                  value={
                    Array.isArray(currentValue)
                      ? (currentValue as string[]).join(', ')
                      : ''
                  }
                  onChange={(_e, val) =>
                    setConfigField(
                      key,
                      val
                        .split(',')
                        .map((s) => s.trim())
                        .filter(Boolean),
                    )
                  }
                  placeholder="value1, value2"
                  aria-label={label}
                />
                {hint && (
                  <FormHelperText>
                    <HelperText>
                      <HelperTextItem>{hint}</HelperTextItem>
                    </HelperText>
                  </FormHelperText>
                )}
              </FormGroup>
            );
          }

          // Default: text input
          return (
            <FormGroup key={key} label={label} fieldId={fieldId}>
              <TextInput
                id={fieldId}
                value={currentValue !== undefined ? String(currentValue) : ''}
                onChange={(_e, val) => setConfigField(key, val)}
                aria-label={label}
              />
              {hint && (
                <FormHelperText>
                  <HelperText>
                    <HelperTextItem>{hint}</HelperTextItem>
                  </HelperText>
                </FormHelperText>
              )}
            </FormGroup>
          );
        })}

        {rootError && <Alert variant="danger" isInline title={rootError} />}

        <ActionGroup>
          <Button
            variant="primary"
            type="submit"
            isLoading={isSubmitting}
            isDisabled={isSubmitting}
          >
            {isSubmitting ? 'Provisioning\u2026' : 'Provision Service'}
          </Button>
          <Button variant="link" onClick={onClose}>
            Cancel
          </Button>
        </ActionGroup>
      </Form>
    </Modal>
  );
}
