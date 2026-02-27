import axios, { type AxiosInstance, type AxiosRequestConfig } from 'axios';
import https from 'node:https';
import type { Readable } from 'node:stream';
import { ProxmoxApiError } from '../errors.js';

export interface ProxmoxClientConfig {
  baseUrl: string; // e.g. https://pve.example.com:8006
  apiTokenId: string; // user@realm!tokenid
  apiTokenSecret: string;
  tlsVerify: boolean;
  tlsFingerprint?: string;
}

interface ProxmoxApiResponse<T> {
  data: T;
  errors?: Record<string, string>;
}

export class ProxmoxClient {
  private readonly http: AxiosInstance;
  private readonly baseUrl: string;
  private readonly authHeader: string;

  constructor(config: ProxmoxClientConfig) {
    this.baseUrl = config.baseUrl.replace(/\/$/, '');
    this.authHeader = `PVEAPIToken=${config.apiTokenId}=${config.apiTokenSecret}`;

    const agent = new https.Agent({
      rejectUnauthorized: config.tlsVerify,
      keepAlive: true,
    });

    this.http = axios.create({
      baseURL: `${this.baseUrl}/api2/json`,
      headers: {
        Authorization: `PVEAPIToken=${config.apiTokenId}=${config.apiTokenSecret}`,
        'Content-Type': 'application/json',
      },
      httpsAgent: agent,
      timeout: 30_000,
    });
  }

  async get<T>(path: string, params?: Record<string, unknown>): Promise<T> {
    return this.request<T>({ method: 'GET', url: path, params });
  }

  async post<T>(path: string, data?: unknown): Promise<T> {
    return this.request<T>({ method: 'POST', url: path, data });
  }

  async put<T>(path: string, data?: unknown): Promise<T> {
    return this.request<T>({ method: 'PUT', url: path, data });
  }

  async delete<T>(path: string): Promise<T> {
    return this.request<T>({ method: 'DELETE', url: path });
  }

  /**
   * Upload a file to Proxmox using multipart/form-data.
   * Uses a fresh axios call to avoid the default application/json Content-Type.
   */
  async postUpload<T>(
    path: string,
    stream: Readable,
    filename: string,
    mimetype: string,
    contentType: string,
    fileSize?: number,
  ): Promise<T> {
    const FormData = (await import('form-data')).default;
    const fd = new FormData();
    fd.append('content', contentType);
    fd.append('filename', filename);
    fd.append('file', stream, {
      filename,
      contentType: mimetype,
      ...(fileSize != null ? { knownLength: fileSize } : {}),
    });

    try {
      const res = await axios.post<ProxmoxApiResponse<T>>(
        `${this.baseUrl}/api2/json${path}`,
        fd,
        {
          headers: {
            Authorization: this.authHeader,
            ...fd.getHeaders(),
          },
          httpsAgent: this.http.defaults.httpsAgent,
          maxContentLength: Infinity,
          maxBodyLength: Infinity,
          timeout: 0, // no timeout for uploads
        },
      );
      return res.data.data;
    } catch (err) {
      if (axios.isAxiosError(err) && err.response) {
        const status = err.response.status;
        const errors = err.response.data?.errors ?? null;
        const errorsText = errors ? Object.values(errors as Record<string, string>).join('; ') : null;
        const message = err.response.data?.message ?? errorsText ?? err.message;
        throw new ProxmoxApiError(status, errors, path, message);
      }
      throw err;
    }
  }

  private async request<T>(config: AxiosRequestConfig): Promise<T> {
    try {
      const res = await this.http.request<ProxmoxApiResponse<T>>(config);
      return res.data.data;
    } catch (err) {
      if (axios.isAxiosError(err) && err.response) {
        const status = err.response.status;
        const responseData = err.response.data;
        const errors = responseData?.errors ?? null;
        const errorsText = errors ? Object.values(errors as Record<string, string>).join('; ') : null;
        const message = responseData?.message ?? errorsText ?? err.message;
        throw new ProxmoxApiError(status, errors, config.url ?? '/', message);
      }
      throw err;
    }
  }

  getBaseUrl(): string {
    return this.baseUrl;
  }
}
