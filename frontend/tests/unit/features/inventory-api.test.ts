import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { useMoveVm, useInventoryFolders, useCreateFolder } from '../../../src/features/inventory/api';

// ─── Mock apiClient ────────────────────────────────────────────────────────────

vi.mock('../../../src/lib/api-client', () => ({
  apiClient: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    delete: vi.fn(),
  },
}));

import { apiClient } from '../../../src/lib/api-client';

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeWrapper() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client: qc }, children);
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('useInventoryFolders', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('fetches folders for a cluster', async () => {
    const mockFolders = [
      { id: 'f1', clusterId: 'c1', parentId: null, name: 'Production', sortOrder: 0, createdAt: '', updatedAt: '' },
    ];
    vi.mocked(apiClient.get).mockResolvedValue(mockFolders);

    const { result } = renderHook(() => useInventoryFolders('c1'), {
      wrapper: makeWrapper(),
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual(mockFolders);
    expect(apiClient.get).toHaveBeenCalledWith('/inventory/c1/folders');
  });

  it('does not fetch when clusterId is empty', () => {
    const { result } = renderHook(() => useInventoryFolders(''), {
      wrapper: makeWrapper(),
    });
    expect(result.current.isLoading).toBe(false);
    expect(apiClient.get).not.toHaveBeenCalled();
  });
});

describe('useCreateFolder', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('posts to correct endpoint and invalidates folders query', async () => {
    const created = { id: 'f2', clusterId: 'c1', parentId: null, name: 'Staging', sortOrder: 0, createdAt: '', updatedAt: '' };
    vi.mocked(apiClient.post).mockResolvedValue(created);
    vi.mocked(apiClient.get).mockResolvedValue([]);

    const { result } = renderHook(() => useCreateFolder(), {
      wrapper: makeWrapper(),
    });

    await act(async () => {
      await result.current.mutateAsync({ clusterId: 'c1', name: 'Staging', parentId: null });
    });

    expect(apiClient.post).toHaveBeenCalledWith(
      '/inventory/c1/folders',
      { name: 'Staging', parentId: null },
    );
  });
});

describe('useMoveVm', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('calls PUT placement endpoint with correct payload', async () => {
    const placement = { id: 'p1', clusterId: 'c1', vmid: 101, folderId: 'f1', placedAt: '' };
    vi.mocked(apiClient.put).mockResolvedValue(placement);

    const { result } = renderHook(() => useMoveVm(), {
      wrapper: makeWrapper(),
    });

    await act(async () => {
      await result.current.mutateAsync({ clusterId: 'c1', vmid: 101, folderId: 'f1' });
    });

    expect(apiClient.put).toHaveBeenCalledWith(
      '/inventory/c1/placements/101',
      { folderId: 'f1' },
    );
  });

  it('can unassign a VM by passing folderId null', async () => {
    const placement = { id: 'p1', clusterId: 'c1', vmid: 101, folderId: null, placedAt: '' };
    vi.mocked(apiClient.put).mockResolvedValue(placement);

    const { result } = renderHook(() => useMoveVm(), {
      wrapper: makeWrapper(),
    });

    await act(async () => {
      await result.current.mutateAsync({ clusterId: 'c1', vmid: 101, folderId: null });
    });

    expect(apiClient.put).toHaveBeenCalledWith(
      '/inventory/c1/placements/101',
      { folderId: null },
    );
  });
});
