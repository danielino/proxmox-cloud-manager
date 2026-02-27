import { describe, it, expect, vi, beforeEach } from 'vitest';
import axios from 'axios';
import { ProxmoxClient } from '../../../src/core/proxmox/client.js';
import { ProxmoxApiError } from '../../../src/core/errors.js';

vi.mock('axios', async (importOriginal) => {
  const actual = await importOriginal<typeof axios>();
  return {
    ...actual,
    default: {
      ...actual.default,
      create: vi.fn(() => ({
        request: vi.fn(),
      })),
      isAxiosError: actual.default.isAxiosError,
    },
  };
});

describe('ProxmoxClient', () => {
  let client: ProxmoxClient;
  let mockRequest: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockRequest = vi.fn();
    vi.mocked(axios.create).mockReturnValue({ request: mockRequest } as never);
    client = new ProxmoxClient({
      baseUrl: 'https://pve.example.com:8006',
      apiTokenId: 'root@pam!mytoken',
      apiTokenSecret: 'secret-uuid',
      tlsVerify: false,
    });
  });

  it('GET returns response data', async () => {
    mockRequest.mockResolvedValueOnce({ data: { data: { node: 'pve01' } } });
    const result = await client.get<{ node: string }>('/nodes/pve01/status');
    expect(result.node).toBe('pve01');
  });

  it('POST returns response data', async () => {
    mockRequest.mockResolvedValueOnce({ data: { data: { upid: 'UPID:...' } } });
    const result = await client.post<{ upid: string }>('/nodes/pve01/qemu', { vmid: 100 });
    expect(result.upid).toBeDefined();
  });

  it('throws ProxmoxApiError on 4xx response', async () => {
    const axiosError = Object.assign(new Error('Not Found'), {
      isAxiosError: true,
      response: { status: 404, data: { message: 'VM not found', errors: null } },
    });
    mockRequest.mockRejectedValueOnce(axiosError);
    vi.spyOn(axios, 'isAxiosError').mockReturnValueOnce(true);

    await expect(client.get('/nodes/pve01/qemu/999')).rejects.toThrow(ProxmoxApiError);
  });

  it('ProxmoxApiError from 5xx is retryable', async () => {
    const axiosError = Object.assign(new Error('Server Error'), {
      isAxiosError: true,
      response: { status: 503, data: { message: 'Service unavailable', errors: null } },
    });
    mockRequest.mockRejectedValueOnce(axiosError);
    vi.spyOn(axios, 'isAxiosError').mockReturnValueOnce(true);

    try {
      await client.get('/nodes');
    } catch (err) {
      expect((err as ProxmoxApiError).retryable).toBe(true);
    }
  });
});
