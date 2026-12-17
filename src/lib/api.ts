import { authFetch } from './firebase.ts';

const LOCKED_TENANT_KEY = 'grafikaos_locked_tenant_id';

export function getLockedTenantId(): number | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const idRaw = params.get('tenant') || params.get('tenantId');
    if (idRaw) {
      const parsed = Number.parseInt(idRaw, 10);
      if (Number.isInteger(parsed) && parsed > 0) return parsed;
    }
    const stored = window.sessionStorage.getItem(LOCKED_TENANT_KEY);
    if (stored) {
      const parsed = Number.parseInt(stored, 10);
      if (Number.isInteger(parsed) && parsed > 0) return parsed;
    }
  } catch {
    // Ignore storage/URL access issues
  }
  return null;
}

export function setLockedTenantId(tenantId: number): void {
  if (!Number.isInteger(tenantId) || tenantId <= 0) return;
  try {
    window.sessionStorage.setItem(LOCKED_TENANT_KEY, String(tenantId));
  } catch {
    // Ignore storage issues
  }
}

export async function apiFetch<T = any>(
  path: string,
  init: RequestInit = {},
  tenantOverride?: number,
): Promise<T> {
  const url = path.startsWith('/api') ? path : `/api${path.startsWith('/') ? path : `/${path}`}`;
  const headers = new Headers(init.headers);
  const tid = tenantOverride ?? getLockedTenantId();
  if (tid && tid > 0 && !headers.has('x-tenant-id')) {
    headers.set('x-tenant-id', String(tid));
  }
  const res = await authFetch(url, { ...init, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || 'Erro ao comunicar com o servidor.');
  }
  return data as T;
}
