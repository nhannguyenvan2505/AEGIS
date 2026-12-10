import { useEffect, useMemo, useState } from 'react';
import { Platform, type ImageURISource } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';
import {
  cacheSlotKey,
  createAuthenticatedImageCache,
  hasAuthHeaders,
  requestCacheKey,
  type AuthImageHeaders,
} from './authenticatedImageCache';

async function downloadAuthenticatedImage(uri: string, headers: AuthImageHeaders): Promise<string> {
  if (Platform.OS === 'web') {
    const response = await fetch(uri, { headers });
    if (!response.ok) throw new Error(`Image request failed (${response.status})`);
    return URL.createObjectURL(await response.blob());
  }
  const directory = new Directory(Paths.cache, 'aegis-scan-images', cacheSlotKey(uri));
  directory.create({ intermediates: true, idempotent: true });
  const file = await File.downloadFileAsync(uri, directory, {
    headers,
    idempotent: true,
  });
  return file.uri;
}

const sessionImageCache = createAuthenticatedImageCache(downloadAuthenticatedImage);

export type ResolvedImageState = {
  source?: ImageURISource;
  loading: boolean;
  failed: boolean;
};

/**
 * React Native <Image> on Android/Web drops custom Authorization headers on remote URLs.
 * Download protected images into the app cache (or a Blob URL on web) before rendering.
 */
export function useAuthenticatedImage(source?: ImageURISource): ResolvedImageState {
  const uri = source?.uri;
  const rawHeaders = source?.headers;
  const headersKey = useMemo(() => {
    if (!uri || !hasAuthHeaders(rawHeaders)) return '';
    return requestCacheKey(uri, rawHeaders);
  }, [uri, rawHeaders]);

  const authHeaders = useMemo<AuthImageHeaders | undefined>(() => {
    if (!headersKey || !hasAuthHeaders(rawHeaders)) return undefined;
    return { ...rawHeaders };
    // headersKey canonically serializes every non-empty header entry in rawHeaders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [headersKey]);

  const cachedUri = uri && authHeaders ? sessionImageCache.peek(uri, authHeaders) : undefined;
  const [resolved, setResolved] = useState<{ key: string; uri: string }>();
  const [failedKey, setFailedKey] = useState<string>();

  useEffect(() => {
    if (!uri || !authHeaders || !headersKey || cachedUri) return;
    let active = true;
    void sessionImageCache
      .load(uri, authHeaders)
      .then(localUri => {
        if (active) setResolved({ key: headersKey, uri: localUri });
      })
      .catch(() => {
        if (active) setFailedKey(headersKey);
      });
    return () => {
      active = false;
    };
  }, [uri, authHeaders, headersKey, cachedUri]);

  if (!uri) return { source: undefined, loading: false, failed: false };
  if (!authHeaders) return { source, loading: false, failed: false };

  const localUri = cachedUri ?? (resolved?.key === headersKey ? resolved.uri : undefined);
  if (localUri) return { source: { uri: localUri }, loading: false, failed: false };

  const failed = failedKey === headersKey;
  return { source: undefined, loading: !failed, failed };
}
