import { useState, useEffect } from 'react';
import { Spinner, FormSelect, FormSelectOption, FormGroup } from '@patternfly/react-core';
import { useClusters } from '@/features/clusters/api';
import { CatalogPage } from '@/features/paas/CatalogPage';
import { ProvisionForm } from '@/features/paas/ProvisionForm';
import { ServiceListPage } from '@/features/paas/ServiceListPage';
import { ServiceDetailPage } from '@/features/paas/ServiceDetailPage';

type View = 'list' | 'catalog' | 'provision' | 'detail';

export function PaaSView() {
  const { data: clusters, isLoading: clustersLoading } = useClusters();
  const [clusterId, setClusterId] = useState<string>('');
  const [view, setView] = useState<View>('list');
  const [selectedPluginType, setSelectedPluginType] = useState('');
  const [selectedServiceId, setSelectedServiceId] = useState('');

  // Auto-select first cluster
  useEffect(() => {
    if (clusters?.length && !clusterId) {
      setClusterId(clusters[0].id);
    }
  }, [clusters, clusterId]);

  if (clustersLoading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', padding: '4rem' }}>
        <Spinner size="xl" />
      </div>
    );
  }

  if (!clusters?.length) {
    return (
      <div
        style={{
          padding: '3rem 2rem',
          textAlign: 'center',
          border: '1px dashed #d2d2d2',
          borderRadius: 8,
          color: '#6c737a',
          background: '#fff',
        }}
      >
        <div style={{ fontSize: '2rem', marginBottom: 8 }}>⚡</div>
        <div style={{ fontWeight: 600, marginBottom: 4 }}>No Clusters Available</div>
        <div style={{ fontSize: '0.85rem' }}>
          Add a Proxmox cluster first to provision PaaS services.
        </div>
      </div>
    );
  }

  if (!clusterId) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', padding: '4rem' }}>
        <Spinner size="xl" />
      </div>
    );
  }

  if (view === 'catalog') {
    return (
      <CatalogPage
        onSelectPlugin={(pt) => {
          setSelectedPluginType(pt);
          setView('provision');
        }}
        onBack={() => setView('list')}
      />
    );
  }

  if (view === 'provision' && selectedPluginType) {
    return (
      <ProvisionForm
        clusterId={clusterId}
        pluginType={selectedPluginType}
        onClose={() => setView('list')}
        onProvisioned={(id) => {
          setSelectedServiceId(id);
          setView('detail');
        }}
      />
    );
  }

  if (view === 'detail' && selectedServiceId) {
    return (
      <ServiceDetailPage
        clusterId={clusterId}
        serviceId={selectedServiceId}
        onBack={() => setView('list')}
      />
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      {clusters.length > 1 && (
        <FormGroup label="Cluster" fieldId="paas-cluster-select">
          <FormSelect
            id="paas-cluster-select"
            value={clusterId}
            onChange={(_e, val) => {
              setClusterId(val);
              setView('list');
              setSelectedServiceId('');
              setSelectedPluginType('');
            }}
            aria-label="Select cluster"
            style={{ maxWidth: 320 }}
          >
            {clusters.map((c) => (
              <FormSelectOption key={c.id} value={c.id} label={c.name} />
            ))}
          </FormSelect>
        </FormGroup>
      )}

      <ServiceListPage
        clusterId={clusterId}
        onServiceSelect={(id) => {
          setSelectedServiceId(id);
          setView('detail');
        }}
        onProvision={() => setView('catalog')}
      />
    </div>
  );
}
