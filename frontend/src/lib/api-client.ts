import axios, { type AxiosInstance, type InternalAxiosRequestConfig } from 'axios';
import type { ApiError } from '@cloud-manager/shared';

const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '/api';

export class ApiClient {
  private readonly http: AxiosInstance;

  constructor() {
    this.http = axios.create({
      baseURL: BASE_URL,
      headers: { 'Content-Type': 'application/json' },
    });

    this.http.interceptors.request.use((config: InternalAxiosRequestConfig) => {
      const token = localStorage.getItem('auth_token');
      if (token) {
        config.headers.Authorization = `Bearer ${token}`;
      }
      return config;
    });

    this.http.interceptors.response.use(
      (res) => res,
      (err) => {
        if (axios.isAxiosError(err)) {
          if (err.response?.status === 401) {
            localStorage.removeItem('auth_token');
            window.location.href = '/login';
          }
          const backendMessage = err.response?.data?.error?.message;
          if (backendMessage) {
            return Promise.reject(new Error(backendMessage));
          }
        }
        return Promise.reject(err);
      },
    );
  }

  async get<T>(path: string, params?: Record<string, unknown>): Promise<T> {
    const res = await this.http.get<{ data: T }>(path, { params });
    return res.data.data;
  }

  async post<T>(path: string, data?: unknown): Promise<T> {
    const res = await this.http.post<{ data: T }>(path, data);
    return res.data.data;
  }

  async put<T>(path: string, data?: unknown): Promise<T> {
    const res = await this.http.put<{ data: T }>(path, data);
    return res.data.data;
  }

  async delete<T>(path: string): Promise<T> {
    const res = await this.http.delete<{ data: T }>(path);
    return res.data.data;
  }

  extractError(err: unknown): ApiError['error'] {
    if (axios.isAxiosError(err) && err.response?.data?.error) {
      return err.response.data.error as ApiError['error'];
    }
    return { code: 'INTERNAL_ERROR', message: String(err) };
  }
}

export const apiClient = new ApiClient();
