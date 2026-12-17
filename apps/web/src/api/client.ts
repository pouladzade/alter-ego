let csrfToken: string | null = null;

/** Stores the session-bound CSRF token returned by setup/sign-in/csrf. */
export function setCsrfToken(token: string): void {
  csrfToken = token;
}

export function clearCsrfToken(): void {
  csrfToken = null;
}

/** Adds the CSRF header to a header map for hand-built unsafe requests. */
export function csrfHeaders(base: Record<string, string> = {}): Record<string, string> {
  return csrfToken ? { ...base, 'X-CSRF-Token': csrfToken } : base;
}

/** Minimal JSON client over the application API, with credentials and CSRF. */
async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const method = (init?.method ?? 'GET').toUpperCase();
  const isUnsafe = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);
  const headers = new Headers(init?.headers);
  if (isUnsafe && csrfToken) {
    headers.set('X-CSRF-Token', csrfToken);
  }
  const res = await fetch(path, {
    ...init,
    method,
    headers,
    credentials: 'same-origin',
  });
  if (!res.ok) {
    throw new Error(`request failed (${res.status})${await errorDetail(res)}`);
  }
  return (await res.json()) as T;
}

async function errorDetail(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { message?: string };
    return body.message ? `: ${body.message}` : '';
  } catch {
    return '';
  }
}

export function getJson<T>(path: string): Promise<T> {
  return request<T>(path);
}

export function postJson<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export function patchJson<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export function putJson<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export function deleteJson<T>(path: string): Promise<T> {
  return request<T>(path, { method: 'DELETE' });
}

export function postForm<T>(path: string, form: FormData): Promise<T> {
  return request<T>(path, { method: 'POST', body: form });
}
