export type AuthImageHeaders = Record<string, string>;
export type AuthImageTransport = (uri: string, headers: AuthImageHeaders) => Promise<string>;

export function hasAuthHeaders(headers?: Record<string, string>): headers is AuthImageHeaders {
  if (!headers) return false;
  return Object.values(headers).some(value => typeof value === 'string' && value.length > 0);
}

/** Deterministic, filesystem-safe directory key per remote URL so filenames never collide. */
export function cacheSlotKey(uri: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < uri.length; i += 1) {
    const code = uri.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const hex1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const hex2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `img-${hex1}-${hex2}`;
}

export function requestCacheKey(uri: string, headers: AuthImageHeaders): string {
  const canonicalHeaders = Object.entries(headers)
    .filter(([, value]) => typeof value === 'string' && value.length > 0)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key.toLowerCase()}:${value}`)
    .join('\n');
  return `${uri}\n${canonicalHeaders}`;
}

export function createAuthenticatedImageCache(transport: AuthImageTransport, maxEntries = 64) {
  const limit = Math.max(1, maxEntries);
  const inflight = new Map<string, Promise<string>>();
  const settled = new Map<string, string>();

  function touch<T>(map: Map<string, T>, key: string, value: T) {
    if (map.has(key)) map.delete(key);
    while (map.size >= limit) {
      const oldest = map.keys().next().value;
      if (oldest === undefined) break;
      map.delete(oldest);
    }
    map.set(key, value);
  }

  return {
    peek(uri: string, headers?: Record<string, string>): string | undefined {
      if (!uri) return undefined;
      if (!hasAuthHeaders(headers)) return uri;
      const key = requestCacheKey(uri, headers);
      const cached = settled.get(key);
      if (cached !== undefined) {
        settled.delete(key);
        settled.set(key, cached);
      }
      return cached;
    },
    load(uri: string, headers?: Record<string, string>): Promise<string> {
      if (!hasAuthHeaders(headers)) return Promise.resolve(uri);
      const key = requestCacheKey(uri, headers);
      const existing = inflight.get(key);
      if (existing) {
        inflight.delete(key);
        inflight.set(key, existing);
        return existing;
      }
      const pending = transport(uri, headers).then(
        localUri => {
          if (inflight.get(key) === pending) touch(settled, key, localUri);
          return localUri;
        },
        error => {
          if (inflight.get(key) === pending) {
            inflight.delete(key);
            settled.delete(key);
          }
          throw error;
        },
      );
      touch(inflight, key, pending);
      return pending;
    },
  };
}
