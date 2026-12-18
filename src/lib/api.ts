import { authFetch } from './firebase.ts';

export const LOCKED_TENANT_KEY = 'grafikaos_locked_tenant_id';

export function readTenantFromUrl(): { tenantId?: number; slug?: string } {
  try {
    const params = new URLSearchParams(window.location.search);
    const idRaw = params.get('tenant') || params.get('tenantId');
    const slugRaw = params.get('empresa') || params.get('slug');
    if (idRaw) {
      const parsed = Number.parseInt(idRaw, 10);
      if (Number.isInteger(parsed) && parsed > 0) {
        return { tenantId: parsed };
      }
    }
    const pathMatch = window.location.pathname.match(/^\/(?:t|tenant|empresa)\/(\d+)\/?$/i);
    if (pathMatch?.[1]) {
      const parsed = Number.parseInt(pathMatch[1], 10);
      if (Number.isInteger(parsed) && parsed > 0) {
        return { tenantId: parsed };
      }
    }
    if (slugRaw && slugRaw.trim()) {
      return { slug: slugRaw.trim().toLowerCase() };
    }
  } catch {
    // Ignore URL parsing errors
  }
  return {};
}

export function getLockedTenantId(): number | null {
  try {
    const fromUrl = readTenantFromUrl();
    if (fromUrl.tenantId && fromUrl.tenantId > 0) {
      return fromUrl.tenantId;
    }
    const sessionStored = window.sessionStorage.getItem(LOCKED_TENANT_KEY);
    if (sessionStored) {
      const parsed = Number.parseInt(sessionStored, 10);
      if (Number.isInteger(parsed) && parsed > 0) return parsed;
    }
    const localStored = window.localStorage.getItem(LOCKED_TENANT_KEY);
    if (localStored) {
      const parsed = Number.parseInt(localStored, 10);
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
    // Ignore sessionStorage issues
  }
  try {
    window.localStorage.setItem(LOCKED_TENANT_KEY, String(tenantId));
  } catch {
    // Ignore localStorage issues
  }
}

export function syncTenantInBrowserUrl(tenantId: number): void {
  if (!Number.isInteger(tenantId) || tenantId <= 0) return;
  setLockedTenantId(tenantId);
  try {
    const url = new URL(window.location.href);
    const normalizedPath = /^\/(?:t|tenant|empresa)\/\d+\/?$/i.test(url.pathname) ? '/' : url.pathname;
    const needsUpdate =
      url.pathname !== normalizedPath ||
      url.searchParams.get('tenant') !== String(tenantId) ||
      url.searchParams.has('tenantId') ||
      url.searchParams.has('empresa') ||
      url.searchParams.has('slug');

    if (needsUpdate) {
      url.pathname = normalizedPath;
      url.searchParams.set('tenant', String(tenantId));
      url.searchParams.delete('tenantId');
      url.searchParams.delete('empresa');
      url.searchParams.delete('slug');
      window.history.replaceState({}, '', url.toString());
    }
  } catch {
    // Ignore history API issues
  }
}

export function buildTenantUrl(tenantId?: number | null): string {
  try {
    const resolvedId =
      typeof tenantId === 'number' && Number.isInteger(tenantId) && tenantId > 0
        ? tenantId
        : getLockedTenantId();
    const base = window.location.origin;
    if (resolvedId && resolvedId > 0) {
      return `${base}/?tenant=${resolvedId}`;
    }
    return window.location.href;
  } catch {
    return tenantId && tenantId > 0 ? `/?tenant=${tenantId}` : '/';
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
