import { useState, useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Tabs,
  Tab,
  TabTitleText,
  Title,
  Label,
  Spinner,
  Button,
  Modal,
  ModalVariant,
  Form,
  FormGroup,
  FormHelperText,
  HelperText,
  HelperTextItem,
  TextInput,
  ActionGroup,
  DescriptionList,
  DescriptionListGroup,
  DescriptionListTerm,
  DescriptionListDescription,
  Card,
  CardBody,
  Grid,
  GridItem,
  Dropdown,
  DropdownItem,
  DropdownList,
  MenuToggle,
  type MenuToggleElement,
  Checkbox,
  Alert,
} from '@patternfly/react-core';
import { Table, Thead, Tbody, Tr, Th, Td } from '@patternfly/react-table';
import React from 'react';
import {
  useVmDetail,
  useVmAction,
  useUpdateVmConfig,
  useResizeDisk,
  useVmConsole,
  useVmRrdData,
  useClusterStorages,
  useClusterNetworks,
} from '@/features/clusters/api';
import type { VmDisk, VmNet, VmCdrom, VmConfigPatch, VmRrdPoint } from '@/features/clusters/api';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  LineChart,
  Line,
} from 'recharts';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { useAddTask } from '@/lib/task-context';

// ─── Helpers ──────────────────────────────────────────────────────────────

function formatUptime(seconds: number): string {
  if (seconds <= 0) return '—';
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const parts: string[] = [];
  if (d > 0) parts.push(`${d}d`);
  if (h > 0) parts.push(`${h}h`);
  if (m > 0 || parts.length === 0) parts.push(`${m}m`);
  return parts.join(' ');
}

function formatMemory(mb: number): string {
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GiB`;
  return `${mb} MiB`;
}

function biosLabel(bios: string): string {
  if (bios === 'ovmf') return 'OVMF (UEFI)';
  return 'Default (SeaBIOS)';
}

function machineLabel(machine: string): string {
  if (machine === 'q35') return 'Q35';
  return 'Default (i440fx)';
}

function vgaLabel(vga: string): string {
  const map: Record<string, string> = {
    std: 'Default (std)',
    virtio: 'VirtIO-GPU',
    vmware: 'VMware compatible',
    serial0: 'Serial terminal',
    none: 'None',
  };
  return map[vga] ?? vga;
}

function scsiLabel(scsihw: string): string {
  const map: Record<string, string> = {
    lsi: 'LSI 53C895A',
    lsi53c810: 'LSI 53C810',
    'virtio-scsi-pci': 'VirtIO SCSI',
    'virtio-scsi-single': 'VirtIO SCSI single',
    megasas: 'MegaRAID SAS 8708EM2',
    pvscsi: 'VMware PVSCSI',
  };
  return map[scsihw] ?? scsihw;
}

function pct(used: number, total: number): number {
  return total > 0 ? Math.round((used / total) * 100) : 0;
}

function getStatusColor(status: string): 'green' | 'red' | 'grey' {
  if (status === 'running' || status === 'online') return 'green';
  if (status === 'stopped') return 'grey';
  return 'red';
}

const CPU_TYPES = [
  'host', 'kvm64', 'kvm32', 'x86-64-v2-AES', 'x86-64-v3', 'x86-64-v4',
  'Haswell', 'Broadwell', 'Skylake-Client', 'max',
];

const DESTRUCTIVE_ACTIONS = new Set(['stop', 'shutdown', 'reboot']);
const ACTION_LABELS: Record<string, string> = {
  start: 'Start',
  stop: 'Stop',
  shutdown: 'Shutdown',
  reboot: 'Reboot',
  snapshot: 'Snapshot',
};

// ─── Schemas ──────────────────────────────────────────────────────────────

const memorySchema = z.object({ memory: z.number().int().min(16, 'Minimum 16 MB') });
const processorsSchema = z.object({
  sockets: z.number().int().min(1).max(8),
  cores: z.number().int().min(1).max(128),
  cpu: z.string().min(1),
});
const biosSchema = z.object({ bios: z.enum(['seabios', 'ovmf']) });
const displaySchema = z.object({ vga: z.string().min(1) });
const machineSchema = z.object({ machine: z.string().min(1) });
const optionsSchema = z.object({
  onboot: z.boolean(),
  protection: z.boolean(),
  ostype: z.string(),
  bootdisk: z.string(),
});
const resizeSchema = z.object({
  increment: z.number().min(0.1, 'Must be positive'),
  unit: z.enum(['G', 'T']),
});

// ─── PF Modal wrapper ─────────────────────────────────────────────────────

function PfModal({
  open,
  onClose,
  title,
  children,
  variant = ModalVariant.small,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  variant?: ModalVariant;
}) {
  return (
    <Modal
      variant={variant}
      title={title}
      isOpen={open}
      onClose={onClose}
      aria-labelledby="modal-title"
    >
      {children}
    </Modal>
  );
}

// ─── Edit Memory Modal ─────────────────────────────────────────────────────

function EditMemoryModal({
  open,
  onClose,
  currentMB,
  clusterId,
  vmid,
}: {
  open: boolean;
  onClose: () => void;
  currentMB: number;
  clusterId: string;
  vmid: number;
}) {
  const updateConfig = useUpdateVmConfig();
  const { register, handleSubmit, watch, formState: { errors } } = useForm<z.infer<typeof memorySchema>>({
    resolver: zodResolver(memorySchema),
    defaultValues: { memory: currentMB },
  });
  const memVal = watch('memory');

  const onSubmit = async (data: z.infer<typeof memorySchema>) => {
    await updateConfig.mutateAsync({ clusterId, vmid, config: { memory: data.memory } });
    onClose();
  };

  return (
    <PfModal open={open} onClose={onClose} title="Edit Memory">
      <Form onSubmit={handleSubmit(onSubmit)}>
        <FormGroup
          label={`Memory (MB)${memVal ? ` — ${(memVal / 1024).toFixed(2)} GiB` : ''}`}
          fieldId="memory"
          isRequired
        >
          <TextInput
            id="memory"
            type="number"
            {...register('memory', { valueAsNumber: true })}
            validated={errors.memory ? 'error' : 'default'}
          />
          {errors.memory && (
            <FormHelperText>
              <HelperText><HelperTextItem variant="error">{errors.memory.message}</HelperTextItem></HelperText>
            </FormHelperText>
          )}
        </FormGroup>
        <p style={{ fontSize: '0.8rem', color: '#6c737a' }}>
          Memory changes require a restart to take effect.
        </p>
        {updateConfig.error && (
          <Alert variant="danger" isInline title={(updateConfig.error as Error).message} />
        )}
        <ActionGroup>
          <Button
            variant="primary"
            type="submit"
            isLoading={updateConfig.isPending}
            isDisabled={updateConfig.isPending}
          >
            Save
          </Button>
          <Button variant="link" onClick={onClose}>Cancel</Button>
        </ActionGroup>
      </Form>
    </PfModal>
  );
}

// ─── Edit Processors Modal ─────────────────────────────────────────────────

function EditProcessorsModal({
  open,
  onClose,
  currentSockets,
  currentCores,
  currentCpu,
  clusterId,
  vmid,
}: {
  open: boolean;
  onClose: () => void;
  currentSockets: number;
  currentCores: number;
  currentCpu: string;
  clusterId: string;
  vmid: number;
}) {
  const updateConfig = useUpdateVmConfig();
  const { register, handleSubmit, formState: { errors } } = useForm<z.infer<typeof processorsSchema>>({
    resolver: zodResolver(processorsSchema),
    defaultValues: { sockets: currentSockets, cores: currentCores, cpu: currentCpu },
  });

  const onSubmit = async (data: z.infer<typeof processorsSchema>) => {
    await updateConfig.mutateAsync({ clusterId, vmid, config: data });
    onClose();
  };

  return (
    <PfModal open={open} onClose={onClose} title="Edit Processors">
      <Form onSubmit={handleSubmit(onSubmit)}>
        <Grid hasGutter>
          <GridItem span={6}>
            <FormGroup label="Sockets" fieldId="sockets">
              <TextInput
                id="sockets"
                type="number"
                min={1}
                max={8}
                {...register('sockets', { valueAsNumber: true })}
                validated={errors.sockets ? 'error' : 'default'}
              />
              {errors.sockets && (
                <FormHelperText>
                  <HelperText><HelperTextItem variant="error">{errors.sockets.message}</HelperTextItem></HelperText>
                </FormHelperText>
              )}
            </FormGroup>
          </GridItem>
          <GridItem span={6}>
            <FormGroup label="Cores" fieldId="cores">
              <TextInput
                id="cores"
                type="number"
                min={1}
                max={128}
                {...register('cores', { valueAsNumber: true })}
                validated={errors.cores ? 'error' : 'default'}
              />
              {errors.cores && (
                <FormHelperText>
                  <HelperText><HelperTextItem variant="error">{errors.cores.message}</HelperTextItem></HelperText>
                </FormHelperText>
              )}
            </FormGroup>
          </GridItem>
        </Grid>
        <FormGroup label="CPU Type" fieldId="cpu">
          <select id="cpu" {...register('cpu')} style={{ width: '100%', padding: '0.375rem 0.75rem', border: '1px solid #d2d2d2', borderRadius: 4 }}>
            {CPU_TYPES.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </FormGroup>
        {updateConfig.error && (
          <Alert variant="danger" isInline title={(updateConfig.error as Error).message} />
        )}
        <ActionGroup>
          <Button
            variant="primary"
            type="submit"
            isLoading={updateConfig.isPending}
            isDisabled={updateConfig.isPending}
          >
            Save
          </Button>
          <Button variant="link" onClick={onClose}>Cancel</Button>
        </ActionGroup>
      </Form>
    </PfModal>
  );
}

// ─── Edit BIOS Modal ───────────────────────────────────────────────────────

function EditBiosModal({
  open,
  onClose,
  currentBios,
  clusterId,
  vmid,
}: {
  open: boolean;
  onClose: () => void;
  currentBios: string;
  clusterId: string;
  vmid: number;
}) {
  const updateConfig = useUpdateVmConfig();
  const { register, handleSubmit } = useForm<z.infer<typeof biosSchema>>({
    resolver: zodResolver(biosSchema),
    defaultValues: { bios: currentBios === 'ovmf' ? 'ovmf' : 'seabios' },
  });

  const onSubmit = async (data: z.infer<typeof biosSchema>) => {
    await updateConfig.mutateAsync({ clusterId, vmid, config: { bios: data.bios } });
    onClose();
  };

  return (
    <PfModal open={open} onClose={onClose} title="Edit BIOS">
      <Form onSubmit={handleSubmit(onSubmit)}>
        <FormGroup label="BIOS" fieldId="bios">
          <select id="bios" {...register('bios')} style={{ width: '100%', padding: '0.375rem 0.75rem', border: '1px solid #d2d2d2', borderRadius: 4 }}>
            <option value="seabios">Default (SeaBIOS)</option>
            <option value="ovmf">OVMF (UEFI)</option>
          </select>
        </FormGroup>
        <p style={{ fontSize: '0.8rem', color: '#6c737a' }}>Changing BIOS requires a restart.</p>
        {updateConfig.error && (
          <Alert variant="danger" isInline title={(updateConfig.error as Error).message} />
        )}
        <ActionGroup>
          <Button variant="primary" type="submit" isLoading={updateConfig.isPending} isDisabled={updateConfig.isPending}>Save</Button>
          <Button variant="link" onClick={onClose}>Cancel</Button>
        </ActionGroup>
      </Form>
    </PfModal>
  );
}

// ─── Resize Disk Modal ─────────────────────────────────────────────────────

function ResizeDiskModal({
  open,
  onClose,
  diskId,
  clusterId,
  vmid,
}: {
  open: boolean;
  onClose: () => void;
  diskId: string;
  clusterId: string;
  vmid: number;
}) {
  const resizeDisk = useResizeDisk();
  const { register, handleSubmit, formState: { errors } } = useForm<z.infer<typeof resizeSchema>>({
    resolver: zodResolver(resizeSchema),
    defaultValues: { increment: 10, unit: 'G' },
  });

  const onSubmit = async (data: z.infer<typeof resizeSchema>) => {
    await resizeDisk.mutateAsync({
      clusterId,
      vmid,
      disk: diskId,
      size: `+${data.increment}${data.unit}`,
    });
    onClose();
  };

  return (
    <PfModal open={open} onClose={onClose} title={`Resize Disk: ${diskId}`}>
      <Form onSubmit={handleSubmit(onSubmit)}>
        <Grid hasGutter>
          <GridItem span={8}>
            <FormGroup label="Size Increment" fieldId="increment">
              <TextInput
                id="increment"
                type="number"
                step={0.1}
                {...register('increment', { valueAsNumber: true })}
                validated={errors.increment ? 'error' : 'default'}
              />
              {errors.increment && (
                <FormHelperText>
                  <HelperText><HelperTextItem variant="error">{errors.increment.message}</HelperTextItem></HelperText>
                </FormHelperText>
              )}
            </FormGroup>
          </GridItem>
          <GridItem span={4}>
            <FormGroup label="Unit" fieldId="unit">
              <select id="unit" {...register('unit')} style={{ width: '100%', padding: '0.375rem 0.75rem', border: '1px solid #d2d2d2', borderRadius: 4 }}>
                <option value="G">GB</option>
                <option value="T">TB</option>
              </select>
            </FormGroup>
          </GridItem>
        </Grid>
        {resizeDisk.error && (
          <Alert variant="danger" isInline title={(resizeDisk.error as Error).message} />
        )}
        <ActionGroup>
          <Button variant="primary" type="submit" isLoading={resizeDisk.isPending} isDisabled={resizeDisk.isPending}>Resize</Button>
          <Button variant="link" onClick={onClose}>Cancel</Button>
        </ActionGroup>
      </Form>
    </PfModal>
  );
}

// ─── Edit Net Modal ────────────────────────────────────────────────────────

const NET_MODELS = ['virtio', 'e1000', 'e1000e', 'rtl8139', 'vmxnet3'] as const;

function EditNetModal({
  open,
  onClose,
  net,
  clusterId,
  vmid,
}: {
  open: boolean;
  onClose: () => void;
  net: VmNet;
  clusterId: string;
  vmid: number;
}) {
  const updateConfig = useUpdateVmConfig();
  const [model, setModel] = useState(net.model);
  const [bridge, setBridge] = useState(net.bridge);
  const [tag, setTag] = useState<string>(net.tag != null ? String(net.tag) : '');
  const [firewall, setFirewall] = useState(net.firewall ?? false);
  const [rate, setRate] = useState<string>(net.rate != null ? String(net.rate) : '');
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const tagNum = tag !== '' ? parseInt(tag, 10) : null;
    const rateNum = rate !== '' ? parseFloat(rate) : null;
    const netString = `${model}=${net.mac},bridge=${bridge}${tagNum != null ? `,tag=${tagNum}` : ''}${firewall ? ',firewall=1' : ''}${rateNum != null ? `,rate=${rateNum}` : ''}`;
    try {
      await updateConfig.mutateAsync({
        clusterId,
        vmid,
        config: { [net.id]: netString } as VmConfigPatch,
      });
      onClose();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <PfModal open={open} onClose={onClose} title={`Edit NIC: ${net.id}`}>
      <Form onSubmit={handleSubmit}>
        <FormGroup label="Model" fieldId="net-model" isRequired>
          <select
            id="net-model"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            style={{ width: '100%', padding: '0.375rem 0.75rem', border: '1px solid #d2d2d2', borderRadius: 4 }}
          >
            {NET_MODELS.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </FormGroup>
        <FormGroup label="Bridge" fieldId="net-bridge" isRequired>
          <TextInput id="net-bridge" value={bridge} onChange={(_evt, val) => setBridge(val)} />
        </FormGroup>
        <FormGroup label="VLAN Tag" fieldId="net-tag">
          <TextInput id="net-tag" type="number" value={tag} onChange={(_evt, val) => setTag(val)} placeholder="Optional" />
        </FormGroup>
        <Checkbox
          id="net-firewall"
          label="Enable firewall"
          isChecked={firewall}
          onChange={(_evt, checked) => setFirewall(checked)}
        />
        <FormGroup label="Rate limit (MB/s)" fieldId="net-rate">
          <TextInput id="net-rate" type="number" value={rate} onChange={(_evt, val) => setRate(val)} placeholder="Optional" />
        </FormGroup>
        {error && <Alert variant="danger" isInline title={error} />}
        <ActionGroup>
          <Button variant="primary" type="submit" isLoading={updateConfig.isPending} isDisabled={updateConfig.isPending}>Save</Button>
          <Button variant="link" onClick={onClose}>Cancel</Button>
        </ActionGroup>
      </Form>
    </PfModal>
  );
}

// ─── Edit CDROM Modal ──────────────────────────────────────────────────────

function EditCdromModal({
  open,
  onClose,
  cdrom,
  clusterId,
  vmid,
}: {
  open: boolean;
  onClose: () => void;
  cdrom: VmCdrom;
  clusterId: string;
  vmid: number;
}) {
  const updateConfig = useUpdateVmConfig();
  const [isEmpty, setIsEmpty] = useState(cdrom.isEmpty);
  const [file, setFile] = useState(cdrom.isEmpty ? '' : cdrom.file);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const value = `${isEmpty ? 'none' : file},media=cdrom`;
    try {
      await updateConfig.mutateAsync({
        clusterId,
        vmid,
        config: { [cdrom.id]: value } as VmConfigPatch,
      });
      onClose();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <PfModal open={open} onClose={onClose} title={`Edit CD-ROM: ${cdrom.id}`}>
      <Form onSubmit={handleSubmit}>
        <FormGroup label="Media" fieldId="cdrom-type" isRequired>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
              <input type="radio" checked={isEmpty} onChange={() => setIsEmpty(true)} /> Empty
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
              <input type="radio" checked={!isEmpty} onChange={() => setIsEmpty(false)} /> ISO file
            </label>
          </div>
        </FormGroup>
        {!isEmpty && (
          <FormGroup label="ISO file path" fieldId="cdrom-file" isRequired>
            <TextInput
              id="cdrom-file"
              value={file}
              onChange={(_evt, val) => setFile(val)}
              placeholder="e.g. local:iso/Rocky.iso"
            />
          </FormGroup>
        )}
        {error && <Alert variant="danger" isInline title={error} />}
        <ActionGroup>
          <Button variant="primary" type="submit" isLoading={updateConfig.isPending} isDisabled={updateConfig.isPending}>Save</Button>
          <Button variant="link" onClick={onClose}>Cancel</Button>
        </ActionGroup>
      </Form>
    </PfModal>
  );
}

// ─── Add Disk Modal ────────────────────────────────────────────────────────

const BUS_TYPES = ['scsi', 'virtio', 'ide', 'sata'] as const;
const CACHE_OPTIONS = ['', 'directsync', 'writethrough', 'writeback', 'unsafe'] as const;

function AddDiskModal({
  open,
  onClose,
  existingDisks,
  clusterId,
  vmid,
  node,
}: {
  open: boolean;
  onClose: () => void;
  existingDisks: VmDisk[];
  clusterId: string;
  vmid: number;
  node: string;
}) {
  const updateConfig = useUpdateVmConfig();
  const { data: allStorages } = useClusterStorages(clusterId);
  const storages = (allStorages ?? []).filter(
    (s) =>
      s.enabled &&
      s.content.includes('images') &&
      (s.shared || !s.nodes || s.nodes.includes(node)),
  );
  const [storage, setStorage] = useState('');
  const [size, setSize] = useState('32');
  const [bus, setBus] = useState<typeof BUS_TYPES[number]>('scsi');
  const [cache, setCache] = useState('');
  const [ssd, setSsd] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!storage && storages.length > 0) {
      setStorage(storages[0].id);
    }
  }, [storages, storage]);

  const getNextDeviceId = (busType: string): string => {
    const existing = existingDisks
      .filter((d) => d.id.startsWith(busType))
      .map((d) => parseInt(d.id.replace(busType, ''), 10))
      .filter((n) => !isNaN(n));
    let idx = 0;
    while (existing.includes(idx)) idx++;
    return `${busType}${idx}`;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const nextId = getNextDeviceId(bus);
    const valueString = `${storage}:${size}${cache ? `,cache=${cache}` : ''}${ssd ? ',ssd=1' : ''}${discard ? ',discard=on' : ''}`;
    try {
      await updateConfig.mutateAsync({
        clusterId,
        vmid,
        config: { [nextId]: valueString } as VmConfigPatch,
      });
      onClose();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <PfModal open={open} onClose={onClose} title="Add Disk">
      <Form onSubmit={handleSubmit}>
        <Grid hasGutter>
          <GridItem span={8}>
            <FormGroup label="Storage pool" fieldId="disk-storage" isRequired>
              <select
                id="disk-storage"
                value={storage}
                onChange={(e) => setStorage(e.target.value)}
                style={{ width: '100%', padding: '0.375rem 0.75rem', border: '1px solid #d2d2d2', borderRadius: 4 }}
              >
                {storages.length === 0 && <option value="">No storage available</option>}
                {storages.map((s) => {
                  const pct = s.usage && s.usage.totalGB > 0
                    ? Math.round((s.usage.usedGB / s.usage.totalGB) * 100)
                    : null;
                  const label = pct !== null
                    ? `${s.id} (${pct}% used)`
                    : s.id;
                  return <option key={s.id} value={s.id}>{label}</option>;
                })}
              </select>
            </FormGroup>
          </GridItem>
          <GridItem span={4}>
            <FormGroup label="Size (GB)" fieldId="disk-size" isRequired>
              <TextInput id="disk-size" type="number" value={size} onChange={(_evt, val) => setSize(val)} />
            </FormGroup>
          </GridItem>
        </Grid>
        <Grid hasGutter>
          <GridItem span={6}>
            <FormGroup label="Bus type" fieldId="disk-bus" isRequired>
              <select
                id="disk-bus"
                value={bus}
                onChange={(e) => setBus(e.target.value as typeof BUS_TYPES[number])}
                style={{ width: '100%', padding: '0.375rem 0.75rem', border: '1px solid #d2d2d2', borderRadius: 4 }}
              >
                {BUS_TYPES.map((b) => <option key={b} value={b}>{b}</option>)}
              </select>
            </FormGroup>
          </GridItem>
          <GridItem span={6}>
            <FormGroup label="Cache" fieldId="disk-cache">
              <select
                id="disk-cache"
                value={cache}
                onChange={(e) => setCache(e.target.value)}
                style={{ width: '100%', padding: '0.375rem 0.75rem', border: '1px solid #d2d2d2', borderRadius: 4 }}
              >
                <option value="">None</option>
                <option value="directsync">Direct sync</option>
                <option value="writethrough">Write through</option>
                <option value="writeback">Write back</option>
                <option value="unsafe">Unsafe</option>
              </select>
            </FormGroup>
          </GridItem>
        </Grid>
        <Checkbox id="disk-ssd" label="SSD emulation" isChecked={ssd} onChange={(_evt, checked) => setSsd(checked)} />
        <Checkbox id="disk-discard" label="Discard" isChecked={discard} onChange={(_evt, checked) => setDiscard(checked)} />
        <p style={{ fontSize: '0.8rem', color: '#6c737a' }}>
          Device ID will be: <code>{getNextDeviceId(bus)}</code>
        </p>
        {error && <Alert variant="danger" isInline title={error} />}
        <ActionGroup>
          <Button variant="primary" type="submit" isLoading={updateConfig.isPending} isDisabled={updateConfig.isPending}>Add Disk</Button>
          <Button variant="link" onClick={onClose}>Cancel</Button>
        </ActionGroup>
      </Form>
    </PfModal>
  );
}

// ─── Add Net Modal ─────────────────────────────────────────────────────────

function AddNetModal({
  open,
  onClose,
  existingNets,
  clusterId,
  vmid,
  node,
}: {
  open: boolean;
  onClose: () => void;
  existingNets: VmNet[];
  clusterId: string;
  vmid: number;
  node: string;
}) {
  const updateConfig = useUpdateVmConfig();
  const { data: clusterNetworks } = useClusterNetworks(clusterId);
  const bridges = (clusterNetworks ?? [])
    .filter((n) => n.node === node)
    .flatMap((n) => n.interfaces)
    .filter((iface) => iface.type === 'bridge' && iface.active);
  const [model, setModel] = useState<typeof NET_MODELS[number]>('virtio');
  const [bridge, setBridge] = useState('');
  const [tag, setTag] = useState('');
  const [firewall, setFirewall] = useState(true);
  const [rate, setRate] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!bridge && bridges.length > 0) {
      setBridge(bridges[0].name);
    }
  }, [bridges, bridge]);

  const nextId = `net${existingNets.length}`;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const tagNum = tag !== '' ? parseInt(tag, 10) : null;
    const rateNum = rate !== '' ? parseFloat(rate) : null;
    const valueString = `${model},bridge=${bridge}${tagNum != null ? `,tag=${tagNum}` : ''}${firewall ? ',firewall=1' : ''}${rateNum != null ? `,rate=${rateNum}` : ''}`;
    try {
      await updateConfig.mutateAsync({
        clusterId,
        vmid,
        config: { [nextId]: valueString } as VmConfigPatch,
      });
      onClose();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <PfModal open={open} onClose={onClose} title="Add Network Interface">
      <Form onSubmit={handleSubmit}>
        <FormGroup label="Model" fieldId="addnet-model" isRequired>
          <select
            id="addnet-model"
            value={model}
            onChange={(e) => setModel(e.target.value as typeof NET_MODELS[number])}
            style={{ width: '100%', padding: '0.375rem 0.75rem', border: '1px solid #d2d2d2', borderRadius: 4 }}
          >
            {NET_MODELS.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </FormGroup>
        <FormGroup label="Bridge" fieldId="addnet-bridge" isRequired>
          <select
            id="addnet-bridge"
            value={bridge}
            onChange={(e) => setBridge(e.target.value)}
            style={{ width: '100%', padding: '0.375rem 0.75rem', border: '1px solid #d2d2d2', borderRadius: 4 }}
          >
            {bridges.length === 0 && <option value="">No bridge available</option>}
            {bridges.map((b) => (
              <option key={b.name} value={b.name}>
                {b.name}{b.address ? ` — ${b.address}` : ''}
              </option>
            ))}
          </select>
        </FormGroup>
        <FormGroup label="VLAN Tag" fieldId="addnet-tag">
          <TextInput id="addnet-tag" type="number" value={tag} onChange={(_evt, val) => setTag(val)} placeholder="Optional" />
        </FormGroup>
        <Checkbox
          id="addnet-firewall"
          label="Enable firewall"
          isChecked={firewall}
          onChange={(_evt, checked) => setFirewall(checked)}
        />
        <FormGroup label="Rate limit (MB/s)" fieldId="addnet-rate">
          <TextInput id="addnet-rate" type="number" value={rate} onChange={(_evt, val) => setRate(val)} placeholder="Optional" />
        </FormGroup>
        <p style={{ fontSize: '0.8rem', color: '#6c737a' }}>
          Device ID will be: <code>{nextId}</code>
        </p>
        {error && <Alert variant="danger" isInline title={error} />}
        <ActionGroup>
          <Button variant="primary" type="submit" isLoading={updateConfig.isPending} isDisabled={updateConfig.isPending}>Add NIC</Button>
          <Button variant="link" onClick={onClose}>Cancel</Button>
        </ActionGroup>
      </Form>
    </PfModal>
  );
}

// ─── Add CDROM Modal ───────────────────────────────────────────────────────

const IDE_DEVICES = ['ide0', 'ide1', 'ide2', 'ide3'] as const;

function AddCdromModal({
  open,
  onClose,
  existingCdroms,
  clusterId,
  vmid,
}: {
  open: boolean;
  onClose: () => void;
  existingCdroms: VmCdrom[];
  clusterId: string;
  vmid: number;
}) {
  const updateConfig = useUpdateVmConfig();
  const existingIds = existingCdroms.map((c) => c.id);
  const availableDevices = IDE_DEVICES.filter((d) => !existingIds.includes(d));
  const [device, setDevice] = useState(availableDevices[0] ?? 'ide0');
  const [isEmpty, setIsEmpty] = useState(true);
  const [file, setFile] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const value = `${isEmpty ? 'none' : file},media=cdrom`;
    try {
      await updateConfig.mutateAsync({
        clusterId,
        vmid,
        config: { [device]: value } as VmConfigPatch,
      });
      onClose();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  if (availableDevices.length === 0) {
    return (
      <PfModal open={open} onClose={onClose} title="Add CD-ROM">
        <Alert variant="warning" isInline title="No available IDE slots (ide0–ide3 are all in use)." />
        <ActionGroup>
          <Button variant="link" onClick={onClose}>Close</Button>
        </ActionGroup>
      </PfModal>
    );
  }

  return (
    <PfModal open={open} onClose={onClose} title="Add CD-ROM">
      <Form onSubmit={handleSubmit}>
        <FormGroup label="Device" fieldId="addcdrom-device" isRequired>
          <select
            id="addcdrom-device"
            value={device}
            onChange={(e) => setDevice(e.target.value as typeof IDE_DEVICES[number])}
            style={{ width: '100%', padding: '0.375rem 0.75rem', border: '1px solid #d2d2d2', borderRadius: 4 }}
          >
            {availableDevices.map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
        </FormGroup>
        <FormGroup label="Media" fieldId="addcdrom-type" isRequired>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
              <input type="radio" checked={isEmpty} onChange={() => setIsEmpty(true)} /> Empty
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
              <input type="radio" checked={!isEmpty} onChange={() => setIsEmpty(false)} /> ISO file
            </label>
          </div>
        </FormGroup>
        {!isEmpty && (
          <FormGroup label="ISO file path" fieldId="addcdrom-file" isRequired>
            <TextInput
              id="addcdrom-file"
              value={file}
              onChange={(_evt, val) => setFile(val)}
              placeholder="e.g. local:iso/Rocky.iso"
            />
          </FormGroup>
        )}
        {error && <Alert variant="danger" isInline title={error} />}
        <ActionGroup>
          <Button variant="primary" type="submit" isLoading={updateConfig.isPending} isDisabled={updateConfig.isPending}>Add CD-ROM</Button>
          <Button variant="link" onClick={onClose}>Cancel</Button>
        </ActionGroup>
      </Form>
    </PfModal>
  );
}

// ─── Options Edit Modal ────────────────────────────────────────────────────

const OS_TYPES = [
  { value: 'other', label: 'Other' },
  { value: 'l26', label: 'Linux 5.x - 2.6 Kernel' },
  { value: 'l24', label: 'Linux 2.4 Kernel' },
  { value: 'win11', label: 'Windows 11/2022/2025' },
  { value: 'win10', label: 'Windows 10/2016/2019' },
  { value: 'win8', label: 'Windows 8.x/2012/2012r2' },
  { value: 'win7', label: 'Windows 7/2008r2' },
  { value: 'wxp', label: 'Windows XP/2003' },
  { value: 'solaris', label: 'Solaris/OpenSolaris/OpenIndiania' },
];

function EditOptionsModal({
  open,
  onClose,
  currentOnboot,
  currentProtection,
  currentOstype,
  currentBootdisk,
  clusterId,
  vmid,
}: {
  open: boolean;
  onClose: () => void;
  currentOnboot: boolean;
  currentProtection: boolean;
  currentOstype: string;
  currentBootdisk: string;
  clusterId: string;
  vmid: number;
}) {
  const updateConfig = useUpdateVmConfig();
  const { register, handleSubmit, watch, setValue } = useForm<z.infer<typeof optionsSchema>>({
    resolver: zodResolver(optionsSchema),
    defaultValues: {
      onboot: currentOnboot,
      protection: currentProtection,
      ostype: currentOstype,
      bootdisk: currentBootdisk,
    },
  });

  const onbootVal = watch('onboot');
  const protectionVal = watch('protection');

  const onSubmit = async (data: z.infer<typeof optionsSchema>) => {
    const patch: VmConfigPatch = {
      onboot: data.onboot ? 1 : 0,
      protection: data.protection ? 1 : 0,
      ostype: data.ostype,
      bootdisk: data.bootdisk,
    };
    await updateConfig.mutateAsync({ clusterId, vmid, config: patch });
    onClose();
  };

  return (
    <PfModal open={open} onClose={onClose} title="Edit Options" variant={ModalVariant.medium}>
      <Form onSubmit={handleSubmit(onSubmit)}>
        <FormGroup label="OS Type" fieldId="ostype">
          <select id="ostype" {...register('ostype')} style={{ width: '100%', padding: '0.375rem 0.75rem', border: '1px solid #d2d2d2', borderRadius: 4 }}>
            {OS_TYPES.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </FormGroup>
        <FormGroup label="Boot Disk" fieldId="bootdisk">
          <TextInput id="bootdisk" {...register('bootdisk')} />
        </FormGroup>
        <Checkbox
          id="onboot"
          label="Start at boot"
          isChecked={onbootVal}
          onChange={(_evt, checked) => setValue('onboot', checked)}
        />
        <Checkbox
          id="protection"
          label="Enable protection"
          isChecked={protectionVal}
          onChange={(_evt, checked) => setValue('protection', checked)}
        />
        {updateConfig.error && (
          <Alert variant="danger" isInline title={(updateConfig.error as Error).message} />
        )}
        <ActionGroup>
          <Button variant="primary" type="submit" isLoading={updateConfig.isPending} isDisabled={updateConfig.isPending}>Save</Button>
          <Button variant="link" onClick={onClose}>Cancel</Button>
        </ActionGroup>
      </Form>
    </PfModal>
  );
}

// ─── Summary Tab ──────────────────────────────────────────────────────────

function formatBytes(val: number): string {
  if (val >= 1024 * 1024) return `${(val / 1024 / 1024).toFixed(1)} MB/s`;
  if (val >= 1024) return `${(val / 1024).toFixed(0)} KB/s`;
  return `${val.toFixed(0)} B/s`;
}

const cardStyle: React.CSSProperties = {
  background: '#fff',
  border: '1px solid #d2d2d2',
  borderRadius: 4,
  padding: 16,
};

function SummaryTab({ clusterId, vmid }: { clusterId: string; vmid: number }) {
  const [timeframe, setTimeframe] = useState<'hour' | 'day' | 'week'>('hour');
  const { data: vm } = useVmDetail(clusterId, vmid);
  const { data: rrdRaw } = useVmRrdData(clusterId, vmid, timeframe);

  if (!vm) return <Spinner size="md" />;

  const rrdData: VmRrdPoint[] = (rrdRaw ?? []).filter(
    (p): p is VmRrdPoint => p != null && typeof p.time === 'number',
  );

  const { config } = vm;
  const bootDisk = (config as Record<string, unknown>).bootdisk as string | undefined;

  const formatTime = (t: number) => {
    const d = new Date(t * 1000);
    if (timeframe === 'hour') {
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
    if (timeframe === 'day') {
      return d.toLocaleString([], { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    }
    // week
    return d.toLocaleString([], { weekday: 'short', month: '2-digit', day: '2-digit', hour: '2-digit' });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* ── Top two-column grid ── */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
        {/* Left: VM details */}
        <div style={cardStyle}>
          <div style={{ fontWeight: 600, marginBottom: 12 }}>Details</div>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
            <tbody>
              {(
                [
                  ['Name', vm.name],
                  ['Status', <span style={{ textTransform: 'capitalize' }}>{vm.status}</span>],
                  ['Node', vm.node],
                  ['VMID', vm.vmid],
                  ['Type', <span style={{ textTransform: 'capitalize' }}>{vm.type}</span>],
                  ['Uptime', formatUptime(vm.uptime)],
                  ['CPU Cores', vm.cpu.total],
                  ['Memory', `${formatMemory(vm.memory.usedMB)} / ${formatMemory(vm.memory.totalMB)}`],
                  ['Boot Disk', bootDisk ?? '—'],
                ] as [string, React.ReactNode][]
              ).map(([label, value]) => (
                <tr key={label} style={{ borderBottom: '1px solid #f0f0f0' }}>
                  <td style={{ padding: '5px 8px 5px 0', color: '#6c737a', whiteSpace: 'nowrap', width: 120 }}>{label}</td>
                  <td style={{ padding: '5px 0' }}>{value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Right: Network + Disks */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Network Interfaces */}
          <div style={cardStyle}>
            <div style={{ fontWeight: 600, marginBottom: 10 }}>Network Interfaces</div>
            {config.net.length === 0 ? (
              <div style={{ fontSize: '0.875rem', color: '#6c737a' }}>No network interfaces</div>
            ) : (
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
                <thead>
                  <tr>
                    <th style={{ textAlign: 'left', padding: '4px 8px 4px 0', color: '#6c737a', fontWeight: 500 }}>ID</th>
                    <th style={{ textAlign: 'left', padding: '4px 8px 4px 0', color: '#6c737a', fontWeight: 500 }}>Model</th>
                    <th style={{ textAlign: 'left', padding: '4px 0', color: '#6c737a', fontWeight: 500 }}>Bridge</th>
                  </tr>
                </thead>
                <tbody>
                  {config.net.map((net: VmNet) => (
                    <tr key={net.id} style={{ borderTop: '1px solid #f0f0f0' }}>
                      <td style={{ padding: '4px 8px 4px 0' }}>{net.id}</td>
                      <td style={{ padding: '4px 8px 4px 0', textTransform: 'capitalize' }}>{net.model}</td>
                      <td style={{ padding: '4px 0' }}>{net.bridge}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {/* Disks */}
          <div style={cardStyle}>
            <div style={{ fontWeight: 600, marginBottom: 10 }}>Disks</div>
            {config.disks.length === 0 ? (
              <div style={{ fontSize: '0.875rem', color: '#6c737a' }}>No disks</div>
            ) : (
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
                <thead>
                  <tr>
                    <th style={{ textAlign: 'left', padding: '4px 8px 4px 0', color: '#6c737a', fontWeight: 500 }}>ID</th>
                    <th style={{ textAlign: 'left', padding: '4px 8px 4px 0', color: '#6c737a', fontWeight: 500 }}>Storage</th>
                    <th style={{ textAlign: 'left', padding: '4px 0', color: '#6c737a', fontWeight: 500 }}>Size</th>
                  </tr>
                </thead>
                <tbody>
                  {config.disks.map((disk: VmDisk) => (
                    <tr key={disk.id} style={{ borderTop: '1px solid #f0f0f0' }}>
                      <td style={{ padding: '4px 8px 4px 0' }}>{disk.id}</td>
                      <td style={{ padding: '4px 8px 4px 0' }}>{disk.storage}</td>
                      <td style={{ padding: '4px 0' }}>{disk.size}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>

      {/* ── Charts section ── */}
      <div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
          <div style={{ fontWeight: 600 }}>Metrics</div>
          <div style={{ display: 'flex', gap: 4 }}>
            {(['hour', 'day', 'week'] as const).map((tf) => (
              <button
                key={tf}
                onClick={() => setTimeframe(tf)}
                style={{
                  padding: '2px 10px',
                  fontSize: '0.75rem',
                  border: '1px solid #d2d2d2',
                  borderRadius: 3,
                  background: timeframe === tf ? '#0066cc' : '#fff',
                  color: timeframe === tf ? '#fff' : '#333',
                  cursor: 'pointer',
                }}
              >
                {tf}
              </button>
            ))}
          </div>
        </div>

        {rrdData.length === 0 ? (
          <div style={{ color: '#6c737a', fontSize: '0.875rem', padding: '12px 0' }}>No metrics data</div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16 }}>
            {/* CPU Usage */}
            <div style={cardStyle}>
              <div style={{ fontWeight: 600, marginBottom: 8, fontSize: '0.875rem' }}>CPU Usage</div>
              <ResponsiveContainer width="100%" height={140}>
                <AreaChart data={rrdData}>
                  <XAxis dataKey="time" tickFormatter={formatTime} tick={{ fontSize: 10 }} />
                  <YAxis domain={[0, 100]} tickFormatter={(v: number) => `${v}%`} tick={{ fontSize: 10 }} width={36} />
                  <Tooltip
                    formatter={(value: number) => [`${(value).toFixed(1)}%`, 'CPU']}
                    labelFormatter={(label: number) => formatTime(label)}
                  />
                  <Area
                    type="monotone"
                    dataKey={(p: VmRrdPoint) => p.cpu != null ? p.cpu * 100 : undefined}
                    name="CPU"
                    stroke="#0066cc"
                    fill="#c7dbf0"
                    isAnimationActive={false}
                    connectNulls
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>

            {/* Memory */}
            <div style={cardStyle}>
              <div style={{ fontWeight: 600, marginBottom: 8, fontSize: '0.875rem' }}>Memory</div>
              <ResponsiveContainer width="100%" height={140}>
                <AreaChart data={rrdData}>
                  <XAxis dataKey="time" tickFormatter={formatTime} tick={{ fontSize: 10 }} />
                  <YAxis
                    tickFormatter={(v: number) => `${(v / 1024 / 1024 / 1024).toFixed(1)}G`}
                    tick={{ fontSize: 10 }}
                    width={40}
                  />
                  <Tooltip
                    formatter={(value: number, name: string) => [
                      `${(value / 1024 / 1024 / 1024).toFixed(2)} GiB`,
                      name,
                    ]}
                    labelFormatter={(label: number) => formatTime(label)}
                  />
                  <Area
                    type="monotone"
                    dataKey="maxmem"
                    name="Total"
                    stroke="#b0b0b0"
                    fill="#e8e8e8"
                    isAnimationActive={false}
                    connectNulls
                  />
                  <Area
                    type="monotone"
                    dataKey="mem"
                    name="Used"
                    stroke="#0066cc"
                    fill="#c7dbf0"
                    isAnimationActive={false}
                    connectNulls
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>

            {/* Network I/O */}
            <div style={cardStyle}>
              <div style={{ fontWeight: 600, marginBottom: 8, fontSize: '0.875rem' }}>Network I/O</div>
              <ResponsiveContainer width="100%" height={140}>
                <LineChart data={rrdData}>
                  <XAxis dataKey="time" tickFormatter={formatTime} tick={{ fontSize: 10 }} />
                  <YAxis tickFormatter={(v: number) => formatBytes(v)} tick={{ fontSize: 10 }} width={60} />
                  <Tooltip
                    formatter={(value: number, name: string) => [formatBytes(value), name]}
                    labelFormatter={(label: number) => formatTime(label)}
                  />
                  <Line
                    type="monotone"
                    dataKey="netin"
                    name="In"
                    stroke="#0066cc"
                    dot={false}
                    isAnimationActive={false}
                    connectNulls
                  />
                  <Line
                    type="monotone"
                    dataKey="netout"
                    name="Out"
                    stroke="#3e8635"
                    dot={false}
                    isAnimationActive={false}
                    connectNulls
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>

            {/* Disk I/O */}
            <div style={cardStyle}>
              <div style={{ fontWeight: 600, marginBottom: 8, fontSize: '0.875rem' }}>Disk I/O</div>
              <ResponsiveContainer width="100%" height={140}>
                <LineChart data={rrdData}>
                  <XAxis dataKey="time" tickFormatter={formatTime} tick={{ fontSize: 10 }} />
                  <YAxis tickFormatter={(v: number) => formatBytes(v)} tick={{ fontSize: 10 }} width={60} />
                  <Tooltip
                    formatter={(value: number, name: string) => [formatBytes(value), name]}
                    labelFormatter={(label: number) => formatTime(label)}
                  />
                  <Line
                    type="monotone"
                    dataKey="diskread"
                    name="Read"
                    stroke="#0066cc"
                    dot={false}
                    isAnimationActive={false}
                    connectNulls
                  />
                  <Line
                    type="monotone"
                    dataKey="diskwrite"
                    name="Write"
                    stroke="#c46100"
                    dot={false}
                    isAnimationActive={false}
                    connectNulls
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Hardware Tab ─────────────────────────────────────────────────────────

interface HwProp {
  label: string;
  value: string | number;
}

interface HwSectionProps {
  title: string;
  onEdit: () => void;
  props: HwProp[];
  last?: boolean;
}

function HwSection({ title, onEdit, props, last }: HwSectionProps) {
  return (
    <div style={{ borderBottom: last ? 'none' : '1px solid #ebebeb' }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '10px 20px 8px',
        }}
      >
        <span style={{ fontSize: '0.72rem', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#6a6e73' }}>
          {title}
        </span>
        <Button
          variant="link"
          isInline
          onClick={onEdit}
          style={{ fontSize: '0.8rem' }}
        >
          Edit
        </Button>
      </div>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
          gap: 0,
          padding: '0 20px 12px',
        }}
      >
        {props.map(({ label, value }) => (
          <div key={label} style={{ padding: '4px 0 4px' }}>
            <div style={{ fontSize: '0.72rem', color: '#8a8d90', marginBottom: 2 }}>{label}</div>
            <div style={{ fontSize: '0.875rem', fontWeight: 500, color: '#151515' }}>{value}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function HardwareTab({ clusterId, vmid }: { clusterId: string; vmid: number }) {
  const { data: vm } = useVmDetail(clusterId, vmid);
  const [editMemory, setEditMemory] = useState(false);
  const [editProcessors, setEditProcessors] = useState(false);
  const [editBios, setEditBios] = useState(false);

  if (!vm) return <Spinner size="md" />;

  const { config } = vm;

  return (
    <>
      <div
        style={{
          background: '#fff',
          border: '1px solid #d2d2d2',
          borderRadius: 8,
          overflow: 'hidden',
          maxWidth: 860,
        }}
      >
        <HwSection
          title="Processors"
          onEdit={() => setEditProcessors(true)}
          props={[
            { label: 'Sockets', value: config.sockets },
            { label: 'Cores per socket', value: config.cores },
            { label: 'vCPUs (total)', value: config.sockets * config.cores },
            { label: 'CPU Type', value: config.cpu },
          ]}
        />
        <HwSection
          title="Memory"
          onEdit={() => setEditMemory(true)}
          props={[
            { label: 'Allocated', value: formatMemory(config.memory) },
          ]}
        />
        <HwSection
          title="BIOS / Machine"
          onEdit={() => setEditBios(true)}
          last
          props={[
            { label: 'BIOS', value: biosLabel(config.bios) },
            { label: 'Machine', value: machineLabel(config.machine) },
            { label: 'Display', value: vgaLabel(config.vga) },
            { label: 'SCSI Controller', value: scsiLabel(config.scsihw) },
          ]}
        />
      </div>

      <EditMemoryModal
        open={editMemory}
        onClose={() => setEditMemory(false)}
        currentMB={config.memory}
        clusterId={clusterId}
        vmid={vmid}
      />
      <EditProcessorsModal
        open={editProcessors}
        onClose={() => setEditProcessors(false)}
        currentSockets={config.sockets}
        currentCores={config.cores}
        currentCpu={config.cpu}
        clusterId={clusterId}
        vmid={vmid}
      />
      <EditBiosModal
        open={editBios}
        onClose={() => setEditBios(false)}
        currentBios={config.bios}
        clusterId={clusterId}
        vmid={vmid}
      />
    </>
  );
}

// ─── Network Tab ──────────────────────────────────────────────────────────

function NetworkTab({ clusterId, vmid }: { clusterId: string; vmid: number }) {
  const { data: vm } = useVmDetail(clusterId, vmid);
  const updateConfig = useUpdateVmConfig();
  const [editNet, setEditNet] = useState<VmNet | null>(null);
  const [addNet, setAddNet] = useState(false);
  const [deleteDevice, setDeleteDevice] = useState<string | null>(null);

  if (!vm) return <Spinner size="md" />;

  const { config, node } = vm;

  const handleDeleteDevice = async () => {
    if (!deleteDevice) return;
    await updateConfig.mutateAsync({ clusterId, vmid, config: { delete: deleteDevice } });
    setDeleteDevice(null);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      {/* Network interfaces */}
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
          <strong>Network</strong>
          <Button variant="link" isInline onClick={() => setAddNet(true)}>+ Add NIC</Button>
        </div>
        {config.net.length > 0 && (
          <Table aria-label="Network table" variant="compact">
            <Thead>
              <Tr>
                <Th>ID</Th>
                <Th>Model</Th>
                <Th>Bridge</Th>
                <Th>MAC</Th>
                <Th>VLAN Tag</Th>
                <Th>Rate</Th>
                <Th>Actions</Th>
              </Tr>
            </Thead>
            <Tbody>
              {config.net.map((net: VmNet) => (
                <Tr key={net.id}>
                  <Td><code>{net.id}</code></Td>
                  <Td>{net.model}</Td>
                  <Td>{net.bridge}</Td>
                  <Td><code style={{ fontSize: '0.8rem' }}>{net.mac}</code></Td>
                  <Td>{net.tag ?? '—'}</Td>
                  <Td>{net.rate != null ? `${net.rate} MB/s` : '—'}</Td>
                  <Td>
                    <Button variant="link" isInline onClick={() => setEditNet(net)}>
                      Edit
                    </Button>
                    {' '}
                    <Button
                      variant="link"
                      isInline
                      style={{ color: '#c9190b' }}
                      onClick={() => setDeleteDevice(net.id)}
                    >
                      Delete
                    </Button>
                  </Td>
                </Tr>
              ))}
            </Tbody>
          </Table>
        )}
      </div>

      {/* Modals */}
      {editNet && (
        <EditNetModal
          open={!!editNet}
          onClose={() => setEditNet(null)}
          net={editNet}
          clusterId={clusterId}
          vmid={vmid}
        />
      )}
      <AddNetModal
        open={addNet}
        onClose={() => setAddNet(false)}
        existingNets={config.net}
        clusterId={clusterId}
        vmid={vmid}
        node={node}
      />
      <ConfirmDialog
        open={!!deleteDevice}
        onOpenChange={(o) => !o && setDeleteDevice(null)}
        title={`Delete device "${deleteDevice}"?`}
        description={`This will permanently remove ${deleteDevice} from the VM configuration. This action cannot be undone.`}
        confirmLabel="Delete"
        variant="destructive"
        onConfirm={() => void handleDeleteDevice()}
      />
    </div>
  );
}

// ─── Disks Tab ────────────────────────────────────────────────────────────

function DisksTab({ clusterId, vmid }: { clusterId: string; vmid: number }) {
  const { data: vm } = useVmDetail(clusterId, vmid);
  const updateConfig = useUpdateVmConfig();
  const [resizeDiskId, setResizeDiskId] = useState<string | null>(null);
  const [editCdrom, setEditCdrom] = useState<VmCdrom | null>(null);
  const [addDisk, setAddDisk] = useState(false);
  const [addCdrom, setAddCdrom] = useState(false);
  const [deleteDevice, setDeleteDevice] = useState<string | null>(null);

  if (!vm) return <Spinner size="md" />;

  const { config, node } = vm;

  const handleDeleteDevice = async () => {
    if (!deleteDevice) return;
    await updateConfig.mutateAsync({ clusterId, vmid, config: { delete: deleteDevice } });
    setDeleteDevice(null);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      {/* Disks */}
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
          <strong>Disks</strong>
          <Button variant="link" isInline onClick={() => setAddDisk(true)}>+ Add Disk</Button>
        </div>
        {config.disks.length > 0 && (
          <Table aria-label="Disks table" variant="compact">
            <Thead>
              <Tr>
                <Th>ID</Th>
                <Th>Storage</Th>
                <Th>Size</Th>
                <Th>Type</Th>
                <Th>Cache</Th>
                <Th>Actions</Th>
              </Tr>
            </Thead>
            <Tbody>
              {[...config.disks].sort((a: VmDisk, b: VmDisk) => a.id.localeCompare(b.id, undefined, { numeric: true })).map((disk: VmDisk) => (
                <Tr key={disk.id}>
                  <Td><code>{disk.id}</code></Td>
                  <Td>{disk.storage}</Td>
                  <Td>{disk.size}</Td>
                  <Td>{disk.type}</Td>
                  <Td>{disk.cache ?? '—'}</Td>
                  <Td>
                    <Button variant="link" isInline onClick={() => setResizeDiskId(disk.id)}>
                      Resize
                    </Button>
                    {' '}
                    <Button
                      variant="link"
                      isInline
                      style={{ color: '#c9190b' }}
                      onClick={() => setDeleteDevice(disk.id)}
                    >
                      Delete
                    </Button>
                  </Td>
                </Tr>
              ))}
            </Tbody>
          </Table>
        )}
      </div>

      {/* CD-ROM drives */}
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
          <strong>CD-ROM</strong>
          <Button variant="link" isInline onClick={() => setAddCdrom(true)}>+ Add CD-ROM</Button>
        </div>
        {config.cdroms.length > 0 && (
          <Table aria-label="CDROM table" variant="compact">
            <Thead>
              <Tr>
                <Th>ID</Th>
                <Th>File</Th>
                <Th>State</Th>
                <Th>Actions</Th>
              </Tr>
            </Thead>
            <Tbody>
              {config.cdroms.map((cdrom: VmCdrom) => (
                <Tr key={cdrom.id}>
                  <Td><code>{cdrom.id}</code></Td>
                  <Td>{cdrom.isEmpty ? '—' : cdrom.file}</Td>
                  <Td>{cdrom.isEmpty ? 'Empty' : 'Loaded'}</Td>
                  <Td>
                    <Button variant="link" isInline onClick={() => setEditCdrom(cdrom)}>
                      Edit
                    </Button>
                    {' '}
                    <Button
                      variant="link"
                      isInline
                      style={{ color: '#c9190b' }}
                      onClick={() => setDeleteDevice(cdrom.id)}
                    >
                      Delete
                    </Button>
                  </Td>
                </Tr>
              ))}
            </Tbody>
          </Table>
        )}
      </div>

      {/* Modals */}
      {resizeDiskId && (
        <ResizeDiskModal
          open={!!resizeDiskId}
          onClose={() => setResizeDiskId(null)}
          diskId={resizeDiskId}
          clusterId={clusterId}
          vmid={vmid}
        />
      )}
      {editCdrom && (
        <EditCdromModal
          open={!!editCdrom}
          onClose={() => setEditCdrom(null)}
          cdrom={editCdrom}
          clusterId={clusterId}
          vmid={vmid}
        />
      )}
      <AddDiskModal
        open={addDisk}
        onClose={() => setAddDisk(false)}
        existingDisks={config.disks}
        clusterId={clusterId}
        vmid={vmid}
        node={node}
      />
      <AddCdromModal
        open={addCdrom}
        onClose={() => setAddCdrom(false)}
        existingCdroms={config.cdroms}
        clusterId={clusterId}
        vmid={vmid}
      />
      <ConfirmDialog
        open={!!deleteDevice}
        onOpenChange={(o) => !o && setDeleteDevice(null)}
        title={`Delete device "${deleteDevice}"?`}
        description={`This will permanently remove ${deleteDevice} from the VM configuration. This action cannot be undone.`}
        confirmLabel="Delete"
        variant="destructive"
        onConfirm={() => void handleDeleteDevice()}
      />
    </div>
  );
}

// ─── Console Tab ──────────────────────────────────────────────────────────

function ConsoleTab({ clusterId, vmid }: { clusterId: string; vmid: number }) {
  const vmConsole = useVmConsole();

  const openConsole = async () => {
    const result = await vmConsole.mutateAsync({ clusterId, vmid });
    const params = new URLSearchParams({
      clusterId,
      vmid: String(vmid),
      node: result.node,
      type: result.vmType,
      port: String(result.port),
      ticket: result.ticket,
    });
    window.open(`/novnc/vnc.html?${params.toString()}`, '_blank', 'noopener,noreferrer');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', padding: '1rem 0' }}>
      <p style={{ color: '#6c737a', fontSize: '0.9rem' }}>
        Opens a VNC console session in a new browser tab.
      </p>
      <div>
        <Button
          variant="primary"
          onClick={openConsole}
          isLoading={vmConsole.isPending}
          isDisabled={vmConsole.isPending}
        >
          Open Console
        </Button>
      </div>
      {vmConsole.error && (
        <Alert variant="danger" isInline title={(vmConsole.error as Error).message} />
      )}
    </div>
  );
}

// ─── Options Tab ──────────────────────────────────────────────────────────

function OptionsTab({ clusterId, vmid }: { clusterId: string; vmid: number }) {
  const { data: vm } = useVmDetail(clusterId, vmid);
  const [editOptions, setEditOptions] = useState(false);

  if (!vm) return <Spinner size="md" />;

  const { config } = vm;

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
        <strong>VM Options</strong>
        <Button variant="link" isInline onClick={() => setEditOptions(true)}>Edit</Button>
      </div>
      <DescriptionList isHorizontal>
        <DescriptionListGroup>
          <DescriptionListTerm>OS Type</DescriptionListTerm>
          <DescriptionListDescription>{config.ostype}</DescriptionListDescription>
        </DescriptionListGroup>
        <DescriptionListGroup>
          <DescriptionListTerm>Boot Disk</DescriptionListTerm>
          <DescriptionListDescription>{config.bootdisk}</DescriptionListDescription>
        </DescriptionListGroup>
        <DescriptionListGroup>
          <DescriptionListTerm>Boot Order</DescriptionListTerm>
          <DescriptionListDescription>{config.boot}</DescriptionListDescription>
        </DescriptionListGroup>
        <DescriptionListGroup>
          <DescriptionListTerm>Start at Boot</DescriptionListTerm>
          <DescriptionListDescription>{config.onboot ? 'Yes' : 'No'}</DescriptionListDescription>
        </DescriptionListGroup>
        <DescriptionListGroup>
          <DescriptionListTerm>Protection</DescriptionListTerm>
          <DescriptionListDescription>{config.protection ? 'Enabled' : 'Disabled'}</DescriptionListDescription>
        </DescriptionListGroup>
      </DescriptionList>

      <EditOptionsModal
        open={editOptions}
        onClose={() => setEditOptions(false)}
        currentOnboot={config.onboot}
        currentProtection={config.protection}
        currentOstype={config.ostype}
        currentBootdisk={config.bootdisk}
        clusterId={clusterId}
        vmid={vmid}
      />
    </div>
  );
}

// ─── VM Actions Dropdown ──────────────────────────────────────────────────

function VmActionsDropdown({
  clusterId,
  vmid,
  vmName,
  vmType,
  vmStatus,
}: {
  clusterId: string;
  vmid: number;
  vmName: string;
  vmType: string;
  vmStatus: string;
}) {
  const vmAction = useVmAction();
  const addTask = useAddTask();
  const [menuOpen, setMenuOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<string | null>(null);

  const availableActions =
    vmStatus === 'running' ? ['stop', 'shutdown', 'reboot', 'snapshot'] : ['start'];

  const executeAction = async (action: string) => {
    try {
      const result = await vmAction.mutateAsync({
        clusterId,
        vmid,
        action: { action: action as 'start' | 'stop' | 'shutdown' | 'reboot' | 'snapshot' },
      });
      addTask({ taskId: result.taskId, label: `${action} ${vmName} (${vmid})`, clusterId });
    } catch {
      // error surfaced via vmAction.error below
    }
    setPendingAction(null);
  };

  const handleAction = (action: string) => {
    setMenuOpen(false);
    if (DESTRUCTIVE_ACTIONS.has(action)) {
      setPendingAction(action);
    } else {
      void executeAction(action);
    }
  };

  return (
    <>
      {vmAction.error && (
        <Alert
          variant="danger"
          isInline
          title={(vmAction.error as Error).message ?? 'Action failed'}
          style={{ marginBottom: 8 }}
        />
      )}
      <Dropdown
        isOpen={menuOpen}
        onOpenChange={setMenuOpen}
        toggle={(toggleRef: React.Ref<MenuToggleElement>) => (
          <MenuToggle
            ref={toggleRef}
            onClick={() => setMenuOpen((o) => !o)}
            isExpanded={menuOpen}
            variant="primary"
          >
            Actions
          </MenuToggle>
        )}
      >
        <DropdownList>
          {availableActions.map((action) => (
            <DropdownItem key={action} onClick={() => handleAction(action)}>
              {ACTION_LABELS[action]}
            </DropdownItem>
          ))}
        </DropdownList>
      </Dropdown>

      <ConfirmDialog
        open={!!pendingAction}
        onOpenChange={(o) => !o && setPendingAction(null)}
        title={`${ACTION_LABELS[pendingAction ?? '']} "${vmName}"?`}
        description={`This will ${pendingAction} the ${vmType}. Confirm to proceed.`}
        confirmLabel={ACTION_LABELS[pendingAction ?? ''] ?? 'Confirm'}
        variant="destructive"
        onConfirm={() => pendingAction && void executeAction(pendingAction)}
      />
    </>
  );
}

// ─── VmView main ──────────────────────────────────────────────────────────

interface Props {
  clusterId: string;
  vmid: number;
  node: string;
  onBack: () => void;
}

export function VmView({ clusterId, vmid, node: _node, onBack }: Props) {
  const { data: vm, isLoading } = useVmDetail(clusterId, vmid);
  const [activeTab, setActiveTab] = useState<number | string>(0);

  if (isLoading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', padding: '4rem' }}>
        <Spinner size="xl" />
      </div>
    );
  }

  if (!vm) {
    return <div>VM not found.</div>;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
        <Button variant="link" isInline onClick={onBack} style={{ padding: 0 }}>
          ← Back
        </Button>
        <Title headingLevel="h1" size="xl">
          {vm.name}
        </Title>
        <Label isCompact color="grey">#{vm.vmid}</Label>
        <Label isCompact color={getStatusColor(vm.status)}>{vm.status}</Label>
        <div style={{ marginLeft: 'auto' }}>
          <VmActionsDropdown
            clusterId={clusterId}
            vmid={vmid}
            vmName={vm.name}
            vmType={vm.type}
            vmStatus={vm.status}
          />
        </div>
      </div>

      <Tabs
        activeKey={activeTab}
        onSelect={(_evt, key) => setActiveTab(key)}
        aria-label="VM detail tabs"
      >
        <Tab eventKey={0} title={<TabTitleText>Summary</TabTitleText>}>
          <div style={{ paddingTop: '1rem' }}>
            <SummaryTab clusterId={clusterId} vmid={vmid} />
          </div>
        </Tab>
        <Tab eventKey={1} title={<TabTitleText>Hardware</TabTitleText>}>
          <div style={{ paddingTop: '1rem' }}>
            <HardwareTab clusterId={clusterId} vmid={vmid} />
          </div>
        </Tab>
        <Tab eventKey={2} title={<TabTitleText>Console</TabTitleText>}>
          <div style={{ paddingTop: '1rem' }}>
            <ConsoleTab clusterId={clusterId} vmid={vmid} />
          </div>
        </Tab>
        <Tab eventKey={3} title={<TabTitleText>Network interfaces</TabTitleText>}>
          <div style={{ paddingTop: '1rem' }}>
            <NetworkTab clusterId={clusterId} vmid={vmid} />
          </div>
        </Tab>
        <Tab eventKey={4} title={<TabTitleText>Disks</TabTitleText>}>
          <div style={{ paddingTop: '1rem' }}>
            <DisksTab clusterId={clusterId} vmid={vmid} />
          </div>
        </Tab>
        <Tab eventKey={5} title={<TabTitleText>Options</TabTitleText>}>
          <div style={{ paddingTop: '1rem' }}>
            <OptionsTab clusterId={clusterId} vmid={vmid} />
          </div>
        </Tab>
        <Tab eventKey={6} title={<TabTitleText>Snapshots</TabTitleText>}>
          <div style={{ paddingTop: '1rem', color: '#6c737a' }}>
            Snapshots coming soon.
          </div>
        </Tab>
      </Tabs>
    </div>
  );
}
