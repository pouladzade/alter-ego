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

/** One finished call to the server, for the log of the page. */
export interface RequestDone {
  method: string;
  path: string;
  /** 0: no answer came. */
  status: number;
  ms: number;
  request: string | null;
  error?: string;
}

let watcher: ((done: RequestDone) => void) | null = null;

/** The log of the page hears about every call; it is set once at the start. */
export function watchRequests(watch: (done: RequestDone) => void): void {
  watcher = watch;
}

/** Minimal JSON client over the application API, with credentials and CSRF. */
async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const start = performance.now();
  const method = (init?.method ?? 'GET').toUpperCase();
  const where = path.split('?')[0] ?? path;
  let res: Response;
  try {
    res = await send(path, method, init);
  } catch (error) {
    watcher?.({
      method,
      path: where,
      status: 0,
      ms: performance.now() - start,
      request: null,
      error: String(error),
    });
    throw error;
  }
  const done: RequestDone = {
    method,
    path: where,
    status: res.status,
    ms: performance.now() - start,
    request: requestId(res),
  };
  if (!res.ok) {
    const error = `request failed (${res.status})${await errorDetail(res)}`;
    watcher?.({ ...done, error });
    throw new Error(error);
  }
  watcher?.(done);
  return (await res.json()) as T;
}

/** The number the server gave the request; an answer made in a test may have none. */
function requestId(res: Response): string | null {
  return (res.headers as Headers | undefined)?.get('X-Request-Id') ?? null;
}

/** `fetch` for answers that are not JSON (sound), told to the log of the page like the rest. */
export async function watchedFetch(path: string, init: RequestInit): Promise<Response> {
  const start = performance.now();
  const method = (init.method ?? 'GET').toUpperCase();
  const where = path.split('?')[0] ?? path;
  try {
    const res = await fetch(path, { ...init, credentials: 'same-origin' });
    watcher?.({
      method,
      path: where,
      status: res.status,
      ms: performance.now() - start,
      request: requestId(res),
      ...(res.ok ? {} : { error: `request failed (${res.status})` }),
    });
    return res;
  } catch (error) {
    watcher?.({
      method,
      path: where,
      status: 0,
      ms: performance.now() - start,
      request: null,
      error: String(error),
    });
    throw error;
  }
}

function send(path: string, method: string, init?: RequestInit): Promise<Response> {
  const isUnsafe = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);
  const headers = new Headers(init?.headers);
  if (isUnsafe && csrfToken) {
    headers.set('X-CSRF-Token', csrfToken);
  }
  return fetch(path, {
    ...init,
    method,
    headers,
    credentials: 'same-origin',
  });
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
