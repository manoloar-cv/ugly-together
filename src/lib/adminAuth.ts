const TOKEN_STORAGE_KEY = 'usd_admin_session_token';

function readStoredToken(): string | null {
  try {
    return window.sessionStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeStoredToken(token: string | null): void {
  try {
    if (token) {
      window.sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

let memoryBearerToken: string | null = readStoredToken();

export interface AdminStatus {
  passwordConfigured: boolean;
  envManaged: boolean;
  authenticated: boolean;
}

export interface RecuentoSnapshotPayload {
  jerseySeq: number[];
  compSeq: number[];
  participants: Record<string, { name: string; department: string }>;
  resultsRevealed: boolean;
  resultsPublic: boolean;
  updatedAt?: number;
}

function authHeaders(): HeadersInit {
  const token = memoryBearerToken || readStoredToken();
  if (token) {
    memoryBearerToken = token;
    return {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    };
  }
  return { 'Content-Type': 'application/json' };
}

export async function getAdminStatus(): Promise<AdminStatus> {
  const token = memoryBearerToken || readStoredToken();
  const res = await fetch('/api/admin/status', {
    credentials: 'include',
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });
  if (!res.ok) {
    return { passwordConfigured: true, envManaged: true, authenticated: false };
  }
  return res.json();
}

export async function loginAdmin(password: string): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch('/api/admin/login', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return { ok: false, error: data.error || 'Contraseña incorrecta.' };
  }
  if (typeof data.token === 'string') {
    memoryBearerToken = data.token;
    writeStoredToken(data.token);
  }
  return { ok: true };
}

export async function setupAdminPassword(password: string): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch('/api/admin/setup', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return { ok: false, error: data.error || 'No se pudo configurar la contraseña.' };
  }
  if (typeof data.token === 'string') {
    memoryBearerToken = data.token;
    writeStoredToken(data.token);
  }
  return { ok: true };
}

export async function verifyAdminSession(): Promise<boolean> {
  const res = await fetch('/api/admin/session', {
    credentials: 'include',
    headers: authHeaders(),
  });
  return res.ok;
}

export async function logoutAdmin(): Promise<void> {
  await fetch('/api/admin/logout', {
    method: 'POST',
    credentials: 'include',
    headers: authHeaders(),
  }).catch(() => {});
  memoryBearerToken = null;
  writeStoredToken(null);
}

export async function pushAdminRecuentoSnapshot(
  payload: RecuentoSnapshotPayload,
): Promise<boolean> {
  const res = await fetch('/api/admin/recuento-snapshot', {
    method: 'POST',
    credentials: 'include',
    headers: authHeaders(),
    body: JSON.stringify(payload),
  }).catch(() => null);
  return Boolean(res && res.ok);
}

export async function claimRecuentoScreen(
  screenId: string,
  force = false,
): Promise<{ granted: boolean; conflict?: boolean; error?: string }> {
  const res = await fetch('/api/recuento/claim', {
    method: 'POST',
    credentials: 'include',
    headers: authHeaders(),
    body: JSON.stringify({ screenId, force }),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 409) {
    return {
      granted: false,
      conflict: true,
      error: data.error || 'El recuento ya está abierto en otra pantalla.',
    };
  }
  if (!res.ok) {
    return {
      granted: false,
      error: data.error || 'No se pudo abrir la pantalla de recuento.',
    };
  }
  return { granted: true };
}

export async function heartbeatRecuentoScreen(
  screenId: string,
): Promise<{ active: boolean; revoked?: boolean }> {
  const res = await fetch('/api/recuento/heartbeat', {
    method: 'POST',
    credentials: 'include',
    headers: authHeaders(),
    body: JSON.stringify({ screenId }),
  }).catch(() => null);
  if (!res) return { active: true };
  if (res.status === 409) {
    return { active: false, revoked: true };
  }
  if (res.status === 401) {
    return { active: false };
  }
  return { active: res.ok };
}

export function releaseRecuentoScreen(screenId: string): void {
  fetch('/api/recuento/release', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ screenId }),
    keepalive: true,
  }).catch(() => {});
}

export async function fetchAdminRecuentoData(): Promise<RecuentoSnapshotPayload | null> {
  const res = await fetch('/api/recuento/data', {
    credentials: 'include',
    headers: authHeaders(),
  }).catch(() => null);
  if (!res || !res.ok) return null;
  return res.json().catch(() => null);
}

export async function fetchPublicRecuentoData(): Promise<RecuentoSnapshotPayload | null> {
  const res = await fetch('/api/recuento/public-data').catch(() => null);
  if (!res || !res.ok) return null;
  return res.json().catch(() => null);
}
