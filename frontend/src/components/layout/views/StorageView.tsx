import { useState, useRef, useCallback } from 'react';
import {
  Spinner,
  Label,
  Button,
  Alert,
  Tabs,
  Tab,
  TabTitleText,
  Modal,
  ModalVariant,
  Form,
  FormGroup,
  TextInput,
  ActionGroup,
} from '@patternfly/react-core';
import { Table, Thead, Tbody, Tr, Th, Td } from '@patternfly/react-table';
import {
  useClusterStorages,
  useStorageContent,
  useDeleteStorage,
  useDeleteStorageContent,
  useDownloadFromUrl,
  useUploadFile,
  useClusters,
  useNodes,
} from '@/features/clusters/api';
import type { ClusterStorage, StorageContentItem } from '@/features/clusters/api';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';

// ─── Helpers ──────────────────────────────────────────────────────────────

function UsageBar({ usedGB, totalGB }: { usedGB: number; totalGB: number }) {
  const pct = totalGB > 0 ? Math.round((usedGB / totalGB) * 100) : 0;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <div style={{ width: 80, height: 6, background: '#d2d2d2', borderRadius: 3, overflow: 'hidden' }}>
        <div
          style={{
            height: '100%',
            width: `${pct}%`,
            background: pct > 90 ? '#c9190b' : pct > 70 ? '#f0ab00' : '#06c',
            borderRadius: 3,
          }}
        />
      </div>
      <span style={{ fontSize: '0.78rem', color: '#6c737a', whiteSpace: 'nowrap' }}>
        {usedGB.toFixed(1)} / {totalGB.toFixed(1)} GB
      </span>
    </div>
  );
}

function typeColor(type: string): 'blue' | 'cyan' | 'purple' | 'orange' | 'grey' {
  if (type === 'dir') return 'grey';
  if (type === 'nfs' || type === 'cifs') return 'blue';
  if (type === 'lvm' || type === 'lvmthin') return 'cyan';
  if (type === 'zfspool' || type === 'btrfs') return 'purple';
  if (type === 'rbd' || type === 'cephfs') return 'orange';
  return 'grey';
}

// ─── Download-from-URL modal ───────────────────────────────────────────────

function DownloadUrlModal({
  open,
  onClose,
  clusterId,
  node,
  storageId,
}: {
  open: boolean;
  onClose: () => void;
  clusterId: string;
  node: string;
  storageId: string;
}) {
  const download = useDownloadFromUrl();
  const [url, setUrl] = useState('');
  const [filename, setFilename] = useState('');
  const [contentType, setContentType] = useState('iso');

  const handleSubmit = async () => {
    if (!url || !filename) return;
    await download.mutateAsync({ clusterId, node, storageId, url, filename, content: contentType });
    setUrl('');
    setFilename('');
    onClose();
  };

  return (
    <Modal
      isOpen={open}
      onClose={onClose}
      title="Download from URL"
      variant={ModalVariant.small}
    >
      <Form>
        <FormGroup label="URL" fieldId="dl-url" isRequired>
          <TextInput
            id="dl-url"
            value={url}
            onChange={(_e, v) => {
              setUrl(v);
              if (!filename) {
                const parts = v.split('/');
                const last = parts[parts.length - 1];
                if (last) setFilename(last.split('?')[0]);
              }
            }}
            placeholder="https://example.com/image.iso"
          />
        </FormGroup>
        <FormGroup label="Filename" fieldId="dl-filename" isRequired>
          <TextInput
            id="dl-filename"
            value={filename}
            onChange={(_e, v) => setFilename(v)}
            placeholder="image.iso"
          />
        </FormGroup>
        <FormGroup label="Content type" fieldId="dl-content">
          <select
            id="dl-content"
            value={contentType}
            onChange={(e) => setContentType(e.target.value)}
            style={{ width: '100%', padding: '0.375rem 0.75rem', border: '1px solid #d2d2d2', borderRadius: 4 }}
          >
            <option value="iso">ISO image</option>
            <option value="vztmpl">Container template</option>
          </select>
        </FormGroup>
        {download.error && (
          <Alert variant="danger" isInline title={(download.error as Error).message} />
        )}
        <ActionGroup>
          <Button
            variant="primary"
            onClick={() => void handleSubmit()}
            isLoading={download.isPending}
            isDisabled={download.isPending || !url || !filename}
          >
            Download
          </Button>
          <Button variant="link" onClick={onClose}>Cancel</Button>
        </ActionGroup>
      </Form>
    </Modal>
  );
}

// ─── Upload File Modal ────────────────────────────────────────────────────

function UploadFileModal({
  open,
  onClose,
  clusterId,
  node,
  storageId,
}: {
  open: boolean;
  onClose: () => void;
  clusterId: string;
  node: string;
  storageId: string;
}) {
  const upload = useUploadFile();
  const [file, setFile] = useState<File | null>(null);
  const [contentType, setContentType] = useState('iso');
  const [isDragging, setIsDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const dropped = e.dataTransfer.files[0];
    if (dropped) setFile(dropped);
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback(() => setIsDragging(false), []);

  const handleSubmit = async () => {
    if (!file) return;
    await upload.mutateAsync({ clusterId, node, storageId, file, contentType });
    setFile(null);
    onClose();
  };

  const handleClose = () => {
    setFile(null);
    upload.reset();
    onClose();
  };

  return (
    <Modal isOpen={open} onClose={handleClose} title="Upload file" variant={ModalVariant.small}>
      <Form>
        {/* Drop zone */}
        <div
          onClick={() => inputRef.current?.click()}
          onDrop={handleDrop}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          style={{
            border: `2px dashed ${isDragging ? '#06c' : '#d2d2d2'}`,
            borderRadius: 8,
            padding: '2rem',
            textAlign: 'center',
            cursor: 'pointer',
            background: isDragging ? '#f0f7ff' : '#fafafa',
            transition: 'all 0.15s ease',
          }}
        >
          <input
            ref={inputRef}
            type="file"
            style={{ display: 'none' }}
            onChange={(e) => { const f = e.target.files?.[0]; if (f) setFile(f); }}
          />
          {file ? (
            <div>
              <div style={{ fontWeight: 600, fontSize: '0.9rem', marginBottom: 4 }}>{file.name}</div>
              <div style={{ fontSize: '0.78rem', color: '#6c737a' }}>
                {(file.size / 1024 / 1024).toFixed(1)} MB · click to change
              </div>
            </div>
          ) : (
            <div>
              <div style={{ fontSize: '0.9rem', color: '#6c737a', marginBottom: 4 }}>
                Drag &amp; drop a file here, or click to browse
              </div>
              <div style={{ fontSize: '0.75rem', color: '#8a8d90' }}>ISO images, container templates, backups…</div>
            </div>
          )}
        </div>

        <FormGroup label="Content type" fieldId="up-content">
          <select
            id="up-content"
            value={contentType}
            onChange={(e) => setContentType(e.target.value)}
            style={{ width: '100%', padding: '0.375rem 0.75rem', border: '1px solid #d2d2d2', borderRadius: 4 }}
          >
            <option value="iso">ISO image</option>
            <option value="vztmpl">Container template</option>
            <option value="backup">Backup</option>
          </select>
        </FormGroup>

        {upload.isPending && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.85rem', color: '#6c737a' }}>
            <Spinner size="sm" />
            Uploading… this may take a while for large files.
          </div>
        )}

        {upload.error && (
          <Alert variant="danger" isInline title={(upload.error as Error).message} />
        )}

        <ActionGroup>
          <Button
            variant="primary"
            onClick={() => void handleSubmit()}
            isLoading={upload.isPending}
            isDisabled={upload.isPending || !file}
          >
            Upload
          </Button>
          <Button variant="link" onClick={handleClose} isDisabled={upload.isPending}>
            Cancel
          </Button>
        </ActionGroup>
      </Form>
    </Modal>
  );
}

// ─── Content tab ──────────────────────────────────────────────────────────

function ContentTab({
  clusterId,
  node,
  storageId,
}: {
  clusterId: string;
  node: string;
  storageId: string;
}) {
  const { data: items, isLoading, error } = useStorageContent(clusterId, node, storageId);
  const deleteContent = useDeleteStorageContent();
  const [deletingVolid, setDeletingVolid] = useState<string | null>(null);
  const [showDownload, setShowDownload] = useState(false);
  const [showUpload, setShowUpload] = useState(false);

  if (isLoading) return <Spinner size="md" />;
  if (error) return <Alert variant="danger" isInline title="Failed to load content" />;

  const list = items ?? [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
        <Button variant="secondary" size="sm" onClick={() => setShowUpload(true)}>
          Upload file
        </Button>
        <Button variant="primary" size="sm" onClick={() => setShowDownload(true)}>
          Download from URL
        </Button>
      </div>

      {list.length === 0 ? (
        <div style={{ color: '#6c737a', fontSize: '0.85rem', padding: '2rem 0', textAlign: 'center' }}>
          No content found in this storage.
        </div>
      ) : (
        <Table aria-label="Storage content" variant="compact">
          <Thead>
            <Tr>
              <Th>Name</Th>
              <Th>Type</Th>
              <Th>Format</Th>
              <Th>Size</Th>
              <Th>VM ID</Th>
              <Th>Created</Th>
              <Th>Actions</Th>
            </Tr>
          </Thead>
          <Tbody>
            {list.map((item: StorageContentItem) => (
              <Tr key={item.volid}>
                <Td>
                  <span style={{ fontFamily: 'monospace', fontSize: '0.82rem' }}>{item.name}</span>
                </Td>
                <Td><Label isCompact color="grey">{item.content}</Label></Td>
                <Td style={{ color: '#6c737a', fontSize: '0.82rem' }}>{item.format}</Td>
                <Td style={{ fontSize: '0.82rem' }}>
                  {item.sizeGB != null ? `${item.sizeGB} GB` : '—'}
                </Td>
                <Td style={{ color: '#6c737a', fontSize: '0.82rem' }}>{item.vmid ?? '—'}</Td>
                <Td style={{ color: '#6c737a', fontSize: '0.82rem' }}>
                  {item.ctime ? new Date(item.ctime).toLocaleDateString() : '—'}
                </Td>
                <Td>
                  <Button
                    variant="link"
                    isInline
                    style={{ color: '#c9190b', fontSize: '0.82rem' }}
                    onClick={() => setDeletingVolid(item.volid)}
                  >
                    Delete
                  </Button>
                </Td>
              </Tr>
            ))}
          </Tbody>
        </Table>
      )}

      <UploadFileModal
        open={showUpload}
        onClose={() => setShowUpload(false)}
        clusterId={clusterId}
        node={node}
        storageId={storageId}
      />

      <DownloadUrlModal
        open={showDownload}
        onClose={() => setShowDownload(false)}
        clusterId={clusterId}
        node={node}
        storageId={storageId}
      />

      <ConfirmDialog
        open={!!deletingVolid}
        onOpenChange={(o) => !o && setDeletingVolid(null)}
        title="Delete content?"
        description={`This will permanently delete "${deletingVolid}" from the storage. This cannot be undone.`}
        confirmLabel="Delete"
        variant="destructive"
        onConfirm={async () => {
          if (!deletingVolid) return;
          await deleteContent.mutateAsync({ clusterId, node, storageId, volid: deletingVolid });
          setDeletingVolid(null);
        }}
      />
    </div>
  );
}

// ─── Overview tab ─────────────────────────────────────────────────────────

function OverviewTab({ storage }: { storage: ClusterStorage }) {
  const rows = [
    { label: 'Type', value: <Label isCompact color={typeColor(storage.type)}>{storage.type}</Label> },
    { label: 'Path / Pool', value: storage.path ?? '—' },
    { label: 'Shared', value: storage.shared ? 'Yes (shared across nodes)' : 'No (local)' },
    { label: 'Status', value: <Label isCompact color={storage.enabled ? 'green' : 'grey'}>{storage.enabled ? 'Active' : 'Disabled'}</Label> },
    {
      label: 'Content types',
      value: (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
          {storage.content.map((c) => <Label key={c} isCompact color="grey">{c}</Label>)}
        </div>
      ),
    },
    {
      label: 'Available nodes',
      value: storage.nodes ? storage.nodes.join(', ') : 'All nodes',
    },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      {/* Usage */}
      {storage.usage && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            gap: 12,
          }}
        >
          {[
            { label: 'Used', value: `${storage.usage.usedGB.toFixed(1)} GB` },
            { label: 'Available', value: `${storage.usage.availGB.toFixed(1)} GB` },
            { label: 'Total', value: `${storage.usage.totalGB.toFixed(1)} GB` },
          ].map(({ label, value }) => (
            <div
              key={label}
              style={{
                background: '#fff',
                border: '1px solid #d2d2d2',
                borderRadius: 8,
                padding: '12px 16px',
              }}
            >
              <div style={{ fontSize: '0.72rem', color: '#8a8d90', marginBottom: 4, textTransform: 'uppercase', letterSpacing: '0.06em' }}>{label}</div>
              <div style={{ fontSize: '1.25rem', fontWeight: 700 }}>{value}</div>
            </div>
          ))}
        </div>
      )}
      {storage.usage && (
        <UsageBar usedGB={storage.usage.usedGB} totalGB={storage.usage.totalGB} />
      )}

      {/* Properties */}
      <div style={{ background: '#fff', border: '1px solid #d2d2d2', borderRadius: 8, overflow: 'hidden' }}>
        {rows.map(({ label, value }, i) => (
          <div
            key={label}
            style={{
              display: 'grid',
              gridTemplateColumns: '160px 1fr',
              padding: '10px 16px',
              borderBottom: i < rows.length - 1 ? '1px solid #f0f0f0' : 'none',
              alignItems: 'center',
            }}
          >
            <span style={{ fontSize: '0.78rem', color: '#6a6e73', fontWeight: 500 }}>{label}</span>
            <span style={{ fontSize: '0.875rem' }}>{value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Storage Pool View (tabbed) ────────────────────────────────────────────

function StoragePoolView({
  clusterId,
  storageId,
}: {
  clusterId: string;
  storageId: string;
}) {
  const { data: storages, isLoading } = useClusterStorages(clusterId);
  const { data: nodes } = useNodes(clusterId);
  const { data: clusters } = useClusters();
  const [activeTab, setActiveTab] = useState<number | string>(0);

  const storage = storages?.find((s) => s.id === storageId);
  const cluster = clusters?.find((c) => c.id === clusterId);
  const firstOnlineNode = nodes?.find((n) => n.status === 'online')?.name ?? '';

  if (isLoading) return <Spinner size="md" />;
  if (!storage) return <div style={{ color: '#6c737a' }}>Storage pool not found.</div>;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <span style={{ fontSize: '1.1rem', fontWeight: 700 }}>{storageId}</span>
        <Label isCompact color={typeColor(storage.type)}>{storage.type}</Label>
        <Label isCompact color={storage.enabled ? 'green' : 'grey'}>{storage.enabled ? 'Active' : 'Disabled'}</Label>
        {cluster && (
          <span style={{ fontSize: '0.8rem', color: '#6c737a' }}>· {cluster.name}</span>
        )}
      </div>

      <Tabs activeKey={activeTab} onSelect={(_e, k) => setActiveTab(k)} aria-label="Storage tabs">
        <Tab eventKey={0} title={<TabTitleText>Overview</TabTitleText>}>
          <div style={{ paddingTop: '1rem' }}>
            <OverviewTab storage={storage} />
          </div>
        </Tab>
        <Tab eventKey={1} title={<TabTitleText>Content</TabTitleText>}>
          <div style={{ paddingTop: '1rem' }}>
            {firstOnlineNode ? (
              <ContentTab clusterId={clusterId} node={firstOnlineNode} storageId={storageId} />
            ) : (
              <div style={{ color: '#6c737a', fontSize: '0.85rem' }}>No online nodes available.</div>
            )}
          </div>
        </Tab>
      </Tabs>
    </div>
  );
}

// ─── Cluster-level list (when cluster selected, not a specific pool) ───────

function ClusterStoragePanel({ clusterId }: { clusterId: string }) {
  const { data: storages, isLoading, error } = useClusterStorages(clusterId);
  const deleteStorage = useDeleteStorage();
  const [deletingStorage, setDeletingStorage] = useState<string | null>(null);

  if (isLoading) return <Spinner size="md" />;
  if (error) return <Alert variant="danger" isInline title="Failed to load storage" />;

  const list = storages ?? [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      <Table aria-label="Storage pools" variant="compact">
        <Thead>
          <Tr>
            <Th>Name</Th>
            <Th>Type</Th>
            <Th>Content</Th>
            <Th>Usage</Th>
            <Th>Shared</Th>
            <Th>Status</Th>
            <Th>Actions</Th>
          </Tr>
        </Thead>
        <Tbody>
          {list.map((s) => (
            <Tr key={s.id}>
              <Td>
                <span style={{ fontWeight: 600, fontSize: '0.875rem' }}>{s.id}</span>
              </Td>
              <Td><Label isCompact color={typeColor(s.type)}>{s.type}</Label></Td>
              <Td>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                  {s.content.map((c) => <Label key={c} isCompact color="grey" style={{ fontSize: '0.7rem' }}>{c}</Label>)}
                </div>
              </Td>
              <Td>
                {s.usage ? (
                  <UsageBar usedGB={s.usage.usedGB} totalGB={s.usage.totalGB} />
                ) : (
                  <span style={{ color: '#6c737a', fontSize: '0.82rem' }}>—</span>
                )}
              </Td>
              <Td><Label isCompact color={s.shared ? 'blue' : 'grey'}>{s.shared ? 'Shared' : 'Local'}</Label></Td>
              <Td><Label isCompact color={s.enabled ? 'green' : 'grey'}>{s.enabled ? 'Active' : 'Disabled'}</Label></Td>
              <Td>
                <Button variant="link" isInline style={{ color: '#c9190b', fontSize: '0.82rem' }} onClick={() => setDeletingStorage(s.id)}>
                  Remove
                </Button>
              </Td>
            </Tr>
          ))}
        </Tbody>
      </Table>

      <ConfirmDialog
        open={!!deletingStorage}
        onOpenChange={(o) => !o && setDeletingStorage(null)}
        title={`Remove storage "${deletingStorage}"?`}
        description="This removes the storage configuration from Proxmox. The underlying data is NOT deleted."
        confirmLabel="Remove"
        variant="destructive"
        onConfirm={async () => {
          if (!deletingStorage) return;
          await deleteStorage.mutateAsync({ clusterId, storageId: deletingStorage });
          setDeletingStorage(null);
        }}
      />
    </div>
  );
}

// ─── Exported types + view ─────────────────────────────────────────────────

export type StorageSelection =
  | { kind: 'storage-root' }
  | { kind: 'storage-cluster'; clusterId: string }
  | { kind: 'storage-pool'; clusterId: string; storageId: string };

export function StorageView({ selection }: { selection: StorageSelection }) {
  const { data: clusters } = useClusters();

  if (selection.kind === 'storage-root') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <div style={{ fontSize: '1.1rem', fontWeight: 700 }}>Storage</div>
        <div style={{ fontSize: '0.85rem', color: '#6c737a' }}>
          Select a cluster in the sidebar to view its storage pools.
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {(clusters ?? []).map((c) => (
            <div
              key={c.id}
              style={{ padding: '10px 16px', background: '#fff', border: '1px solid #d2d2d2', borderRadius: 6, display: 'flex', alignItems: 'center', gap: 12 }}
            >
              <span style={{ fontWeight: 600 }}>{c.name}</span>
              <Label isCompact color={c.status === 'connected' ? 'green' : 'grey'}>{c.status}</Label>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (selection.kind === 'storage-pool') {
    return <StoragePoolView clusterId={selection.clusterId} storageId={selection.storageId} />;
  }

  // storage-cluster
  const cluster = clusters?.find((c) => c.id === selection.clusterId);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <span style={{ fontSize: '1.1rem', fontWeight: 700 }}>Storage — {cluster?.name ?? selection.clusterId}</span>
        {cluster && <Label isCompact color={cluster.status === 'connected' ? 'green' : 'grey'}>{cluster.status}</Label>}
      </div>
      <ClusterStoragePanel clusterId={selection.clusterId} />
    </div>
  );
}
