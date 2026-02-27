import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticate, requirePermission } from '../../core/auth/rbac.js';
import { clusterManager } from '../../core/proxmox/cluster-manager.js';
import { enqueue } from '../../core/proxmox/rate-limiter.js';
import { topicManager } from '../../ws/topic-manager.js';
import { logAction } from '../../core/audit/audit-service.js';

interface PveResource {
  id?: string;
  type: string;
  vmid: number;
  name: string;
  node: string;
  status: string;
  cpu: number;
  maxcpu: number;
  mem: number;
  maxmem: number;
  uptime: number;
  pool?: string;
  template?: number;
}

interface PveNodeEntry {
  node: string;
  status: string;
}

const vmActionSchema = z.object({
  action: z.enum(['start', 'stop', 'shutdown', 'reboot', 'migrate', 'snapshot']),
  params: z
    .object({
      targetNode: z.string().optional(),
      snapshotName: z.string().optional(),
    })
    .optional(),
});

// In-memory task store (replace with DB persistence in production)
const taskStore = new Map<string, {
  taskId: string;
  upid: string;
  clusterId: string;
  node: string;
  status: 'running' | 'completed' | 'failed';
  log: string[];
  progress: number;
}>();

const createVmSchema = z.object({
  vmid: z.number().int().min(100).max(999999999),
  name: z.string().min(1).max(64).regex(/^[a-zA-Z][a-zA-Z0-9-]*$/),
  memory: z.number().int().min(16),
  cores: z.number().int().min(1).max(256),
  sockets: z.number().int().min(1).max(4).default(1),
  ostype: z.enum(['l26', 'l24', 'win11', 'win10', 'win8', 'win7', 'solaris', 'other']),
  storage: z.string(),
  diskSizeGB: z.number().int().min(1),
  diskBus: z.enum(['scsi', 'virtio', 'ide', 'sata']).default('scsi'),
  net0Bridge: z.string().default('vmbr0'),
  netModel: z.enum(['virtio', 'e1000', 'rtl8139']).default('virtio'),
  iso: z.string().optional(),
  start: z.boolean().default(false),
});

export async function resourceRoutes(app: FastifyInstance): Promise<void> {
  // GET /clusters/:clusterId/nextid
  app.get(
    '/:clusterId/nextid',
    { preHandler: [authenticate, requirePermission('vms:read')] },
    async (request, reply) => {
      const { clusterId } = request.params as { clusterId: string };
      const result = await enqueue('reads', () =>
        clusterManager.withFailover(clusterId, (client) =>
          client.get<number>('/cluster/nextid'),
        ),
      );
      return reply.send({ data: { vmid: result } });
    },
  );

  // POST /clusters/:clusterId/nodes/:node/vms
  app.post(
    '/:clusterId/nodes/:node/vms',
    { preHandler: [authenticate, requirePermission('vms:action')] },
    async (request, reply) => {
      const { clusterId, node } = request.params as { clusterId: string; node: string };
      const body = createVmSchema.parse(request.body);

      const diskKey = `${body.diskBus}0`;
      const diskVal = `${body.storage}:${body.diskSizeGB}`;

      const proxmoxBody: Record<string, unknown> = {
        vmid: body.vmid,
        name: body.name,
        memory: body.memory,
        cores: body.cores,
        sockets: body.sockets,
        ostype: body.ostype,
        [diskKey]: diskVal,
        net0: `${body.netModel},bridge=${body.net0Bridge}`,
        ide2: body.iso ? `${body.iso},media=cdrom` : 'none,media=cdrom',
        boot: `order=${diskKey};ide2`,
        start: body.start ? 1 : 0,
      };

      if (body.diskBus === 'scsi') {
        proxmoxBody['scsihw'] = 'virtio-scsi-pci';
      }

      const upid = await enqueue('creation', () =>
        clusterManager.withFailover(clusterId, (client) =>
          client.post<string>(`/nodes/${node}/qemu`, proxmoxBody),
        ),
      );

      await logAction({
        userId: request.user.sub,
        username: request.user.username,
        action: 'vm.create',
        resourceType: 'vm',
        clusterId,
        details: { vmid: body.vmid, node, name: body.name },
      });

      const taskId = randomUUID();
      taskStore.set(taskId, { taskId, upid, clusterId, node, status: 'running', log: [], progress: 0 });
      trackTask(taskId, clusterId, node, upid).catch(() => {});

      return reply.status(202).send({ data: { taskId, upid, vmid: body.vmid } });
    },
  );

  // GET /clusters/:clusterId/templates
  app.get(
    '/:clusterId/templates',
    { preHandler: [authenticate, requirePermission('vms:read')] },
    async (request, reply) => {
      const { clusterId } = request.params as { clusterId: string };

      let resources: PveResource[] = await enqueue('reads', () =>
        clusterManager.withFailover(clusterId, (client) =>
          client.get<PveResource[]>('/cluster/resources', { type: 'vm' }),
        ),
      ).catch(() => []);

      // Fallback: single-node Proxmox without cluster — scan nodes
      if (resources.length === 0) {
        const nodes = await enqueue('reads', () =>
          clusterManager.withFailover(clusterId, (client) =>
            client.get<PveNodeEntry[]>('/nodes'),
          ),
        ).catch(() => [] as PveNodeEntry[]);

        const perNode = await Promise.all(
          nodes.filter((n) => n.status === 'online').map(async (n) => {
            const qemus = await enqueue('reads', () =>
              clusterManager.withFailover(clusterId, (c) =>
                c.get<PveResource[]>(`/nodes/${n.node}/qemu`),
              ),
            ).catch(() => [] as PveResource[]);
            return qemus.map((r) => ({ ...r, node: n.node, type: 'qemu' }));
          }),
        );
        resources = perNode.flat();
      }

      const templates = resources
        .filter((r) => r.template === 1 && r.type === 'qemu')
        .map((r) => ({ vmid: r.vmid, name: r.name || `VM ${r.vmid}`, node: r.node }));

      return reply.send({ data: templates });
    },
  );

  // POST /clusters/:clusterId/nodes/:node/qemu/:vmid/clone
  app.post(
    '/:clusterId/nodes/:node/qemu/:vmid/clone',
    { preHandler: [authenticate, requirePermission('vms:action')] },
    async (request, reply) => {
      const { clusterId, node, vmid } = request.params as {
        clusterId: string; node: string; vmid: string;
      };
      const vmidNum = parseInt(vmid, 10);

      const cloneSchema = z.object({
        newid: z.number().int().min(100).max(999999999),
        name: z.string().min(1).max(64).regex(/^[a-zA-Z][a-zA-Z0-9-]*$/),
        full: z.boolean().default(true),
        storage: z.string().optional(),
        target: z.string().optional(),
      });
      const body = cloneSchema.parse(request.body);

      const proxmoxBody: Record<string, unknown> = {
        newid: body.newid,
        name: body.name,
        full: body.full ? 1 : 0,
      };
      if (body.storage) proxmoxBody['storage'] = body.storage;
      if (body.target) proxmoxBody['target'] = body.target;

      const upid = await enqueue('creation', () =>
        clusterManager.withFailover(clusterId, (client) =>
          client.post<string>(`/nodes/${node}/qemu/${vmidNum}/clone`, proxmoxBody),
        ),
      );

      await logAction({
        userId: request.user.sub,
        username: request.user.username,
        action: 'vm.clone',
        resourceType: 'vm',
        clusterId,
        details: { templateVmid: vmidNum, newVmid: body.newid, name: body.name, node, full: body.full },
      });

      const taskId = randomUUID();
      taskStore.set(taskId, { taskId, upid, clusterId, node, status: 'running', log: [], progress: 0 });
      trackTask(taskId, clusterId, node, upid).catch(() => {});

      return reply.status(202).send({ data: { taskId, upid, vmid: body.newid } });
    },
  );

  // GET /clusters/:clusterId/resources
  app.get(
    '/:clusterId/resources',
    { preHandler: [authenticate, requirePermission('vms:read')] },
    async (request, reply) => {
      const { clusterId } = request.params as { clusterId: string };

      let resources: PveResource[] = await enqueue('reads', () =>
        clusterManager.withFailover(clusterId, (client) =>
          client.get<PveResource[]>('/cluster/resources', { type: 'vm' }),
        ),
      ).catch(() => []);

      // Fallback for single-node Proxmox (no cluster configured):
      // /cluster/resources may return empty — query each node directly
      if (resources.length === 0) {
        const nodes = await enqueue('reads', () =>
          clusterManager.withFailover(clusterId, (client) =>
            client.get<PveNodeEntry[]>('/nodes'),
          ),
        ).catch(() => [] as PveNodeEntry[]);

        const perNode = await Promise.all(
          nodes
            .filter((n) => n.status === 'online')
            .map(async (n) => {
              const [qemus, lxcs] = await Promise.all([
                enqueue('reads', () =>
                  clusterManager.withFailover(clusterId, (c) =>
                    c.get<PveResource[]>(`/nodes/${n.node}/qemu`),
                  ),
                ).catch(() => [] as PveResource[]),
                enqueue('reads', () =>
                  clusterManager.withFailover(clusterId, (c) =>
                    c.get<PveResource[]>(`/nodes/${n.node}/lxc`),
                  ),
                ).catch(() => [] as PveResource[]),
              ]);
              return [
                ...qemus.map((r) => ({ ...r, node: n.node, type: 'qemu' })),
                ...lxcs.map((r) => ({ ...r, node: n.node, type: 'lxc' })),
              ];
            }),
        );

        resources = perNode.flat();
      }

      const shaped = resources.map((r) => ({
        id: r.id ?? `${r.type}/${r.vmid}`,
        vmid: r.vmid,
        type: r.type === 'lxc' ? 'container' : 'vm',
        name: r.name,
        node: r.node,
        status: r.status,
        cpu: { usage: r.cpu ?? 0, total: r.maxcpu ?? 0 },
        memory: {
          usedMB: Math.round((r.mem ?? 0) / 1024 / 1024),
          totalMB: Math.round((r.maxmem ?? 0) / 1024 / 1024),
        },
        uptime: r.uptime ?? 0,
      }));

      return reply.send({ data: shaped });
    },
  );

  // POST /clusters/:clusterId/vms/:vmid/action
  app.post(
    '/:clusterId/vms/:vmid/action',
    { preHandler: [authenticate, requirePermission('vms:action')] },
    async (request, reply) => {
      const { clusterId, vmid } = request.params as { clusterId: string; vmid: string };
      const body = vmActionSchema.parse(request.body);
      const vmidNum = parseInt(vmid, 10);

      // Determine node for the VM
      const resources = await enqueue('reads', () =>
        clusterManager.withFailover(clusterId, (client) =>
          client.get<PveResource[]>('/cluster/resources', { type: 'vm' }),
        ),
      );
      const resource = resources.find((r) => r.vmid === vmidNum);
      if (!resource) {
        return reply.status(404).send({ error: { code: 'NOT_FOUND', message: `VM ${vmid} not found` } });
      }

      const node = resource.node;
      const vmType = resource.type === 'lxc' ? 'lxc' : 'qemu';

      let upid: string;

      if (body.action === 'migrate') {
        const targetNode = body.params?.targetNode;
        if (!targetNode) return reply.status(400).send({ error: { code: 'VALIDATION_ERROR', message: 'targetNode required for migrate' } });
        upid = await enqueue('migration', () =>
          clusterManager.withFailover(clusterId, (client) =>
            client.post<string>(`/nodes/${node}/${vmType}/${vmidNum}/migrate`, { target: targetNode, online: 1 }),
          ),
        );
      } else if (body.action === 'snapshot') {
        const snapname = body.params?.snapshotName ?? `snap-${Date.now()}`;
        upid = await enqueue('creation', () =>
          clusterManager.withFailover(clusterId, (client) =>
            client.post<string>(`/nodes/${node}/${vmType}/${vmidNum}/snapshot`, { snapname }),
          ),
        );
      } else {
        const actionMap: Record<string, string> = {
          start: 'start', stop: 'stop', shutdown: 'shutdown', reboot: 'reboot',
        };
        upid = await enqueue('lifecycle', () =>
          clusterManager.withFailover(clusterId, (client) =>
            client.post<string>(`/nodes/${node}/${vmType}/${vmidNum}/status/${actionMap[body.action]}`, {}),
          ),
        );
      }

      const taskId = randomUUID();
      taskStore.set(taskId, { taskId, upid, clusterId, node, status: 'running', log: [], progress: 0 });

      // Async task tracking
      trackTask(taskId, clusterId, node, upid).catch(() => {});

      await logAction({
        userId: request.user.sub,
        username: request.user.username,
        action: `vm.${body.action}`,
        resourceType: 'vm',
        clusterId,
        details: { vmid: vmidNum, node, action: body.action },
      });

      return reply.status(202).send({ data: { taskId, upid, status: 'running' } });
    },
  );

  // ─── VM Detail helpers ────────────────────────────────────────────────────

  async function findVmLocation(
    clusterId: string,
    vmidNum: number,
  ): Promise<{ node: string; vmType: 'qemu' | 'lxc' }> {
    // First try cluster resources endpoint
    const resources = await enqueue('reads', () =>
      clusterManager.withFailover(clusterId, (client) =>
        client.get<PveResource[]>('/cluster/resources', { type: 'vm' }),
      ),
    ).catch(() => [] as PveResource[]);

    const found = resources.find((r) => r.vmid === vmidNum);
    if (found) {
      return { node: found.node, vmType: found.type === 'lxc' ? 'lxc' : 'qemu' };
    }

    // Fallback: iterate nodes
    const nodes = await enqueue('reads', () =>
      clusterManager.withFailover(clusterId, (client) =>
        client.get<PveNodeEntry[]>('/nodes'),
      ),
    ).catch(() => [] as PveNodeEntry[]);

    for (const n of nodes.filter((nd) => nd.status === 'online')) {
      const [qemus, lxcs] = await Promise.all([
        enqueue('reads', () =>
          clusterManager.withFailover(clusterId, (c) =>
            c.get<PveResource[]>(`/nodes/${n.node}/qemu`),
          ),
        ).catch(() => [] as PveResource[]),
        enqueue('reads', () =>
          clusterManager.withFailover(clusterId, (c) =>
            c.get<PveResource[]>(`/nodes/${n.node}/lxc`),
          ),
        ).catch(() => [] as PveResource[]),
      ]);

      if (qemus.find((r) => r.vmid === vmidNum)) {
        return { node: n.node, vmType: 'qemu' };
      }
      if (lxcs.find((r) => r.vmid === vmidNum)) {
        return { node: n.node, vmType: 'lxc' };
      }
    }

    throw new Error(`VM ${vmidNum} not found`);
  }

  interface PveQemuStatus {
    status: string;
    cpu: number;
    cpus: number;
    mem: number;
    maxmem: number;
    uptime: number;
    name?: string;
  }

  interface PveQemuConfig {
    cores?: number;
    sockets?: number;
    memory?: number;
    [key: string]: unknown;
  }

  function parseQemuConfig(cfg: PveQemuConfig) {
    const netPattern = /^net(\d+)$/;
    const diskPattern = /^(scsi|virtio|sata)(\d+)$/;
    const idePattern = /^ide(\d+)$/;

    const nets: {
      id: string;
      model: string;
      bridge: string;
      mac: string;
      firewall?: boolean;
      tag?: number;
      rate?: number;
    }[] = [];

    const disks: {
      id: string;
      storage: string;
      size: string;
      type: string;
      cache?: string;
      iothread?: boolean;
      ssd?: boolean;
      backup?: boolean;
      discard?: boolean;
    }[] = [];

    const cdroms: {
      id: string;
      file: string;
      isEmpty: boolean;
    }[] = [];

    // Raw config object with known scalar keys
    const raw = {
      memory: (cfg.memory as number | undefined),
      cores: (cfg.cores as number | undefined),
      sockets: (cfg.sockets as number | undefined),
      cpu: (cfg.cpu as string | undefined),
      bios: (cfg.bios as string | undefined),
      machine: (cfg.machine as string | undefined),
      vga: (cfg.vga as string | undefined),
      scsihw: (cfg.scsihw as string | undefined),
      ostype: (cfg.ostype as string | undefined),
      boot: (cfg.boot as string | undefined),
      bootdisk: (cfg.bootdisk as string | undefined),
      onboot: (cfg.onboot as number | undefined),
      protection: (cfg.protection as number | undefined),
      hotplug: (cfg.hotplug as string | undefined),
      numa: (cfg.numa as number | undefined),
      name: (cfg.name as string | undefined),
    };

    for (const [key, value] of Object.entries(cfg)) {
      if (typeof value !== 'string') continue;

      // Network devices
      const netMatch = netPattern.exec(key);
      if (netMatch) {
        // e.g. "virtio=AA:BB:CC:DD:EE:FF,bridge=vmbr0,firewall=1,tag=100,rate=10"
        const parts = value.split(',');
        let model = '';
        let mac = '';
        let bridge = '';
        let firewall: boolean | undefined;
        let tag: number | undefined;
        let rate: number | undefined;
        for (const part of parts) {
          const eqIdx = part.indexOf('=');
          if (eqIdx === -1) continue;
          const k = part.slice(0, eqIdx);
          const v = part.slice(eqIdx + 1);
          if (k === 'bridge') {
            bridge = v;
          } else if (k === 'firewall') {
            firewall = v === '1';
          } else if (k === 'tag') {
            tag = parseInt(v, 10);
          } else if (k === 'rate') {
            rate = parseFloat(v);
          } else if (!model) {
            model = k;
            mac = v;
          }
        }
        nets.push({ id: key, model, bridge, mac, firewall, tag, rate });
        continue;
      }

      // IDE devices (CD/DVD drives)
      const ideMatch = idePattern.exec(key);
      if (ideMatch) {
        const isEmpty = value === 'none' || value.startsWith('none,');
        const file = isEmpty ? '' : value.split(',')[0] ?? '';
        cdroms.push({ id: key, file, isEmpty });
        continue;
      }

      // Non-IDE disks (scsi, virtio, sata)
      const diskMatch = diskPattern.exec(key);
      if (diskMatch) {
        if (value.startsWith('none')) continue;
        const [storageAndFile, ...rest] = value.split(',');
        const storage = storageAndFile.split(':')[0] ?? storageAndFile;
        let size = '';
        let cache: string | undefined;
        let iothread: boolean | undefined;
        let ssd: boolean | undefined;
        let backup: boolean | undefined;
        let discard: boolean | undefined;

        for (const part of rest) {
          const eqIdx = part.indexOf('=');
          if (eqIdx === -1) continue;
          const k = part.slice(0, eqIdx);
          const v = part.slice(eqIdx + 1);
          if (k === 'size') size = v;
          else if (k === 'cache') cache = v;
          else if (k === 'iothread') iothread = v === '1';
          else if (k === 'ssd') ssd = v === '1';
          else if (k === 'backup') backup = v !== '0';
          else if (k === 'discard') discard = v === 'on';
        }

        disks.push({ id: key, storage, size, type: diskMatch[1], cache, iothread, ssd, backup, discard });
      }
    }

    return { nets, disks, cdroms, raw };
  }

  // GET /clusters/:clusterId/vms/:vmid — VM detail
  app.get(
    '/:clusterId/vms/:vmid',
    { preHandler: [authenticate, requirePermission('vms:read')] },
    async (request, reply) => {
      const { clusterId, vmid } = request.params as { clusterId: string; vmid: string };
      const vmidNum = parseInt(vmid, 10);

      let location: { node: string; vmType: 'qemu' | 'lxc' };
      try {
        location = await findVmLocation(clusterId, vmidNum);
      } catch {
        return reply.status(404).send({ error: { code: 'NOT_FOUND', message: `VM ${vmid} not found` } });
      }

      const { node, vmType } = location;

      const [statusRaw, configRaw] = await Promise.all([
        enqueue('reads', () =>
          clusterManager.withFailover(clusterId, (client) =>
            client.get<PveQemuStatus>(`/nodes/${node}/${vmType}/${vmidNum}/status/current`),
          ),
        ),
        enqueue('reads', () =>
          clusterManager.withFailover(clusterId, (client) =>
            client.get<PveQemuConfig>(`/nodes/${node}/${vmType}/${vmidNum}/config`),
          ),
        ),
      ]);

      const { nets, disks, cdroms, raw } = parseQemuConfig(configRaw);

      return reply.send({
        data: {
          vmid: vmidNum,
          name: statusRaw.name ?? configRaw.name as string ?? String(vmidNum),
          node,
          type: vmType,
          status: statusRaw.status,
          cpu: { usage: statusRaw.cpu ?? 0, total: statusRaw.cpus ?? configRaw.cores ?? 1 },
          memory: {
            usedMB: Math.round((statusRaw.mem ?? 0) / 1024 / 1024),
            totalMB: Math.round((statusRaw.maxmem ?? 0) / 1024 / 1024),
          },
          uptime: statusRaw.uptime ?? 0,
          config: {
            cores: raw.cores ?? 1,
            sockets: raw.sockets ?? 1,
            memory: raw.memory ?? 512,
            cpu: raw.cpu ?? 'kvm64',
            bios: raw.bios ?? 'seabios',
            machine: raw.machine ?? 'pc',
            vga: raw.vga ?? 'std',
            scsihw: raw.scsihw ?? 'lsi',
            ostype: raw.ostype ?? 'other',
            onboot: (raw.onboot ?? 0) === 1,
            protection: (raw.protection ?? 0) === 1,
            boot: raw.boot ?? '',
            bootdisk: raw.bootdisk ?? '',
            net: nets,
            disks,
            cdroms,
          },
        },
      });
    },
  );

  // PUT /clusters/:clusterId/vms/:vmid/config — update hardware config
  app.put(
    '/:clusterId/vms/:vmid/config',
    { preHandler: [authenticate, requirePermission('vms:action')] },
    async (request, reply) => {
      const { clusterId, vmid } = request.params as { clusterId: string; vmid: string };
      const vmidNum = parseInt(vmid, 10);

      // Build dynamic disk/net keys covering all Proxmox slot limits:
      // scsi0-30, virtio0-15, ide0-3, sata0-5, net0-31
      const diskNetKeys: Record<string, z.ZodOptional<z.ZodString>> = {};
      for (let i = 0; i <= 30; i++) diskNetKeys[`scsi${i}`] = z.string().optional();
      for (let i = 0; i <= 15; i++) diskNetKeys[`virtio${i}`] = z.string().optional();
      for (let i = 0; i <= 3; i++) diskNetKeys[`ide${i}`] = z.string().optional();
      for (let i = 0; i <= 5; i++) diskNetKeys[`sata${i}`] = z.string().optional();
      for (let i = 0; i <= 31; i++) diskNetKeys[`net${i}`] = z.string().optional();

      const configSchema = z.object({
        cores: z.number().int().min(1).max(128).optional(),
        sockets: z.number().int().min(1).max(8).optional(),
        memory: z.number().int().min(1).optional(),
        cpu: z.string().optional(),
        bios: z.enum(['seabios', 'ovmf']).optional(),
        machine: z.string().optional(),
        vga: z.string().optional(),
        scsihw: z.string().optional(),
        ostype: z.string().optional(),
        onboot: z.number().int().min(0).max(1).optional(),
        protection: z.number().int().min(0).max(1).optional(),
        boot: z.string().optional(),
        bootdisk: z.string().optional(),
        delete: z.string().optional(),
        ...diskNetKeys,
      });

      const body = configSchema.parse(request.body);

      let location: { node: string; vmType: 'qemu' | 'lxc' };
      try {
        location = await findVmLocation(clusterId, vmidNum);
      } catch {
        return reply.status(404).send({ error: { code: 'NOT_FOUND', message: `VM ${vmid} not found` } });
      }

      const { node, vmType } = location;

      // Remove undefined values before sending to Proxmox
      const cleanBody = Object.fromEntries(
        Object.entries(body).filter(([, v]) => v !== undefined),
      );

      await enqueue('lifecycle', () =>
        clusterManager.withFailover(clusterId, (client) =>
          client.put<void>(`/nodes/${node}/${vmType}/${vmidNum}/config`, cleanBody),
        ),
      );

      return reply.send({ data: { success: true } });
    },
  );

  // POST /clusters/:clusterId/vms/:vmid/resize — resize a disk
  app.post(
    '/:clusterId/vms/:vmid/resize',
    { preHandler: [authenticate, requirePermission('vms:action')] },
    async (request, reply) => {
      const { clusterId, vmid } = request.params as { clusterId: string; vmid: string };
      const vmidNum = parseInt(vmid, 10);

      const resizeSchema = z.object({
        disk: z.string().min(1),
        size: z.string().min(1),
      });
      const body = resizeSchema.parse(request.body);

      let location: { node: string; vmType: 'qemu' | 'lxc' };
      try {
        location = await findVmLocation(clusterId, vmidNum);
      } catch {
        return reply.status(404).send({ error: { code: 'NOT_FOUND', message: `VM ${vmid} not found` } });
      }

      const { node, vmType } = location;

      await enqueue('lifecycle', () =>
        clusterManager.withFailover(clusterId, (client) =>
          client.put<void>(`/nodes/${node}/${vmType}/${vmidNum}/resize`, {
            disk: body.disk,
            size: body.size,
          }),
        ),
      );

      return reply.send({ data: { success: true } });
    },
  );

  // POST /clusters/:clusterId/vms/:vmid/console — get VNC console ticket
  app.post(
    '/:clusterId/vms/:vmid/console',
    { preHandler: [authenticate, requirePermission('vms:read')] },
    async (request, reply) => {
      const { clusterId, vmid } = request.params as { clusterId: string; vmid: string };
      const vmidNum = parseInt(vmid, 10);

      let location: { node: string; vmType: 'qemu' | 'lxc' };
      try {
        location = await findVmLocation(clusterId, vmidNum);
      } catch {
        return reply.status(404).send({ error: { code: 'NOT_FOUND', message: `VM ${vmid} not found` } });
      }

      const { node, vmType } = location;

      interface VncProxyResponse {
        ticket: string;
        port: number;
        cert?: string;
      }

      const vncBody = vmType === 'lxc'
        ? { websocket: 1, width: 1280, height: 720 }
        : { websocket: 1 };

      const vncResult = await enqueue('reads', () =>
        clusterManager.withFailover(clusterId, (client) =>
          client.post<VncProxyResponse>(`/nodes/${node}/${vmType}/${vmidNum}/vncproxy`, vncBody),
        ),
      );

      // Retrieve cluster endpoints to get the host
      const clusters = clusterManager.listClusters();
      const clusterInfo = clusters.find((c) => c.id === clusterId);
      const host = clusterInfo?.endpoints[0]?.host ?? node;

      return reply.send({
        data: {
          ticket: vncResult.ticket,
          port: vncResult.port,
          host,
          node,
          vmid: vmidNum,
          vmType,
        },
      });
    },
  );

  // GET /clusters/:clusterId/vms/:vmid/rrddata — Proxmox RRD time-series metrics
  app.get(
    '/:clusterId/vms/:vmid/rrddata',
    async (request, reply) => {
      const { clusterId, vmid } = request.params as { clusterId: string; vmid: string };
      const { timeframe = 'hour', cf = 'AVERAGE' } = request.query as { timeframe?: string; cf?: string };
      const vmidNum = parseInt(vmid, 10);

      let location: { node: string; vmType: 'qemu' | 'lxc' };
      try {
        location = await findVmLocation(clusterId, vmidNum);
      } catch {
        return reply.status(404).send({ error: { code: 'NOT_FOUND', message: `VM ${vmid} not found` } });
      }

      const { node, vmType } = location;
      const client = clusterManager.getClient(clusterId);

      const data = await client.get<unknown[]>(
        `/nodes/${node}/${vmType}/${vmidNum}/rrddata`,
        { timeframe, cf },
      );

      return reply.send({ data });
    },
  );
}

async function trackTask(taskId: string, clusterId: string, node: string, upid: string): Promise<void> {
  const task = taskStore.get(taskId);
  if (!task) return;

  const encodedUpid = encodeURIComponent(upid);
  const maxAttempts = 120;
  let attempts = 0;
  let delay = 500;

  while (attempts < maxAttempts) {
    await new Promise((r) => setTimeout(r, delay));
    delay = Math.min(delay * 1.5, 5_000);
    attempts++;

    try {
      const status = await clusterManager.withFailover(clusterId, (client) =>
        client.get<{ status: string; exitstatus?: string }>(`/nodes/${node}/tasks/${encodedUpid}/status`),
      );

      console.log(`[trackTask] ${taskId} attempt=${attempts} status=${status.status} exitstatus=${status.exitstatus} subscribers=${topicManager.getSubscriberCount(`tasks.${taskId}`)}`);

      if (status.status === 'stopped') {
        const success = status.exitstatus === 'OK';
        task.status = success ? 'completed' : 'failed';
        task.progress = 1;

        topicManager.emit(`tasks.${taskId}`, {
          topic: `tasks.${taskId}`,
          event: 'status.changed',
          payload: { taskId, status: task.status, progress: 1 },
          timestamp: Date.now(),
        });
        return;
      }
    } catch (err) {
      console.error(`[trackTask] ${taskId} attempt=${attempts} poll error:`, err);
    }
  }

  task.status = 'failed';
}
