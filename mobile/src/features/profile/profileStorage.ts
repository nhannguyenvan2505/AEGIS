import * as SecureStore from 'expo-secure-store';
import { Directory, File, Paths } from 'expo-file-system';
import { uuid } from 'expo-modules-core';
import { ApiError, request } from '../../services/api';
import {
  createProfileRepository,
  profileNamespace,
  type ProfileRemote,
  type ServerProfile,
} from './profileModel';

export const profileRepository = createProfileRepository({
  get: SecureStore.getItemAsync,
  set: SecureStore.setItemAsync,
});

const googleAvatarKey = (userId: string) => `aegis.google_avatar.v1.${profileNamespace(userId)}`;

export async function readGoogleAvatar(userId: string): Promise<string | null> {
  try {
    const value = await SecureStore.getItemAsync(googleAvatarKey(userId));
    return value && value.startsWith('https://') ? value : null;
  } catch {
    return null;
  }
}

export async function saveGoogleAvatar(userId: string, url: string | null | undefined) {
  if (!url || !url.startsWith('https://')) return;
  await SecureStore.setItemAsync(googleAvatarKey(userId), url);
}

type ProfileResponse = { profile: ServerProfile };

/** Server half of the profile; a rejected token signs the user out like other screens do. */
export function profileApi(token: string, expire: (token: string) => Promise<void>): ProfileRemote {
  async function call(options?: RequestInit) {
    try {
      const result = await request<ProfileResponse>('/auth/profile', options, token);
      return result.profile;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) void expire(token).catch(() => {});
      throw error;
    }
  }
  return {
    get: () => call(),
    put: values => call({ method: 'PUT', body: JSON.stringify(values) }),
  };
}

export async function persistProfileAvatar(userId: string, uri: string) {
  const directory = new Directory(Paths.document, 'aegis-profiles', profileNamespace(userId));
  directory.create({ intermediates: true, idempotent: true });
  const source = new File(uri);
  const extension = ['.jpg', '.jpeg', '.png', '.webp', '.heic'].includes(
    source.extension.toLowerCase(),
  )
    ? source.extension
    : '.jpg';
  const destination = new File(directory, `${uuid.v4()}${extension}`);
  await source.copy(destination);
  return destination.uri;
}
