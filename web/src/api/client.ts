export type Role = 'underwriter' | 'ops' | 'cuo' | 'admin';

export interface SafeUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  channel_hub: string;
}

export interface ConfigStatus {
  providerMode: string;
  dpiaStatus: 'approved' | 'pending';
  dpiaBadge: string;
  gatewayStatusLabel: string;
  outageSimulated: boolean;
  primaryModel?: string;
  fallbackModel?: string;
  promptTone?: string;
  llmConfigured?: boolean;
  serverTimeIso: string;
}

export class ApiError extends Error {
  status: number;
  data: Record<string, unknown>;

  constructor(status: number, message: string, data: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

export async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {};
  if (init?.body) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(url, {
    credentials: 'include',
    ...init,
    headers: {
      ...headers,
      ...(init?.headers as Record<string, string> | undefined),
    },
  });

  const text = await res.text();
  const data = text ? (JSON.parse(text) as Record<string, unknown>) : {};

  if (!res.ok) {
    throw new ApiError(
      res.status,
      (typeof data.error === 'string' ? data.error : null) ?? `Request failed (${res.status})`,
      data,
    );
  }

  return data as T;
}
