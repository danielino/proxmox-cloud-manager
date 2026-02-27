import React, { useEffect } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Modal,
  ModalVariant,
  Button,
  FormGroup,
  FormHelperText,
  HelperText,
  HelperTextItem,
  TextInput,
  FormSelect,
  FormSelectOption,
  Checkbox,
  Alert,
  ActionGroup,
  Form,
  Grid,
  GridItem,
  Title,
} from '@patternfly/react-core';
import {
  useNextVmId,
  useCreateVm,
  useClusterStorages,
  useStorageContent,
  useClusterNetworks,
  type CreateVmRequest,
} from '@/features/clusters/api';

// ─── Validation schema ─────────────────────────────────────────────────────

const createVmFormSchema = z.object({
  name: z
    .string()
    .min(1, 'Required')
    .max(64, 'Max 64 chars')
    .regex(/^[a-zA-Z][a-zA-Z0-9-]*$/, 'Must start with a letter; only letters, digits, hyphens'),
  vmid: z.coerce.number().int().min(100, 'Min 100').max(999999999),
  ostype: z.enum(['l26', 'l24', 'win11', 'win10', 'win8', 'win7', 'solaris', 'other']),
  cores: z.coerce.number().int().min(1, 'Min 1').max(256),
  sockets: z.coerce.number().int().min(1, 'Min 1').max(4),
  memory: z.coerce.number().int().min(16, 'Min 16 MB'),
  storage: z.string().min(1, 'Required'),
  diskSizeGB: z.coerce.number().int().min(1, 'Min 1 GB'),
  diskBus: z.enum(['scsi', 'virtio', 'ide', 'sata']),
  net0Bridge: z.string().min(1, 'Required'),
  netModel: z.enum(['virtio', 'e1000', 'rtl8139']),
  iso: z.string().optional(),
  start: z.boolean(),
});

type CreateVmFormValues = z.infer<typeof createVmFormSchema>;

// ─── OS type options ───────────────────────────────────────────────────────

const OS_TYPES = [
  { value: 'l26', label: 'Linux 6.x – 2.6 Kernel' },
  { value: 'l24', label: 'Linux 2.4 Kernel' },
  { value: 'win11', label: 'Windows 11/2022/2025' },
  { value: 'win10', label: 'Windows 10/2016/2019' },
  { value: 'win8', label: 'Windows 8.x/2012/r2' },
  { value: 'win7', label: 'Windows 7/2008r2' },
  { value: 'solaris', label: 'Solaris Kernel' },
  { value: 'other', label: 'Other' },
];

// ─── FieldError helper ────────────────────────────────────────────────────

function FieldError({ message }: { message: string | undefined }) {
  if (!message) return null;
  return (
    <FormHelperText>
      <HelperText>
        <HelperTextItem variant="error">{message}</HelperTextItem>
      </HelperText>
    </FormHelperText>
  );
}

// ─── IsoSelector ──────────────────────────────────────────────────────────

function IsoSelector({
  clusterId,
  node,
  storages,
  value,
  onChange,
}: {
  clusterId: string;
  node: string;
  storages: string[];
  value: string | undefined;
  onChange: (v: string | undefined) => void;
}) {
  const r0 = useStorageContent(clusterId, node, storages[0] ?? ''); // eslint-disable-line react-hooks/rules-of-hooks
  const r1 = useStorageContent(clusterId, node, storages[1] ?? ''); // eslint-disable-line react-hooks/rules-of-hooks
  const r2 = useStorageContent(clusterId, node, storages[2] ?? ''); // eslint-disable-line react-hooks/rules-of-hooks
  const r3 = useStorageContent(clusterId, node, storages[3] ?? ''); // eslint-disable-line react-hooks/rules-of-hooks

  const results = [r0, r1, r2, r3].slice(0, storages.length);
  const isoItems = results.flatMap((r, idx) => {
    const sid = storages[idx];
    return (r.data ?? [])
      .filter((item) => item.content === 'iso')
      .map((item) => ({ label: `${sid}: ${item.name}`, value: item.volid }));
  });

  return (
    <FormSelect
      aria-label="ISO image"
      value={value ?? ''}
      onChange={(_e, v) => onChange(v === '' ? undefined : v)}
    >
      <FormSelectOption value="" label="— None (no CD-ROM) —" />
      {isoItems.map((item) => (
        <FormSelectOption key={item.value} value={item.value} label={item.label} />
      ))}
    </FormSelect>
  );
}

// ─── CreateVmDialog ────────────────────────────────────────────────────────

export interface TaskCreatedEvent {
  taskId: string;
  label: string;
  clusterId: string;
}

interface CreateVmDialogProps {
  clusterId: string;
  nodeName: string;
  onClose: () => void;
  onTaskCreated?: (task: TaskCreatedEvent) => void;
}

export function CreateVmDialog({ clusterId, nodeName, onClose, onTaskCreated }: CreateVmDialogProps) {
  const { data: nextId } = useNextVmId(clusterId);
  const { data: storages } = useClusterStorages(clusterId);
  const { data: networks } = useClusterNetworks(clusterId);
  const createVm = useCreateVm();

  const {
    control,
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<CreateVmFormValues>({
    resolver: zodResolver(createVmFormSchema),
    defaultValues: {
      vmid: 100,
      name: '',
      ostype: 'l26',
      cores: 1,
      sockets: 1,
      memory: 512,
      storage: '',
      diskSizeGB: 20,
      diskBus: 'scsi',
      net0Bridge: 'vmbr0',
      netModel: 'virtio',
      iso: undefined,
      start: false,
    },
  });

  // Pre-fill VMID once loaded
  useEffect(() => {
    if (nextId?.vmid) {
      setValue('vmid', nextId.vmid);
    }
  }, [nextId, setValue]);

  // Pre-fill storage once loaded
  useEffect(() => {
    if (storages && storages.length > 0) {
      const first = storages.find((s) => s.content.includes('images')) ?? storages[0];
      setValue('storage', first.id);
    }
  }, [storages, setValue]);

  // Pre-fill bridge from node networks
  useEffect(() => {
    if (networks && networks.length > 0) {
      const nodeNets = networks.find((n) => n.node === nodeName) ?? networks[0];
      const bridge = nodeNets?.interfaces.find((iface) => iface.type === 'bridge' && iface.active);
      if (bridge) setValue('net0Bridge', bridge.name);
    }
  }, [networks, nodeName, setValue]);

  const storagesForDisk = (storages ?? []).filter((s) => s.content.includes('images'));
  const isoStorages = (storages ?? []).filter((s) => s.content.includes('iso')).map((s) => s.id);

  const nodeNets =
    networks?.find((n) => n.node === nodeName)?.interfaces.filter((i) => i.type === 'bridge') ??
    networks?.flatMap((n) => n.interfaces.filter((i) => i.type === 'bridge')) ??
    [];

  const onSubmit = async (values: CreateVmFormValues) => {
    const req: CreateVmRequest = { ...values };
    const result = await createVm.mutateAsync({ clusterId, node: nodeName, data: req });
    onTaskCreated?.({ taskId: result.taskId, label: `Create VM "${values.name}"`, clusterId });
    onClose();
  };

  const footer = (
    <ActionGroup>
      <Button
        variant="primary"
        onClick={handleSubmit(onSubmit)}
        isLoading={isSubmitting || createVm.isPending}
        isDisabled={isSubmitting || createVm.isPending}
      >
        Create VM
      </Button>
      <Button variant="link" onClick={onClose} isDisabled={isSubmitting || createVm.isPending}>
        Cancel
      </Button>
    </ActionGroup>
  );

  return (
    <Modal
      variant={ModalVariant.large}
      title={`Create Virtual Machine on ${nodeName}`}
      isOpen
      onClose={onClose}
      footer={footer}
    >
      {createVm.isError && (
        <Alert
          variant="danger"
          isInline
          title={
            createVm.error instanceof Error ? createVm.error.message : 'Failed to create VM'
          }
          style={{ marginBottom: 16 }}
        />
      )}

      <Form>
        {/* ── General ─────────────────────────────────── */}
        <Title headingLevel="h3" size="md" style={{ marginBottom: 8 }}>
          General
        </Title>
        <Grid hasGutter>
          <GridItem span={6}>
            <FormGroup label="VM Name" isRequired fieldId="vm-name">
              <TextInput
                id="vm-name"
                aria-label="VM Name"
                isRequired
                {...register('name')}
                validated={errors.name ? 'error' : 'default'}
              />
              <FieldError message={errors.name?.message} />
            </FormGroup>
          </GridItem>
          <GridItem span={3}>
            <FormGroup label="VM ID" isRequired fieldId="vm-id">
              <Controller
                name="vmid"
                control={control}
                render={({ field }) => (
                  <TextInput
                    id="vm-id"
                    type="number"
                    aria-label="VM ID"
                    value={field.value}
                    onChange={(_e, v) => field.onChange(parseInt(v, 10) || 0)}
                    validated={errors.vmid ? 'error' : 'default'}
                  />
                )}
              />
              <FieldError message={errors.vmid?.message} />
            </FormGroup>
          </GridItem>
          <GridItem span={3}>
            <FormGroup label="OS Type" isRequired fieldId="vm-ostype">
              <Controller
                name="ostype"
                control={control}
                render={({ field }) => (
                  <FormSelect
                    id="vm-ostype"
                    aria-label="OS Type"
                    value={field.value}
                    onChange={(_e, v) => field.onChange(v)}
                  >
                    {OS_TYPES.map((o) => (
                      <FormSelectOption key={o.value} value={o.value} label={o.label} />
                    ))}
                  </FormSelect>
                )}
              />
            </FormGroup>
          </GridItem>
        </Grid>

        {/* ── Hardware ─────────────────────────────────── */}
        <Title headingLevel="h3" size="md" style={{ marginTop: 16, marginBottom: 8 }}>
          Hardware
        </Title>
        <Grid hasGutter>
          <GridItem span={4}>
            <FormGroup label="Cores" isRequired fieldId="vm-cores">
              <Controller
                name="cores"
                control={control}
                render={({ field }) => (
                  <TextInput
                    id="vm-cores"
                    type="number"
                    aria-label="Cores"
                    value={field.value}
                    onChange={(_e, v) => field.onChange(parseInt(v, 10) || 1)}
                    validated={errors.cores ? 'error' : 'default'}
                  />
                )}
              />
              <FieldError message={errors.cores?.message} />
            </FormGroup>
          </GridItem>
          <GridItem span={4}>
            <FormGroup label="Sockets" isRequired fieldId="vm-sockets">
              <Controller
                name="sockets"
                control={control}
                render={({ field }) => (
                  <TextInput
                    id="vm-sockets"
                    type="number"
                    aria-label="Sockets"
                    value={field.value}
                    onChange={(_e, v) => field.onChange(parseInt(v, 10) || 1)}
                    validated={errors.sockets ? 'error' : 'default'}
                  />
                )}
              />
              <FieldError message={errors.sockets?.message} />
            </FormGroup>
          </GridItem>
          <GridItem span={4}>
            <FormGroup label="Memory (MB)" isRequired fieldId="vm-memory">
              <Controller
                name="memory"
                control={control}
                render={({ field }) => (
                  <TextInput
                    id="vm-memory"
                    type="number"
                    aria-label="Memory MB"
                    value={field.value}
                    onChange={(_e, v) => field.onChange(parseInt(v, 10) || 512)}
                    validated={errors.memory ? 'error' : 'default'}
                  />
                )}
              />
              <FieldError message={errors.memory?.message} />
            </FormGroup>
          </GridItem>
        </Grid>

        {/* ── Disk ─────────────────────────────────────── */}
        <Title headingLevel="h3" size="md" style={{ marginTop: 16, marginBottom: 8 }}>
          Disk
        </Title>
        <Grid hasGutter>
          <GridItem span={5}>
            <FormGroup label="Storage Pool" isRequired fieldId="vm-storage">
              <Controller
                name="storage"
                control={control}
                render={({ field }) => (
                  <FormSelect
                    id="vm-storage"
                    aria-label="Storage Pool"
                    value={field.value}
                    onChange={(_e, v) => field.onChange(v)}
                    validated={errors.storage ? 'error' : 'default'}
                  >
                    {storagesForDisk.length === 0 && (
                      <FormSelectOption value="" label="Loading…" />
                    )}
                    {storagesForDisk.map((s) => (
                      <FormSelectOption key={s.id} value={s.id} label={s.id} />
                    ))}
                  </FormSelect>
                )}
              />
              <FieldError message={errors.storage?.message} />
            </FormGroup>
          </GridItem>
          <GridItem span={4}>
            <FormGroup label="Size (GB)" isRequired fieldId="vm-disk-size">
              <Controller
                name="diskSizeGB"
                control={control}
                render={({ field }) => (
                  <TextInput
                    id="vm-disk-size"
                    type="number"
                    aria-label="Disk Size GB"
                    value={field.value}
                    onChange={(_e, v) => field.onChange(parseInt(v, 10) || 1)}
                    validated={errors.diskSizeGB ? 'error' : 'default'}
                  />
                )}
              />
              <FieldError message={errors.diskSizeGB?.message} />
            </FormGroup>
          </GridItem>
          <GridItem span={3}>
            <FormGroup label="Bus" fieldId="vm-disk-bus">
              <Controller
                name="diskBus"
                control={control}
                render={({ field }) => (
                  <FormSelect
                    id="vm-disk-bus"
                    aria-label="Disk Bus"
                    value={field.value}
                    onChange={(_e, v) => field.onChange(v)}
                  >
                    {(['scsi', 'virtio', 'ide', 'sata'] as const).map((b) => (
                      <FormSelectOption key={b} value={b} label={b.toUpperCase()} />
                    ))}
                  </FormSelect>
                )}
              />
            </FormGroup>
          </GridItem>
        </Grid>

        {/* ── Network ──────────────────────────────────── */}
        <Title headingLevel="h3" size="md" style={{ marginTop: 16, marginBottom: 8 }}>
          Network
        </Title>
        <Grid hasGutter>
          <GridItem span={6}>
            <FormGroup label="Bridge" isRequired fieldId="vm-bridge">
              <Controller
                name="net0Bridge"
                control={control}
                render={({ field }) => (
                  <FormSelect
                    id="vm-bridge"
                    aria-label="Network Bridge"
                    value={field.value}
                    onChange={(_e, v) => field.onChange(v)}
                    validated={errors.net0Bridge ? 'error' : 'default'}
                  >
                    {nodeNets.length === 0 && (
                      <FormSelectOption value="vmbr0" label="vmbr0" />
                    )}
                    {nodeNets.map((iface) => (
                      <FormSelectOption key={iface.name} value={iface.name} label={iface.name} />
                    ))}
                  </FormSelect>
                )}
              />
              <FieldError message={errors.net0Bridge?.message} />
            </FormGroup>
          </GridItem>
          <GridItem span={6}>
            <FormGroup label="Model" fieldId="vm-net-model">
              <Controller
                name="netModel"
                control={control}
                render={({ field }) => (
                  <FormSelect
                    id="vm-net-model"
                    aria-label="Network Model"
                    value={field.value}
                    onChange={(_e, v) => field.onChange(v)}
                  >
                    <FormSelectOption value="virtio" label="VirtIO (paravirtualized)" />
                    <FormSelectOption value="e1000" label="Intel E1000" />
                    <FormSelectOption value="rtl8139" label="Realtek RTL8139" />
                  </FormSelect>
                )}
              />
            </FormGroup>
          </GridItem>
        </Grid>

        {/* ── CD-ROM ───────────────────────────────────── */}
        <Title headingLevel="h3" size="md" style={{ marginTop: 16, marginBottom: 8 }}>
          CD-ROM / ISO
        </Title>
        <FormGroup label="ISO Image" fieldId="vm-iso">
          <Controller
            name="iso"
            control={control}
            render={({ field }) => (
              <IsoSelector
                clusterId={clusterId}
                node={nodeName}
                storages={isoStorages}
                value={field.value}
                onChange={field.onChange}
              />
            )}
          />
        </FormGroup>

        {/* ── Options ──────────────────────────────────── */}
        <Title headingLevel="h3" size="md" style={{ marginTop: 16, marginBottom: 8 }}>
          Options
        </Title>
        <Controller
          name="start"
          control={control}
          render={({ field }) => (
            <Checkbox
              id="vm-start"
              label="Start VM after creation"
              isChecked={field.value}
              onChange={(_e, checked) => field.onChange(checked)}
            />
          )}
        />
      </Form>
    </Modal>
  );
}
