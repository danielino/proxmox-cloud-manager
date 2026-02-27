import React, { useState, useEffect, useRef, useCallback, lazy, Suspense } from 'react';
import ReactDOM from 'react-dom';
import { DndContext, type DragEndEvent, useDroppable, useDraggable } from '@dnd-kit/core';
import { wsManager } from '@/lib/ws-manager';
import { TaskContext } from '@/lib/task-context';
import type { WSServerMessage } from '@cloud-manager/shared';
import {
  Page,
  Masthead,
  MastheadMain,
  MastheadBrand,
  MastheadContent,
  MastheadToggle,
  PageSidebar,
  PageSidebarBody,
  Toolbar,
  ToolbarItem,
  ToolbarContent,
  TextInput,
  Button,
  Dropdown,
  DropdownItem,
  DropdownList,
  MenuToggle,
  type MenuToggleElement,
  Spinner,
  PageSection,
} from '@patternfly/react-core';
import {
  BarsIcon,
  SyncAltIcon,
  UserIcon,
  CogIcon,
  SignOutAltIcon,
  ServerIcon,
  DatabaseIcon,
  NetworkIcon,
  CubesIcon,
  ListIcon,
} from '@patternfly/react-icons';
import { useClusters, useNodes, useResources, useClusterStorages, useVmAction } from '@/features/clusters/api';
import { useInventoryFolders, useInventoryPlacements, useMoveVm, useCreateFolder, useDeleteFolder, useUpdateFolder } from '@/features/inventory/api';
import type { InventoryFolder } from '@cloud-manager/shared';
import type { VmActionType } from '@cloud-manager/shared';
import type { NodeInfo, VmResource } from '@/features/clusters/api';
import type { Cluster } from '@cloud-manager/shared';
import { StorageView } from './views/StorageView';
import { NetworkView } from './views/NetworkView';
import { PaaSView } from './views/PaaSView';
import { InventoryView } from './views/InventoryView';
import './AppShell.css';

// ─── Lazy feature pages ────────────────────────────────────────────────────

const SettingsPage = lazy(() =>
  import('@/features/settings/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);
const RootView = lazy(() =>
  import('./views/RootView').then((m) => ({ default: m.RootView })),
);
const ClusterView = lazy(() =>
  import('./views/ClusterView').then((m) => ({ default: m.ClusterView })),
);
const NodeView = lazy(() =>
  import('./views/NodeView').then((m) => ({ default: m.NodeView })),
);
const VmView = lazy(() =>
  import('./views/VmView').then((m) => ({ default: m.VmView })),
);
const CreateVmDialog = lazy(() =>
  import('./views/CreateVmDialog').then((m) => ({ default: m.CreateVmDialog })),
);
const CloneVmDialog = lazy(() =>
  import('./views/CloneVmDialog').then((m) => ({ default: m.CloneVmDialog })),
);

// ─── Perspective type ──────────────────────────────────────────────────────

export type Perspective = 'infra' | 'inventory' | 'storage' | 'network' | 'paas';

// ─── Selection type ────────────────────────────────────────────────────────

export type SelectionState =
  // Infra perspective
  | { kind: 'root' }
  | { kind: 'cluster'; clusterId: string }
  | { kind: 'node'; clusterId: string; nodeName: string }
  | { kind: 'vm'; clusterId: string; vmid: number; node: string }
  // Inventory perspective
  | { kind: 'inventory-root' }
  | { kind: 'inventory-cluster'; clusterId: string }
  | { kind: 'inventory-folder'; clusterId: string; folderId: string }
  | { kind: 'inventory-vm'; clusterId: string; vmid: number; node: string }
  // Storage perspective
  | { kind: 'storage-root' }
  | { kind: 'storage-cluster'; clusterId: string }
  | { kind: 'storage-pool'; clusterId: string; storageId: string }
  // Network perspective
  | { kind: 'network-root' }
  | { kind: 'network-cluster'; clusterId: string }
  // PaaS perspective
  | { kind: 'paas-root' }
  // Settings
  | { kind: 'settings' };

// ─── Persistence ──────────────────────────────────────────────────────────

const SELECTION_KEY = 'cm_selection';
const PERSPECTIVE_KEY = 'cm_perspective';

function parseSelectionId(id: string): SelectionState {
  if (id === 'root') return { kind: 'root' };
  if (id === 'settings') return { kind: 'settings' };
  if (id === 'storage-root') return { kind: 'storage-root' };
  if (id === 'network-root') return { kind: 'network-root' };
  if (id === 'paas-root') return { kind: 'paas-root' };
  if (id === 'inventory-root') return { kind: 'inventory-root' };

  if (id.startsWith('cluster:')) return { kind: 'cluster', clusterId: id.slice(8) };
  if (id.startsWith('node:')) {
    const parts = id.split(':');
    return { kind: 'node', clusterId: parts[1], nodeName: parts[2] };
  }
  if (id.startsWith('vm:')) {
    const parts = id.split(':');
    return { kind: 'vm', clusterId: parts[1], vmid: parseInt(parts[2]), node: parts[3] };
  }
  if (id.startsWith('storage-cluster:')) return { kind: 'storage-cluster', clusterId: id.slice(16) };
  if (id.startsWith('storage-pool:')) {
    const rest = id.slice('storage-pool:'.length);
    const sep = rest.indexOf(':');
    return { kind: 'storage-pool', clusterId: rest.slice(0, sep), storageId: rest.slice(sep + 1) };
  }
  if (id.startsWith('network-cluster:')) return { kind: 'network-cluster', clusterId: id.slice(16) };
  if (id.startsWith('inv-cluster:')) return { kind: 'inventory-cluster', clusterId: id.slice(12) };
  if (id.startsWith('inv-folder:')) {
    const rest = id.slice('inv-folder:'.length);
    const sep = rest.indexOf(':');
    return { kind: 'inventory-folder', clusterId: rest.slice(0, sep), folderId: rest.slice(sep + 1) };
  }
  if (id.startsWith('inv-vm:')) {
    const parts = id.split(':');
    return { kind: 'inventory-vm', clusterId: parts[1], vmid: parseInt(parts[2]), node: parts[3] };
  }

  return { kind: 'root' };
}

function selectionToId(sel: SelectionState): string {
  switch (sel.kind) {
    case 'root': return 'root';
    case 'settings': return 'settings';
    case 'storage-root': return 'storage-root';
    case 'network-root': return 'network-root';
    case 'paas-root': return 'paas-root';
    case 'inventory-root': return 'inventory-root';
    case 'cluster': return `cluster:${sel.clusterId}`;
    case 'node': return `node:${sel.clusterId}:${sel.nodeName}`;
    case 'vm': return `vm:${sel.clusterId}:${sel.vmid}:${sel.node}`;
    case 'storage-cluster': return `storage-cluster:${sel.clusterId}`;
    case 'storage-pool': return `storage-pool:${sel.clusterId}:${sel.storageId}`;
    case 'network-cluster': return `network-cluster:${sel.clusterId}`;
    case 'inventory-cluster': return `inv-cluster:${sel.clusterId}`;
    case 'inventory-folder': return `inv-folder:${sel.clusterId}:${sel.folderId}`;
    case 'inventory-vm': return `inv-vm:${sel.clusterId}:${sel.vmid}:${sel.node}`;
  }
}

function perspectiveRootSelection(p: Perspective): SelectionState {
  if (p === 'inventory') return { kind: 'inventory-root' };
  if (p === 'storage') return { kind: 'storage-root' };
  if (p === 'network') return { kind: 'network-root' };
  if (p === 'paas') return { kind: 'paas-root' };
  return { kind: 'root' };
}

function loadPersisted(): { perspective: Perspective; selection: SelectionState } {
  try {
    const raw = sessionStorage.getItem(SELECTION_KEY);
    const rawP = sessionStorage.getItem(PERSPECTIVE_KEY) as Perspective | null;
    const perspective: Perspective =
      rawP && ['infra', 'inventory', 'storage', 'network', 'paas'].includes(rawP) ? rawP : 'infra';
    const selection = raw ? parseSelectionId(raw) : perspectiveRootSelection(perspective);
    return { perspective, selection };
  } catch {
    return { perspective: 'infra', selection: { kind: 'root' } };
  }
}

// ─── Status dot ────────────────────────────────────────────────────────────

function statusColor(status: string): string {
  if (status === 'running' || status === 'online' || status === 'connected') return '#3e8635';
  if (status === 'stopped' || status === 'offline') return '#6a6e73';
  return '#c9190b';
}

function StatusDot({ status }: { status: string }) {
  return (
    <span className="nav-status-dot" style={{ background: statusColor(status) }} title={status} />
  );
}

// ─── Token decode ──────────────────────────────────────────────────────────

function getUsernameFromToken(): string {
  try {
    const token = localStorage.getItem('auth_token') ?? '';
    const payload = JSON.parse(atob(token.split('.')[1])) as { username?: string };
    return payload.username ?? 'User';
  } catch {
    return 'User';
  }
}

// ─── Perspective Switcher ─────────────────────────────────────────────────

interface PerspectiveSwitcherProps {
  current: Perspective;
  onChange: (p: Perspective) => void;
}

const PERSPECTIVES: Array<{ key: Perspective; label: string; Icon: React.ComponentType }> = [
  { key: 'infra', label: 'Hosts & VMs', Icon: ServerIcon },
  { key: 'inventory', label: 'Inventory', Icon: ListIcon },
  { key: 'storage', label: 'Storage', Icon: DatabaseIcon },
  { key: 'network', label: 'Network', Icon: NetworkIcon },
  { key: 'paas', label: 'PaaS', Icon: CubesIcon },
];

function PerspectiveSwitcher({ current, onChange }: PerspectiveSwitcherProps) {
  return (
    <div
      style={{
        display: 'flex',
        borderBottom: '1px solid rgba(255,255,255,0.12)',
        padding: '6px 8px',
        gap: 2,
      }}
    >
      {PERSPECTIVES.map(({ key, label, Icon }) => {
        const active = key === current;
        return (
          <button
            key={key}
            title={label}
            onClick={() => onChange(key)}
            style={{
              flex: 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              height: 32,
              background: active ? 'rgba(255,255,255,0.15)' : 'transparent',
              border: active ? '1px solid rgba(255,255,255,0.25)' : '1px solid transparent',
              borderRadius: 4,
              cursor: 'pointer',
              color: active ? '#fff' : 'rgba(255,255,255,0.55)',
              fontSize: '0.85rem',
              transition: 'all 0.15s',
            }}
            aria-pressed={active}
            aria-label={label}
          >
            <Icon />
          </button>
        );
      })}
    </div>
  );
}

// ─── Nav row ───────────────────────────────────────────────────────────────

interface NavRowProps {
  id: string;
  label: string;
  depth: number;
  icon?: string;
  status?: string;
  vmid?: number;
  bold?: boolean;
  hasChildren?: boolean;
  expanded?: boolean;
  activeId: string;
  onSelect: (id: string) => void;
  onToggle?: () => void;
  onContextMenu?: (e: React.MouseEvent) => void;
}

function NavRow({
  id, label, depth, icon, status, vmid, bold,
  hasChildren, expanded, activeId, onSelect, onToggle, onContextMenu,
}: NavRowProps) {
  const isActive = id === activeId;
  return (
    <div
      className={`nav-item${isActive ? ' active' : ''}`}
      style={{ paddingLeft: depth * 14 + 6 }}
      onClick={() => onSelect(id)}
      onContextMenu={onContextMenu}
    >
      {hasChildren ? (
        <span className="nav-toggle" onClick={(e) => { e.stopPropagation(); onToggle?.(); }}>
          {expanded ? '▾' : '▸'}
        </span>
      ) : (
        <span style={{ width: 14, flexShrink: 0 }} />
      )}
      {icon && <span style={{ fontSize: '0.8rem', flexShrink: 0, lineHeight: 1 }}>{icon}</span>}
      <span className="nav-label" style={{ fontWeight: bold ? 600 : 400 }}>{label}</span>
      {vmid !== undefined && <span className="nav-dim">#{vmid}</span>}
      {status && <StatusDot status={status} />}
    </div>
  );
}

// ─── Node context menu ─────────────────────────────────────────────────────

interface CtxMenuState {
  x: number;
  y: number;
  clusterId: string;
  nodeName: string;
}

const NODE_CTX_BTN: React.CSSProperties = {
  display: 'block',
  width: '100%',
  padding: '8px 16px',
  background: 'none',
  border: 'none',
  textAlign: 'left',
  cursor: 'pointer',
  fontSize: '0.875rem',
  color: '#151515',
};

function NodeContextMenu({
  menu,
  onClose,
  onCreateVm,
  onCloneVm,
}: {
  menu: CtxMenuState;
  onClose: () => void;
  onCreateVm: () => void;
  onCloneVm: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleMouseDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  const hi = (e: React.MouseEvent) => { (e.currentTarget as HTMLElement).style.background = '#f5f5f5'; };
  const lo = (e: React.MouseEvent) => { (e.currentTarget as HTMLElement).style.background = 'none'; };

  return ReactDOM.createPortal(
    <div
      ref={ref}
      style={{
        position: 'fixed',
        top: menu.y,
        left: menu.x,
        zIndex: 1000,
        background: '#fff',
        border: '1px solid #d2d2d2',
        borderRadius: 4,
        boxShadow: '0 4px 16px rgba(0,0,0,0.18)',
        minWidth: 180,
        padding: '4px 0',
      }}
    >
      <button style={NODE_CTX_BTN} onMouseOver={hi} onMouseOut={lo}
        onClick={() => { onClose(); onCreateVm(); }}>
        💻 Create VM
      </button>
      <button style={NODE_CTX_BTN} onMouseOver={hi} onMouseOut={lo}
        onClick={() => { onClose(); onCloneVm(); }}>
        📋 Clone from Template
      </button>
    </div>,
    document.body,
  );
}

// ─── VM context menu ───────────────────────────────────────────────────────

interface VmCtxMenuState {
  x: number;
  y: number;
  clusterId: string;
  vmid: number;
  node: string;
  vmName: string;
  status: string;
}

const CTX_MENU_ITEM_STYLE: React.CSSProperties = {
  display: 'block',
  width: '100%',
  padding: '7px 16px',
  background: 'none',
  border: 'none',
  textAlign: 'left',
  cursor: 'pointer',
  fontSize: '0.875rem',
  color: '#151515',
  whiteSpace: 'nowrap',
};

function VmContextMenu({
  menu,
  onClose,
  onAction,
}: {
  menu: VmCtxMenuState;
  onClose: () => void;
  onAction: (clusterId: string, vmid: number, action: VmActionType) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [powerOpen, setPowerOpen] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const openPower = () => {
    if (closeTimer.current) { clearTimeout(closeTimer.current); closeTimer.current = null; }
    setPowerOpen(true);
  };
  const closePower = () => {
    closeTimer.current = setTimeout(() => setPowerOpen(false), 150);
  };

  useEffect(() => {
    const handleMouseDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
      if (closeTimer.current) clearTimeout(closeTimer.current);
    };
  }, [onClose]);

  const trigger = (action: VmActionType) => {
    onAction(menu.clusterId, menu.vmid, action);
    onClose();
  };

  const isRunning = menu.status === 'running';
  const isStopped = menu.status === 'stopped';
  const hasPowerActions = isRunning || isStopped;

  return ReactDOM.createPortal(
    <div
      ref={ref}
      style={{
        position: 'fixed',
        top: menu.y,
        left: menu.x,
        zIndex: 1000,
        background: '#fff',
        border: '1px solid #d2d2d2',
        borderRadius: 4,
        boxShadow: '0 4px 16px rgba(0,0,0,0.18)',
        minWidth: 170,
        padding: '4px 0',
      }}
    >
      {/* Label row — non-interactive */}
      <div style={{ padding: '4px 16px 2px', fontSize: '0.75rem', color: '#6a6e73', userSelect: 'none' }}>
        {menu.vmName} #{menu.vmid}
      </div>
      <div style={{ margin: '2px 0', borderTop: '1px solid #f0f0f0' }} />

      {/* Power submenu item */}
      {hasPowerActions && (
        <div
          style={{ position: 'relative' }}
          onMouseEnter={openPower}
          onMouseLeave={closePower}
        >
          <button
            style={{
              ...CTX_MENU_ITEM_STYLE,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
            }}
          >
            <span>⚡ Power</span>
            <span style={{ fontSize: '0.7rem', color: '#6a6e73' }}>▸</span>
          </button>

          {powerOpen && (
            <div
              style={{
                position: 'absolute',
                top: 0,
                left: '100%',
                zIndex: 1001,
                background: '#fff',
                border: '1px solid #d2d2d2',
                borderRadius: 4,
                boxShadow: '0 4px 16px rgba(0,0,0,0.18)',
                minWidth: 170,
                padding: '4px 0',
              }}
              onMouseEnter={openPower}
              onMouseLeave={closePower}
            >
              {isStopped && (
                <button
                  style={CTX_MENU_ITEM_STYLE}
                  onMouseOver={(e) => { (e.currentTarget as HTMLElement).style.background = '#f5f5f5'; }}
                  onMouseOut={(e) => { (e.currentTarget as HTMLElement).style.background = 'none'; }}
                  onClick={() => trigger('start')}
                >
                  ▶ Start
                </button>
              )}
              {isRunning && (
                <>
                  <button
                    style={CTX_MENU_ITEM_STYLE}
                    onMouseOver={(e) => { (e.currentTarget as HTMLElement).style.background = '#f5f5f5'; }}
                    onMouseOut={(e) => { (e.currentTarget as HTMLElement).style.background = 'none'; }}
                    onClick={() => trigger('shutdown')}
                  >
                    ⏸ Shutdown
                  </button>
                  <button
                    style={{ ...CTX_MENU_ITEM_STYLE, color: '#c9190b' }}
                    onMouseOver={(e) => { (e.currentTarget as HTMLElement).style.background = '#fff5f5'; }}
                    onMouseOut={(e) => { (e.currentTarget as HTMLElement).style.background = 'none'; }}
                    onClick={() => trigger('stop')}
                  >
                    ⏹ Stop (Force)
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* Fallback when no power actions available */}
      {!hasPowerActions && (
        <div style={{ padding: '6px 16px', fontSize: '0.8rem', color: '#6a6e73' }}>
          No actions available
        </div>
      )}
    </div>,
    document.body,
  );
}

// ─── Infra sidebar tree ────────────────────────────────────────────────────

function useClusterData(
  clusters: Cluster[],
): Array<{ nodes: NodeInfo[] | undefined; resources: VmResource[] | undefined }> {
  const c0 = clusters[0]; const c1 = clusters[1]; const c2 = clusters[2];
  const c3 = clusters[3]; const c4 = clusters[4];
  const n0 = useNodes(c0?.id ?? ''); const n1 = useNodes(c1?.id ?? '');
  const n2 = useNodes(c2?.id ?? ''); const n3 = useNodes(c3?.id ?? '');
  const n4 = useNodes(c4?.id ?? '');
  const r0 = useResources(c0?.id ?? ''); const r1 = useResources(c1?.id ?? '');
  const r2 = useResources(c2?.id ?? ''); const r3 = useResources(c3?.id ?? '');
  const r4 = useResources(c4?.id ?? '');
  const nodeList = [n0, n1, n2, n3, n4];
  const resList = [r0, r1, r2, r3, r4];
  return clusters.map((_, i) => ({ nodes: nodeList[i]?.data, resources: resList[i]?.data }));
}

function InfraSidebarTree({
  onSelect,
  activeId,
  searchQuery,
  onNodeContextMenu,
  onVmContextMenu,
}: {
  onSelect: (id: string) => void;
  activeId: string;
  searchQuery: string;
  onNodeContextMenu: (e: React.MouseEvent, clusterId: string, nodeName: string) => void;
  onVmContextMenu: (e: React.MouseEvent, vm: VmCtxMenuState) => void;
}) {
  const { data: clusters } = useClusters();
  const clusterData = useClusterData(clusters ?? []);
  const [expanded, setExpanded] = useState<Set<string>>(new Set(['root']));
  const q = searchQuery.trim().toLowerCase();

  useEffect(() => {
    if (activeId.startsWith('node:')) {
      const parts = activeId.split(':');
      setExpanded((prev) => {
        const next = new Set(prev);
        next.add('root');
        next.add(`cluster:${parts[1]}`);
        return next;
      });
    } else if (activeId.startsWith('vm:')) {
      const parts = activeId.split(':');
      setExpanded((prev) => {
        const next = new Set(prev);
        next.add('root');
        next.add(`cluster:${parts[1]}`);
        next.add(`node:${parts[1]}:${parts[3]}`);
        return next;
      });
    }
  }, [activeId]);

  const toggle = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const rootExpanded = expanded.has('root');

  return (
    <div className="nav-sidebar">
      <NavRow id="root" label="Cloud Manager" depth={0} icon="☁" bold hasChildren
        expanded={rootExpanded} onToggle={() => toggle('root')} activeId={activeId} onSelect={onSelect} />
      {rootExpanded && (clusters ?? []).map((cluster, i) => {
        const clusterId = `cluster:${cluster.id}`;
        const nodes = clusterData[i]?.nodes ?? [];
        const resources = clusterData[i]?.resources ?? [];
        const clusterExpanded = expanded.has(clusterId);
        return (
          <React.Fragment key={cluster.id}>
            <NavRow id={clusterId} label={cluster.name} depth={1} icon="🖥" status={cluster.status}
              hasChildren={nodes.length > 0} expanded={clusterExpanded}
              onToggle={() => toggle(clusterId)} activeId={activeId} onSelect={onSelect} />
            {clusterExpanded && nodes.map((node) => {
              const nodeId = `node:${cluster.id}:${node.name}`;
              const vms = resources.filter((r) => r.node === node.name);
              const nodeExpanded = expanded.has(nodeId);
              return (
                <React.Fragment key={node.name}>
                  <NavRow id={nodeId} label={node.name} depth={2} icon="🖥" status={node.status}
                    hasChildren={vms.length > 0} expanded={nodeExpanded}
                    onToggle={() => toggle(nodeId)} activeId={activeId} onSelect={onSelect}
                    onContextMenu={(e) => { e.preventDefault(); onNodeContextMenu(e, cluster.id, node.name); }} />
                  {nodeExpanded && vms.map((vm) => (
                    <NavRow key={vm.id} id={`vm:${cluster.id}:${vm.vmid}:${vm.node}`}
                      label={vm.name} depth={3} icon="💻" status={vm.status} vmid={vm.vmid}
                      activeId={activeId} onSelect={onSelect}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        onVmContextMenu(e, {
                          x: e.clientX, y: e.clientY,
                          clusterId: cluster.id, vmid: vm.vmid,
                          node: vm.node, vmName: vm.name, status: vm.status,
                        });
                      }} />
                  ))}
                </React.Fragment>
              );
            })}
          </React.Fragment>
        );
      })}
    </div>
  );
}

// ─── Storage sidebar tree ──────────────────────────────────────────────────

function ClusterStorageRows({
  cluster,
  onSelect,
  activeId,
}: {
  cluster: Cluster;
  onSelect: (id: string) => void;
  activeId: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const { data: storages } = useClusterStorages(cluster.id);

  // Auto-expand if a storage-pool inside this cluster is active
  useEffect(() => {
    if (activeId.startsWith(`storage-pool:${cluster.id}:`)) setExpanded(true);
    if (activeId === `storage-cluster:${cluster.id}`) setExpanded(true);
  }, [activeId, cluster.id]);

  return (
    <>
      <NavRow
        id={`storage-cluster:${cluster.id}`}
        label={cluster.name}
        depth={1}
        icon="🖥"
        status={cluster.status}
        hasChildren
        expanded={expanded}
        onToggle={() => setExpanded((v) => !v)}
        activeId={activeId}
        onSelect={onSelect}
      />
      {expanded && (storages ?? []).map((s) => (
        <NavRow
          key={s.id}
          id={`storage-pool:${cluster.id}:${s.id}`}
          label={s.id}
          depth={2}
          activeId={activeId}
          onSelect={onSelect}
        />
      ))}
    </>
  );
}

function StorageSidebarTree({
  onSelect,
  activeId,
}: {
  onSelect: (id: string) => void;
  activeId: string;
}) {
  const { data: clusters } = useClusters();
  const [expanded, setExpanded] = useState(true);

  return (
    <div className="nav-sidebar">
      <NavRow id="storage-root" label="Storage" depth={0} bold hasChildren
        expanded={expanded} onToggle={() => setExpanded((v) => !v)} activeId={activeId} onSelect={onSelect} />
      {expanded && (clusters ?? []).map((cluster) => (
        <ClusterStorageRows
          key={cluster.id}
          cluster={cluster}
          onSelect={onSelect}
          activeId={activeId}
        />
      ))}
    </div>
  );
}

// ─── Network sidebar tree ──────────────────────────────────────────────────

function NetworkSidebarTree({
  onSelect,
  activeId,
}: {
  onSelect: (id: string) => void;
  activeId: string;
}) {
  const { data: clusters } = useClusters();
  const [expanded, setExpanded] = useState(true);
  const toggle = () => setExpanded((v) => !v);

  return (
    <div className="nav-sidebar">
      <NavRow id="network-root" label="Network" depth={0} bold hasChildren
        expanded={expanded} onToggle={toggle} activeId={activeId} onSelect={onSelect} />
      {expanded && (clusters ?? []).map((cluster) => (
        <NavRow
          key={cluster.id}
          id={`network-cluster:${cluster.id}`}
          label={cluster.name}
          depth={1}
          icon="🖥"
          status={cluster.status}
          activeId={activeId}
          onSelect={onSelect}
        />
      ))}
    </div>
  );
}

// ─── PaaS sidebar tree ─────────────────────────────────────────────────────

function PaaSSidebarTree({
  onSelect,
  activeId,
}: {
  onSelect: (id: string) => void;
  activeId: string;
}) {
  return (
    <div className="nav-sidebar">
      <NavRow id="paas-root" label="PaaS Services" depth={0} bold
        activeId={activeId} onSelect={onSelect} />
    </div>
  );
}

// ─── Inventory sidebar tree ────────────────────────────────────────────────

// Build a map of parent_id → children for tree rendering
function buildFolderTree(
  folders: InventoryFolder[],
  parentId: string | null,
): InventoryFolder[] {
  return folders
    .filter((f) => f.parentId === parentId)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
}

// Droppable folder row
function DroppableNavRow({
  id,
  label,
  depth,
  icon,
  bold,
  hasChildren,
  expanded,
  activeId,
  onSelect,
  onToggle,
  onContextMenu,
}: NavRowProps) {
  const { setNodeRef, isOver } = useDroppable({ id });

  return (
    <div ref={setNodeRef} className={isOver ? 'inv-drop-target' : undefined}>
      <NavRow
        id={id}
        label={label}
        depth={depth}
        icon={icon}
        bold={bold}
        hasChildren={hasChildren}
        expanded={expanded}
        activeId={activeId}
        onSelect={onSelect}
        onToggle={onToggle}
        onContextMenu={onContextMenu}
      />
    </div>
  );
}

// Draggable VM row
function DraggableVmRow({
  id,
  label,
  depth,
  status,
  vmid,
  activeId,
  onSelect,
  onContextMenu,
}: NavRowProps) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id });

  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      style={{ opacity: isDragging ? 0.4 : 1, cursor: 'grab' }}
    >
      <NavRow
        id={id}
        label={label}
        depth={depth}
        status={status}
        vmid={vmid}
        activeId={activeId}
        onSelect={onSelect}
        onContextMenu={onContextMenu}
      />
    </div>
  );
}

// Folder rename/create inline form
function InlineFolderInput({
  initialValue,
  onConfirm,
  onCancel,
}: {
  initialValue: string;
  onConfirm: (name: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initialValue);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  return (
    <input
      ref={inputRef}
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && value.trim()) onConfirm(value.trim());
        if (e.key === 'Escape') onCancel();
      }}
      onBlur={() => { if (value.trim()) onConfirm(value.trim()); else onCancel(); }}
      style={{
        width: '100%', fontSize: '0.775rem', padding: '2px 4px',
        border: '1px solid #0066cc', borderRadius: 3, outline: 'none',
        background: '#fff', color: '#151515',
      }}
    />
  );
}

// Context menu for cluster (inventory)
function ClusterInventoryContextMenu({
  menu,
  onClose,
  onNewFolder,
}: {
  menu: { x: number; y: number; clusterId: string };
  onClose: () => void;
  onNewFolder: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleMouseDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  const btnStyle: React.CSSProperties = {
    display: 'block', width: '100%', padding: '8px 16px',
    background: 'none', border: 'none', textAlign: 'left',
    cursor: 'pointer', fontSize: '0.875rem', color: '#151515',
  };
  const hi = (e: React.MouseEvent) => { (e.currentTarget as HTMLElement).style.background = '#f5f5f5'; };
  const lo = (e: React.MouseEvent) => { (e.currentTarget as HTMLElement).style.background = 'none'; };

  return ReactDOM.createPortal(
    <div
      ref={ref}
      style={{
        position: 'fixed', top: menu.y, left: menu.x, zIndex: 1000,
        background: '#fff', border: '1px solid #d2d2d2', borderRadius: 4,
        boxShadow: '0 4px 16px rgba(0,0,0,0.18)', minWidth: 180, padding: '4px 0',
      }}
    >
      <button style={btnStyle} onMouseOver={hi} onMouseOut={lo}
        onClick={() => { onClose(); onNewFolder(); }}>
        📁 New folder
      </button>
    </div>,
    document.body,
  );
}

// Context menu for folders
interface FolderCtxMenuState {
  x: number;
  y: number;
  clusterId: string;
  folder: InventoryFolder;
}

function FolderContextMenu({
  menu,
  onClose,
  onRename,
  onNewSubfolder,
  onDelete,
}: {
  menu: FolderCtxMenuState;
  onClose: () => void;
  onRename: () => void;
  onNewSubfolder: () => void;
  onDelete: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleMouseDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  const btnStyle: React.CSSProperties = {
    display: 'block', width: '100%', padding: '8px 16px',
    background: 'none', border: 'none', textAlign: 'left',
    cursor: 'pointer', fontSize: '0.875rem', color: '#151515',
  };
  const hi = (e: React.MouseEvent) => { (e.currentTarget as HTMLElement).style.background = '#f5f5f5'; };
  const lo = (e: React.MouseEvent) => { (e.currentTarget as HTMLElement).style.background = 'none'; };

  return ReactDOM.createPortal(
    <div
      ref={ref}
      style={{
        position: 'fixed', top: menu.y, left: menu.x, zIndex: 1000,
        background: '#fff', border: '1px solid #d2d2d2', borderRadius: 4,
        boxShadow: '0 4px 16px rgba(0,0,0,0.18)', minWidth: 180, padding: '4px 0',
      }}
    >
      <button style={btnStyle} onMouseOver={hi} onMouseOut={lo}
        onClick={() => { onClose(); onRename(); }}>
        ✏️ Rename
      </button>
      <button style={btnStyle} onMouseOver={hi} onMouseOut={lo}
        onClick={() => { onClose(); onNewSubfolder(); }}>
        📁 New Subfolder
      </button>
      <div style={{ margin: '2px 0', borderTop: '1px solid #f0f0f0' }} />
      <button style={{ ...btnStyle, color: '#c9190b' }}
        onMouseOver={(e) => { (e.currentTarget as HTMLElement).style.background = '#fff5f5'; }}
        onMouseOut={lo}
        onClick={() => { onClose(); onDelete(); }}>
        🗑 Delete
      </button>
    </div>,
    document.body,
  );
}

// Recursive folder subtree
function FolderSubtree({
  folders,
  allFolders,
  clusterId,
  depth,
  onSelect,
  activeId,
  expanded,
  onToggle,
  vmsByFolder,
  resources,
  onFolderContextMenu,
  onVmContextMenu,
  renamingTarget,
  onRenameConfirm,
  onRenameCancel,
  newSubfolderTarget,
  onNewSubfolderConfirm,
  onNewSubfolderCancel,
}: {
  folders: InventoryFolder[];
  allFolders: InventoryFolder[];
  clusterId: string;
  depth: number;
  onSelect: (id: string) => void;
  activeId: string;
  expanded: Set<string>;
  onToggle: (id: string) => void;
  vmsByFolder: Map<string | null, Array<{ vmid: number; name: string; status: string; node: string }>>;
  resources: Array<{ vmid: number; name: string; status: string; node: string }>;
  onFolderContextMenu: (e: React.MouseEvent, folder: InventoryFolder) => void;
  onVmContextMenu: (e: React.MouseEvent, vm: VmCtxMenuState) => void;
  renamingTarget: { folderId: string; clusterId: string } | null;
  onRenameConfirm: (folderId: string, name: string) => void;
  onRenameCancel: () => void;
  newSubfolderTarget: { parentId: string; clusterId: string } | null;
  onNewSubfolderConfirm: (parentId: string, name: string) => void;
  onNewSubfolderCancel: () => void;
}) {
  return (
    <>
      {folders.map((folder) => {
        const folderId = `inv-folder:${clusterId}:${folder.id}`;
        const subfolders = buildFolderTree(allFolders, folder.id);
        const vms = vmsByFolder.get(folder.id) ?? [];
        const isExpanded = expanded.has(folderId);
        const hasChildren = subfolders.length > 0 || vms.length > 0;

        return (
          <React.Fragment key={folder.id}>
            <DroppableNavRow
              id={folderId}
              label={renamingTarget?.folderId === folder.id ? '' : folder.name}
              depth={depth}
              icon="📁"
              hasChildren={hasChildren}
              expanded={isExpanded}
              activeId={activeId}
              onSelect={onSelect}
              onToggle={() => onToggle(folderId)}
              onContextMenu={(e) => { e.preventDefault(); onFolderContextMenu(e, folder); }}
            />
            {renamingTarget?.folderId === folder.id && (
              <div style={{ paddingLeft: depth * 14 + 24, paddingRight: 10, margin: '1px 6px' }}>
                <InlineFolderInput
                  initialValue={folder.name}
                  onConfirm={(name) => onRenameConfirm(folder.id, name)}
                  onCancel={onRenameCancel}
                />
              </div>
            )}
            {isExpanded && (
              <>
                <FolderSubtree
                  folders={subfolders}
                  allFolders={allFolders}
                  clusterId={clusterId}
                  depth={depth + 1}
                  onSelect={onSelect}
                  activeId={activeId}
                  expanded={expanded}
                  onToggle={onToggle}
                  vmsByFolder={vmsByFolder}
                  resources={resources}
                  onFolderContextMenu={onFolderContextMenu}
                  onVmContextMenu={onVmContextMenu}
                  renamingTarget={renamingTarget}
                  onRenameConfirm={onRenameConfirm}
                  onRenameCancel={onRenameCancel}
                  newSubfolderTarget={newSubfolderTarget}
                  onNewSubfolderConfirm={onNewSubfolderConfirm}
                  onNewSubfolderCancel={onNewSubfolderCancel}
                />
                {newSubfolderTarget?.parentId === folder.id && (
                  <div style={{ paddingLeft: (depth + 1) * 14 + 24, paddingRight: 10, margin: '1px 6px' }}>
                    <InlineFolderInput
                      initialValue=""
                      onConfirm={(name) => onNewSubfolderConfirm(folder.id, name)}
                      onCancel={onNewSubfolderCancel}
                    />
                  </div>
                )}
                {vms.map((vm) => (
                  <DraggableVmRow
                    key={vm.vmid}
                    id={`inv-vm:${clusterId}:${vm.vmid}:${vm.node}`}
                    label={vm.name}
                    depth={depth + 1}
                    status={vm.status}
                    vmid={vm.vmid}
                    activeId={activeId}
                    onSelect={onSelect}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      onVmContextMenu(e, {
                        x: e.clientX, y: e.clientY,
                        clusterId, vmid: vm.vmid,
                        node: vm.node, vmName: vm.name, status: vm.status,
                      });
                    }}
                  />
                ))}
              </>
            )}
          </React.Fragment>
        );
      })}
    </>
  );
}

// Per-cluster inventory rows
function ClusterInventoryRows({
  clusterId,
  clusterName,
  clusterStatus,
  onSelect,
  activeId,
  onClusterContextMenu,
  onFolderContextMenu,
  onVmContextMenu,
  renamingTarget,
  onRenameConfirm,
  onRenameCancel,
  newSubfolderTarget,
  onNewSubfolderConfirm,
  onNewSubfolderCancel,
  newRootFolderClusterId,
  onOpenNewRootFolder,
  onNewRootFolderConfirm,
  onNewRootFolderCancel,
}: {
  clusterId: string;
  clusterName: string;
  clusterStatus: string;
  onSelect: (id: string) => void;
  activeId: string;
  onClusterContextMenu: (e: React.MouseEvent, clusterId: string) => void;
  onFolderContextMenu: (e: React.MouseEvent, folder: InventoryFolder, clusterId: string) => void;
  onVmContextMenu: (e: React.MouseEvent, vm: VmCtxMenuState) => void;
  renamingTarget: { folderId: string; clusterId: string } | null;
  onRenameConfirm: (folderId: string, name: string) => void;
  onRenameCancel: () => void;
  newSubfolderTarget: { parentId: string; clusterId: string } | null;
  onNewSubfolderConfirm: (parentId: string, name: string) => void;
  onNewSubfolderCancel: () => void;
  newRootFolderClusterId: string | null;
  onOpenNewRootFolder: (clusterId: string) => void;
  onNewRootFolderConfirm: (clusterId: string, name: string) => void;
  onNewRootFolderCancel: () => void;
}) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set([`inv-cluster:${clusterId}`]));
  const { data: folders } = useInventoryFolders(clusterId);
  const { data: placements } = useInventoryPlacements(clusterId);
  const { data: resources } = useResources(clusterId);

  const clusterNavId = `inv-cluster:${clusterId}`;
  const isClusterExpanded = expanded.has(clusterNavId);

  const toggle = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  // Build vmid → folder mapping
  const placementMap = new Map<number, string | null>(
    (placements ?? []).map((p) => [p.vmid, p.folderId]),
  );

  // Group resources by folder
  const vmsByFolder = new Map<string | null, Array<{ vmid: number; name: string; status: string; node: string }>>();
  for (const vm of (resources ?? [])) {
    const folderId = placementMap.get(vm.vmid) ?? null;
    const key = folderId;
    if (!vmsByFolder.has(key)) vmsByFolder.set(key, []);
    vmsByFolder.get(key)!.push({ vmid: vm.vmid, name: vm.name, status: vm.status, node: vm.node });
  }

  const allFolders = folders ?? [];
  const rootFolders = buildFolderTree(allFolders, null);
  const unassignedVms = vmsByFolder.get(null) ?? [];
  const templateVms = unassignedVms.filter((vm) => vm.name.startsWith('template-'));
  const regularUnassigned = unassignedVms.filter((vm) => !vm.name.startsWith('template-'));

  return (
    <>
      <DroppableNavRow
        id={clusterNavId}
        label={clusterName}
        depth={1}
        icon="🖥"
        status={clusterStatus}
        hasChildren
        expanded={isClusterExpanded}
        activeId={activeId}
        onSelect={onSelect}
        onToggle={() => toggle(clusterNavId)}
        onContextMenu={(e) => { e.preventDefault(); onClusterContextMenu(e, clusterId); }}
      />
      {isClusterExpanded && (
        <>
          <FolderSubtree
            folders={rootFolders}
            allFolders={allFolders}
            clusterId={clusterId}
            depth={2}
            onSelect={onSelect}
            activeId={activeId}
            expanded={expanded}
            onToggle={toggle}
            vmsByFolder={vmsByFolder}
            resources={resources ?? []}
            onFolderContextMenu={(e, folder) => onFolderContextMenu(e, folder, clusterId)}
            onVmContextMenu={onVmContextMenu}
            renamingTarget={renamingTarget}
            onRenameConfirm={onRenameConfirm}
            onRenameCancel={onRenameCancel}
            newSubfolderTarget={newSubfolderTarget}
            onNewSubfolderConfirm={onNewSubfolderConfirm}
            onNewSubfolderCancel={onNewSubfolderCancel}
          />

          {/* New root folder inline input (triggered from cluster ctx menu) */}
          {newRootFolderClusterId === clusterId && (
            <div style={{ paddingLeft: 2 * 14 + 24, paddingRight: 10, margin: '1px 6px' }}>
              <InlineFolderInput
                initialValue=""
                onConfirm={(name) => onNewRootFolderConfirm(clusterId, name)}
                onCancel={onNewRootFolderCancel}
              />
            </div>
          )}

          {/* Unassigned VMs (not templates) */}
          {regularUnassigned.map((vm) => (
            <DraggableVmRow
              key={vm.vmid}
              id={`inv-vm:${clusterId}:${vm.vmid}:${vm.node}`}
              label={vm.name}
              depth={2}
              status={vm.status}
              vmid={vm.vmid}
              activeId={activeId}
              onSelect={onSelect}
              onContextMenu={(e) => {
                e.preventDefault();
                onVmContextMenu(e, {
                  x: e.clientX, y: e.clientY,
                  clusterId, vmid: vm.vmid,
                  node: vm.node, vmName: vm.name, status: vm.status,
                });
              }}
            />
          ))}

          {/* Templates section */}
          {templateVms.length > 0 && (
            <>
              <NavRow
                id={`inv-templates:${clusterId}`}
                label="Templates"
                depth={2}
                icon="📄"
                bold
                hasChildren={templateVms.length > 0}
                expanded={expanded.has(`inv-templates:${clusterId}`)}
                onToggle={() => toggle(`inv-templates:${clusterId}`)}
                activeId={activeId}
                onSelect={() => {}}
              />
              {expanded.has(`inv-templates:${clusterId}`) && templateVms.map((vm) => (
                <NavRow
                  key={vm.vmid}
                  id={`inv-vm:${clusterId}:${vm.vmid}:${vm.node}`}
                  label={vm.name}
                  depth={3}
                  icon="💻"
                  status={vm.status}
                  vmid={vm.vmid}
                  activeId={activeId}
                  onSelect={onSelect}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    onVmContextMenu(e, {
                      x: e.clientX, y: e.clientY,
                      clusterId, vmid: vm.vmid,
                      node: vm.node, vmName: vm.name, status: vm.status,
                    });
                  }}
                />
              ))}
            </>
          )}
        </>
      )}
    </>
  );
}

function InventorySidebarTree({
  onSelect,
  activeId,
  onSelectionChange,
  onVmContextMenu,
}: {
  onSelect: (id: string) => void;
  activeId: string;
  onSelectionChange: (sel: SelectionState) => void;
  onVmContextMenu: (e: React.MouseEvent, vm: VmCtxMenuState) => void;
}) {
  const { data: clusters } = useClusters();
  const [rootExpanded, setRootExpanded] = useState(true);
  const [clusterCtxMenu, setClusterCtxMenu] = useState<{ x: number; y: number; clusterId: string } | null>(null);
  const [folderCtxMenu, setFolderCtxMenu] = useState<FolderCtxMenuState | null>(null);
  const [renamingTarget, setRenamingTarget] = useState<{ folderId: string; clusterId: string } | null>(null);
  const [newSubfolderTarget, setNewSubfolderTarget] = useState<{ parentId: string; clusterId: string } | null>(null);
  const [newRootFolderClusterId, setNewRootFolderClusterId] = useState<string | null>(null);

  const createFolder = useCreateFolder();
  const updateFolder = useUpdateFolder();
  const deleteFolder = useDeleteFolder();
  const moveVm = useMoveVm();

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const activeStr = String(active.id);
    const overStr = String(over.id);

    // Only handle VM → folder drops
    if (!activeStr.startsWith('inv-vm:')) return;

    const vmParts = activeStr.split(':'); // inv-vm:clusterId:vmid:node
    const clusterId = vmParts[1];
    const vmid = parseInt(vmParts[2], 10);

    let folderId: string | null = null;
    if (overStr.startsWith('inv-folder:')) {
      const folderParts = overStr.split(':'); // inv-folder:clusterId:folderId
      folderId = folderParts[2];
    } else if (overStr.startsWith('inv-cluster:')) {
      folderId = null; // drop to root = unassign
    } else {
      return;
    }

    moveVm.mutate({ clusterId, vmid, folderId });
  };

  const handleOpenNewRootFolder = (clusterId: string) => {
    setNewRootFolderClusterId(clusterId);
  };

  const handleNewRootFolder = (clusterId: string, name: string) => {
    createFolder.mutate({ clusterId, name, parentId: null });
    setNewRootFolderClusterId(null);
  };

  const handleNewSubfolder = (parentId: string, name: string) => {
    if (!newSubfolderTarget) return;
    createFolder.mutate({ clusterId: newSubfolderTarget.clusterId, name, parentId });
    setNewSubfolderTarget(null);
  };

  const handleRenameConfirm = (folderId: string, name: string) => {
    if (!renamingTarget) return;
    updateFolder.mutate({ clusterId: renamingTarget.clusterId, folderId, name });
    setRenamingTarget(null);
  };

  const handleDeleteFolder = () => {
    if (!folderCtxMenu) return;
    deleteFolder.mutate({ clusterId: folderCtxMenu.clusterId, folderId: folderCtxMenu.folder.id });
  };

  return (
    <DndContext onDragEnd={handleDragEnd}>
      <div className="nav-sidebar">
        <NavRow
          id="inventory-root"
          label="Inventory"
          depth={0}
          icon="☁"
          bold
          hasChildren
          expanded={rootExpanded}
          onToggle={() => setRootExpanded((v) => !v)}
          activeId={activeId}
          onSelect={onSelect}
        />
        {rootExpanded && (clusters ?? []).map((cluster) => (
          <ClusterInventoryRows
            key={cluster.id}
            clusterId={cluster.id}
            clusterName={cluster.name}
            clusterStatus={cluster.status}
            onSelect={onSelect}
            activeId={activeId}
            onClusterContextMenu={(e, clusterId) => {
              setFolderCtxMenu(null);
              setClusterCtxMenu({ x: e.clientX, y: e.clientY, clusterId });
            }}
            onFolderContextMenu={(e, folder, clusterId) => {
              e.preventDefault();
              setClusterCtxMenu(null);
              setFolderCtxMenu({ x: e.clientX, y: e.clientY, clusterId, folder });
            }}
            onVmContextMenu={onVmContextMenu}
            renamingTarget={renamingTarget}
            onRenameConfirm={handleRenameConfirm}
            onRenameCancel={() => setRenamingTarget(null)}
            newSubfolderTarget={newSubfolderTarget}
            onNewSubfolderConfirm={handleNewSubfolder}
            onNewSubfolderCancel={() => setNewSubfolderTarget(null)}
            newRootFolderClusterId={newRootFolderClusterId}
            onOpenNewRootFolder={handleOpenNewRootFolder}
            onNewRootFolderConfirm={handleNewRootFolder}
            onNewRootFolderCancel={() => setNewRootFolderClusterId(null)}
          />
        ))}
      </div>
      {clusterCtxMenu && (
        <ClusterInventoryContextMenu
          menu={clusterCtxMenu}
          onClose={() => setClusterCtxMenu(null)}
          onNewFolder={() => handleOpenNewRootFolder(clusterCtxMenu.clusterId)}
        />
      )}
      {folderCtxMenu && (
        <FolderContextMenu
          menu={folderCtxMenu}
          onClose={() => setFolderCtxMenu(null)}
          onRename={() => setRenamingTarget({ folderId: folderCtxMenu.folder.id, clusterId: folderCtxMenu.clusterId })}
          onNewSubfolder={() => setNewSubfolderTarget({ parentId: folderCtxMenu.folder.id, clusterId: folderCtxMenu.clusterId })}
          onDelete={handleDeleteFolder}
        />
      )}
    </DndContext>
  );
}

// ─── Sidebar content (perspective-aware) ──────────────────────────────────

function AppSidebarContent({
  perspective,
  onSelect,
  activeId,
  searchQuery,
  onNodeContextMenu,
  onVmContextMenu,
  onSelectionChange,
}: {
  perspective: Perspective;
  onSelect: (id: string) => void;
  activeId: string;
  searchQuery: string;
  onNodeContextMenu: (e: React.MouseEvent, clusterId: string, nodeName: string) => void;
  onVmContextMenu: (e: React.MouseEvent, vm: VmCtxMenuState) => void;
  onSelectionChange: (sel: SelectionState) => void;
}) {
  return (
    <>
      {perspective === 'infra' && (
        <InfraSidebarTree
          onSelect={onSelect}
          activeId={activeId}
          searchQuery={searchQuery}
          onNodeContextMenu={onNodeContextMenu}
          onVmContextMenu={onVmContextMenu}
        />
      )}
      {perspective === 'inventory' && (
        <InventorySidebarTree
          onSelect={onSelect}
          activeId={activeId}
          searchQuery={searchQuery}
          onSelectionChange={onSelectionChange}
          onVmContextMenu={onVmContextMenu}
        />
      )}
      {perspective === 'storage' && <StorageSidebarTree onSelect={onSelect} activeId={activeId} />}
      {perspective === 'network' && <NetworkSidebarTree onSelect={onSelect} activeId={activeId} />}
      {perspective === 'paas' && <PaaSSidebarTree onSelect={onSelect} activeId={activeId} />}
      <div className="nav-separator" />
      <NavRow id="settings" label="Settings" depth={0} icon="⚙" activeId={activeId} onSelect={onSelect} />
    </>
  );
}

// ─── Main Content Area ────────────────────────────────────────────────────

function MainContent({
  selection,
  onSelectionChange,
}: {
  selection: SelectionState;
  onSelectionChange: (sel: SelectionState) => void;
}) {
  return (
    <Suspense fallback={<Spinner size="xl" />}>
      {selection.kind === 'root' && (
        <RootView onClusterSelect={(id) => onSelectionChange({ kind: 'cluster', clusterId: id })} />
      )}
      {selection.kind === 'cluster' && (
        <ClusterView
          clusterId={selection.clusterId}
          onVmSelect={(vmid, node) =>
            onSelectionChange({ kind: 'vm', clusterId: selection.clusterId, vmid, node })
          }
        />
      )}
      {selection.kind === 'node' && (
        <NodeView clusterId={selection.clusterId} nodeName={selection.nodeName} />
      )}
      {selection.kind === 'vm' && (
        <VmView
          clusterId={selection.clusterId}
          vmid={selection.vmid}
          node={selection.node}
          onBack={() => onSelectionChange({ kind: 'cluster', clusterId: selection.clusterId })}
        />
      )}
      {(selection.kind === 'storage-root' || selection.kind === 'storage-cluster' || selection.kind === 'storage-pool') && (
        <StorageView selection={selection} />
      )}
      {(selection.kind === 'network-root' || selection.kind === 'network-cluster') && (
        <NetworkView selection={selection} />
      )}
      {selection.kind === 'paas-root' && <PaaSView />}
      {(selection.kind === 'inventory-root' || selection.kind === 'inventory-cluster' ||
        selection.kind === 'inventory-folder' || selection.kind === 'inventory-vm') && (
        <InventoryView selection={selection} onSelectionChange={onSelectionChange} />
      )}
      {selection.kind === 'settings' && <SettingsPage />}
    </Suspense>
  );
}

// ─── Task tracking ────────────────────────────────────────────────────────

export interface TrackedTask {
  taskId: string;
  label: string;
  clusterId: string;
  status: 'running' | 'completed' | 'failed';
  startedAt: number;
}

// ─── Bottom Tasks Panel ───────────────────────────────────────────────────

function TaskStatusIcon({ status }: { status: TrackedTask['status'] }) {
  if (status === 'running') {
    return (
      <span style={{
        display: 'inline-block', width: 10, height: 10, borderRadius: '50%',
        border: '2px solid #06c', borderTopColor: 'transparent',
        animation: 'spin 0.7s linear infinite', flexShrink: 0,
      }} />
    );
  }
  if (status === 'completed') {
    return <span style={{ color: '#3e8635', fontWeight: 700, flexShrink: 0 }}>✓</span>;
  }
  return <span style={{ color: '#c9190b', fontWeight: 700, flexShrink: 0 }}>✗</span>;
}

function BottomTasksPanel({ tasks }: { tasks: TrackedTask[] }) {
  const [isOpen, setIsOpen] = useState(false);
  const prevLen = useRef(tasks.length);

  // Auto-open when a new task is added
  useEffect(() => {
    if (tasks.length > prevLen.current) setIsOpen(true);
    prevLen.current = tasks.length;
  }, [tasks.length]);

  const running = tasks.filter((t) => t.status === 'running').length;

  return (
    <div style={{
      position: 'fixed', bottom: 0, left: 0, right: 0,
      height: isOpen ? 200 : 32, background: '#1b1d21',
      borderTop: '1px solid rgba(255,255,255,0.12)', zIndex: 200,
      transition: 'height 0.2s ease', overflow: 'hidden',
      display: 'flex', flexDirection: 'column',
    }}>
      {/* Header bar */}
      <div style={{
        display: 'flex', alignItems: 'center', padding: '0 16px', height: 32, flexShrink: 0,
        cursor: 'pointer', userSelect: 'none', fontSize: '0.75rem', fontWeight: 600,
        color: '#8a8d90', gap: 8,
      }} onClick={() => setIsOpen((o) => !o)}>
        <span style={{ fontSize: '0.55rem' }}>{isOpen ? '▼' : '▲'}</span>
        <span>Recent Tasks</span>
        {running > 0 && (
          <span style={{
            background: '#06c', color: '#fff', borderRadius: 10,
            padding: '1px 7px', fontSize: '0.7rem', fontWeight: 700,
          }}>
            {running} running
          </span>
        )}
      </div>

      {/* Task list */}
      <div style={{ overflowY: 'auto', flex: 1 }}>
        {tasks.length === 0 ? (
          <div style={{ padding: '8px 16px', fontSize: '0.8rem', color: '#6a6e73' }}>
            No recent tasks.
          </div>
        ) : (
          [...tasks].reverse().map((task) => (
            <div key={task.taskId} style={{
              display: 'flex', alignItems: 'center', gap: 10,
              padding: '5px 16px', fontSize: '0.8rem', color: '#e0e0e0',
              borderBottom: '1px solid rgba(255,255,255,0.05)',
            }}>
              <TaskStatusIcon status={task.status} />
              <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {task.label}
              </span>
              <span style={{ color: '#6a6e73', fontSize: '0.72rem', flexShrink: 0 }}>
                {new Date(task.startedAt).toLocaleTimeString()}
              </span>
            </div>
          ))
        )}
      </div>

      {/* Spinner keyframe — injected once */}
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}

// ─── App Masthead ─────────────────────────────────────────────────────────

function AppMasthead({
  onSidebarToggle,
  onRefresh,
  searchQuery,
  onSearchChange,
}: {
  onSidebarToggle: () => void;
  onRefresh: () => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
}) {
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const username = getUsernameFromToken();

  const handleSignOut = () => {
    localStorage.removeItem('auth_token');
    window.location.href = '/login';
  };

  return (
    <Masthead>
      <MastheadToggle>
        <Button variant="plain" onClick={onSidebarToggle} aria-label="Toggle navigation">
          <BarsIcon />
        </Button>
      </MastheadToggle>
      <MastheadMain>
        <MastheadBrand>
          <span style={{ fontWeight: 700, fontSize: '1.1rem' }}>Cloud Manager</span>
        </MastheadBrand>
      </MastheadMain>
      <MastheadContent>
        <Toolbar>
          <ToolbarContent>
            <ToolbarItem style={{ flex: 1 }}>
              <TextInput
                placeholder="Search clusters, VMs…"
                aria-label="Global search"
                style={{ maxWidth: 400 }}
                value={searchQuery}
                onChange={(_e, val) => onSearchChange(val)}
              />
            </ToolbarItem>
            <ToolbarItem>
              <Button variant="plain" aria-label="Refresh" onClick={onRefresh}>
                <SyncAltIcon />
              </Button>
            </ToolbarItem>
            <ToolbarItem>
              <Dropdown
                isOpen={userMenuOpen}
                onOpenChange={setUserMenuOpen}
                toggle={(toggleRef: React.Ref<MenuToggleElement>) => (
                  <MenuToggle ref={toggleRef} onClick={() => setUserMenuOpen((o) => !o)}
                    isExpanded={userMenuOpen} icon={<UserIcon />}>
                    {username}
                  </MenuToggle>
                )}
              >
                <DropdownList>
                  <DropdownItem key="settings" icon={<CogIcon />} onClick={() => setUserMenuOpen(false)}>
                    Settings
                  </DropdownItem>
                  <DropdownItem key="signout" icon={<SignOutAltIcon />} onClick={handleSignOut}>
                    Sign Out
                  </DropdownItem>
                </DropdownList>
              </Dropdown>
            </ToolbarItem>
          </ToolbarContent>
        </Toolbar>
      </MastheadContent>
    </Masthead>
  );
}

// ─── AppShell root ────────────────────────────────────────────────────────

export function AppShell() {
  const persisted = loadPersisted();
  const [perspective, setPerspective] = useState<Perspective>(persisted.perspective);
  const [selection, setSelection] = useState<SelectionState>(persisted.selection);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [ctxMenu, setCtxMenu] = useState<CtxMenuState | null>(null);
  const [vmCtxMenu, setVmCtxMenu] = useState<VmCtxMenuState | null>(null);
  const [createVmFor, setCreateVmFor] = useState<{ clusterId: string; nodeName: string } | null>(null);
  const [cloneVmFor, setCloneVmFor] = useState<{ clusterId: string; nodeName: string } | null>(null);
  const [tasks, setTasks] = useState<TrackedTask[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const vmAction = useVmAction();

  const handleTaskCreated = useCallback((task: { taskId: string; label: string; clusterId: string }) => {
    setTasks((prev) => [...prev, { ...task, status: 'running', startedAt: Date.now() }]);

    const unsub = wsManager.subscribe(`tasks.${task.taskId}`, (msg: WSServerMessage) => {
      const payload = msg.payload as { status?: string };
      const s = payload.status;
      if (s === 'completed' || s === 'failed') {
        setTasks((prev) =>
          prev.map((t) => t.taskId === task.taskId ? { ...t, status: s } : t),
        );
        unsub();
      }
    });
  }, []);

  const handleVmAction = useCallback(async (clusterId: string, vmid: number, action: VmActionType) => {
    try {
      const result = await vmAction.mutateAsync({ clusterId, vmid, action: { action } });
      handleTaskCreated({ taskId: result.taskId, label: `${action} #${vmid}`, clusterId });
    } catch {
      // error state available via vmAction.error
    }
  }, [vmAction, handleTaskCreated]);

  useEffect(() => {
    try {
      sessionStorage.setItem(PERSPECTIVE_KEY, perspective);
    } catch { /* ignore */ }
  }, [perspective]);

  useEffect(() => {
    try {
      sessionStorage.setItem(SELECTION_KEY, selectionToId(selection));
    } catch { /* ignore */ }
  }, [selection]);

  const handlePerspectiveChange = (p: Perspective) => {
    setPerspective(p);
    setSelection(perspectiveRootSelection(p));
  };

  const handleSelect = (id: string) => {
    setSelection(parseSelectionId(id));
  };

  const handleRefresh = () => window.location.reload();

  const sidebar = (
    <PageSidebar isSidebarOpen={sidebarOpen}>
      <PageSidebarBody>
        <PerspectiveSwitcher current={perspective} onChange={handlePerspectiveChange} />
        <AppSidebarContent
          perspective={perspective}
          onSelect={handleSelect}
          activeId={selectionToId(selection)}
          searchQuery={searchQuery}
          onNodeContextMenu={(e, clusterId, nodeName) => {
            setVmCtxMenu(null);
            setCtxMenu({ x: e.clientX, y: e.clientY, clusterId, nodeName });
          }}
          onVmContextMenu={(_e, vm) => {
            setCtxMenu(null);
            setVmCtxMenu(vm);
          }}
          onSelectionChange={setSelection}
        />
      </PageSidebarBody>
    </PageSidebar>
  );

  const masthead = (
    <AppMasthead
      onSidebarToggle={() => setSidebarOpen((o) => !o)}
      onRefresh={handleRefresh}
      searchQuery={searchQuery}
      onSearchChange={setSearchQuery}
    />
  );

  return (
    <TaskContext.Provider value={handleTaskCreated}>
    <div style={{ paddingBottom: 32 }}>
      <Page header={masthead} sidebar={sidebar} isManagedSidebar={false}>
        <PageSection style={{ minHeight: 'calc(100vh - 76px - 32px)' }}>
          <MainContent selection={selection} onSelectionChange={setSelection} />
        </PageSection>
      </Page>
      <BottomTasksPanel tasks={tasks} />
      {ctxMenu && (
        <NodeContextMenu
          menu={ctxMenu}
          onClose={() => setCtxMenu(null)}
          onCreateVm={() => setCreateVmFor({ clusterId: ctxMenu.clusterId, nodeName: ctxMenu.nodeName })}
          onCloneVm={() => setCloneVmFor({ clusterId: ctxMenu.clusterId, nodeName: ctxMenu.nodeName })}
        />
      )}
      {vmCtxMenu && (
        <VmContextMenu menu={vmCtxMenu} onClose={() => setVmCtxMenu(null)} onAction={handleVmAction} />
      )}
      {createVmFor && (
        <Suspense fallback={null}>
          <CreateVmDialog
            clusterId={createVmFor.clusterId}
            nodeName={createVmFor.nodeName}
            onClose={() => setCreateVmFor(null)}
            onTaskCreated={handleTaskCreated}
          />
        </Suspense>
      )}
      {cloneVmFor && (
        <Suspense fallback={null}>
          <CloneVmDialog
            clusterId={cloneVmFor.clusterId}
            nodeName={cloneVmFor.nodeName}
            onClose={() => setCloneVmFor(null)}
            onTaskCreated={handleTaskCreated}
          />
        </Suspense>
      )}
    </div>
    </TaskContext.Provider>
  );
}
