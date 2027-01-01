export type RemoteRpcScope = 'core' | 'auth';

interface ServerInfoResponse {
  storageMode?: 'server' | 'local';
}

interface RpcSuccessResponse {
  result?: unknown;
}

interface RpcErrorResponse {
  error?: string;
  name?: string;
}

export async function detectServerStorageMode(): Promise<boolean> {
  if (typeof window === 'undefined') {
    return false;
  }
  const protocol = window.location?.protocol;
  if (protocol !== 'http:' && protocol !== 'https:') {
    return false;
  }
  try {
    const res = await fetch('/api/v1/info', {
      method: 'GET',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return false;
    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.toLowerCase().includes('application/json')) return false;
    const body = (await res.json()) as ServerInfoResponse;
    return body.storageMode === 'server';
  } catch {
    return false;
  }
}

export function createRemoteServiceProxy<T extends object>(
  scope: RemoteRpcScope,
  endpoint = '/api/v1/rpc',
): T {
  const target = {} as T;
  return new Proxy(target, {
    get(_obj, prop) {
      if (typeof prop === 'symbol') return undefined;
      if (prop === 'then' || prop === 'catch' || prop === 'finally' || prop === 'toJSON') {
        return undefined;
      }
      return async (...args: unknown[]): Promise<unknown> => {
        const res = await fetch(endpoint, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ scope, method: prop, args }),
        });

        if (res.status === 401) {
          if (typeof window !== 'undefined') {
            window.location.assign('/auth/login');
          }
          throw new Error('Session expired. Please sign in again.');
        }

        const contentType = res.headers.get('content-type') ?? '';
        if (!res.ok) {
          let message = `Server RPC error (HTTP ${res.status})`;
          let errorName: string | undefined;
          if (contentType.toLowerCase().includes('application/json')) {
            const errBody = (await res.json().catch(() => null)) as RpcErrorResponse | null;
            if (errBody?.error) message = errBody.error;
            if (errBody?.name) errorName = errBody.name;
          }
          const err = new Error(message);
          if (errorName) err.name = errorName;
          throw err;
        }

        const data = (await res.json()) as RpcSuccessResponse;
        return data.result;
      };
    },
  });
}
