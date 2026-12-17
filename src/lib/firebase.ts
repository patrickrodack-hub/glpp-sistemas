import type { DbUser } from '../types.ts';

// Session token held strictly in JavaScript memory (never in localStorage/sessionStorage)
let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export function clearAuthToken(): void {
  inMemoryToken = null;
}

export async function logOut(): Promise<void> {
  clearAuthToken();
}

export async function loginWithCredentials(
  username: string,
  password: string,
): Promise<{ token: string; user: DbUser }> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: username.trim(), password }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Usuário ou senha inválidos.');
  }
  setAuthToken(data.token);
  return { token: data.token, user: data.user };
}

export async function registerCustomerAccount(payload: {
  name: string;
  username: string;
  password: string;
  phone?: string;
}): Promise<{ token: string; user: DbUser }> {
  const res = await fetch('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Não foi possível criar a conta.');
  }
  setAuthToken(data.token);
  return { token: data.token, user: data.user };
}

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, headers });
}
