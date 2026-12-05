export type ProfileValues = { fullName: string; email: string; phone: string };
export type EditableProfileValues = Pick<ProfileValues, 'fullName' | 'phone'>;
export type PersonalProfile = ProfileValues & { avatarUri: string | null };
export type ProfileErrors = Partial<Record<keyof ProfileValues, string>>;
export type ProfileStorage = {
  get: (key: string) => Promise<string | null>;
  set: (key: string, value: string) => Promise<void>;
};

export function normalizeProfile(values: ProfileValues): ProfileValues {
  return {
    fullName: values.fullName.trim().replace(/\s+/g, ' '),
    email: values.email.trim(),
    phone: values.phone.replace(/[\s().-]/g, ''),
  };
}

export function validateProfile(values: ProfileValues): ProfileErrors {
  const value = normalizeProfile(values);
  const errors: ProfileErrors = {};
  if (!value.fullName) errors.fullName = 'Vui lòng nhập họ và tên.';
  else if (value.fullName.length > 120) errors.fullName = 'Họ và tên tối đa 120 ký tự.';
  if (!value.email) errors.email = 'Vui lòng nhập email.';
  else if (
    value.email.length > 254 ||
    !/^[^\s@.]+(?:\.[^\s@.]+)*@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(value.email)
  ) {
    errors.email = 'Email chưa đúng. Ví dụ: minh@example.com.';
  }
  if (!/^0\d{9}$/.test(value.phone)) errors.phone = 'Nhập 10 chữ số, bắt đầu bằng số 0.';
  return errors;
}

export const profileNamespace = (userId: string) =>
  Array.from(userId)
    .map(character => character.codePointAt(0)!.toString(16))
    .join('-');
export const profileKey = (userId: string) => `aegis.profile.v1.${profileNamespace(userId)}`;
export const emptyProfile = (email: string): PersonalProfile => ({
  fullName: '',
  email,
  phone: '',
  avatarUri: null,
});
export const profileName = (profile: PersonalProfile) => profile.fullName || 'Người dùng AEGIS';
export const profileInitial = (profile: PersonalProfile) =>
  (
    profile.fullName.split(' ').filter(Boolean).at(-1)?.[0] ||
    profile.email[0] ||
    'A'
  ).toLocaleUpperCase('vi-VN');
export const profilePhone = (phone: string) =>
  /^0\d{9}$/.test(phone)
    ? `${phone.slice(0, 4)} ${phone.slice(4, 7)} ${phone.slice(7)}`
    : 'Chưa cập nhật';
const validAvatar = (uri: unknown) =>
  uri === null ||
  (typeof uri === 'string' && (uri.startsWith('file://') || uri.startsWith('https://')));

export function createProfileRepository(storage: ProfileStorage) {
  async function read(userId: string, loginEmail: string): Promise<PersonalProfile> {
    const raw = await storage.get(profileKey(userId));
    if (!raw) return emptyProfile(loginEmail);
    const saved = JSON.parse(raw);
    if (
      saved?.version !== 1 ||
      saved.owner !== userId ||
      !saved.profile ||
      !['fullName', 'email', 'phone'].every(key => typeof saved.profile[key] === 'string') ||
      !validAvatar(saved.profile.avatarUri) ||
      Object.keys(validateProfile(saved.profile)).length
    ) {
      throw new Error('Chưa đọc được hồ sơ đã lưu. Vui lòng thử tải lại.');
    }
    return {
      ...normalizeProfile(saved.profile),
      email: loginEmail,
      avatarUri: saved.profile.avatarUri,
    };
  }
  async function save(userId: string, profile: PersonalProfile, loginEmail: string) {
    if (profile.email.trim() !== loginEmail)
      throw new Error('Email đăng nhập không thể thay đổi trong hồ sơ.');
    if (Object.keys(validateProfile(profile)).length || !validAvatar(profile.avatarUri))
      throw new Error('Vui lòng kiểm tra lại thông tin hồ sơ.');
    const value: PersonalProfile = {
      ...normalizeProfile(profile),
      email: loginEmail,
      avatarUri: profile.avatarUri,
    };
    await storage.set(
      profileKey(userId),
      JSON.stringify({ version: 1, owner: userId, profile: value }),
    );
    return value;
  }
  return { read, save };
}

/** Name and phone live on the server (`/api/auth/profile`); the avatar stays on this phone. */
export type ServerProfile = { full_name: string | null; phone: string | null };
export type ProfileRemote = {
  get: () => Promise<ServerProfile>;
  put: (values: { full_name: string; phone: string }) => Promise<ServerProfile>;
};
type LocalProfiles = ReturnType<typeof createProfileRepository>;

export function createSyncedProfileRepository(local: LocalProfiles, remote: ProfileRemote) {
  async function cached(userId: string, loginEmail: string) {
    try {
      return await local.read(userId, loginEmail);
    } catch {
      return null;
    }
  }
  async function read(userId: string, loginEmail: string): Promise<PersonalProfile> {
    const copy = await cached(userId, loginEmail);
    let server: ServerProfile;
    try {
      server = await remote.get();
    } catch (reason) {
      // Offline: show the copy saved on this phone, if there is one.
      if (copy?.fullName) return copy;
      throw reason;
    }
    const avatarUri = copy?.avatarUri ?? null;
    // Registration saves only the name (no phone), so either field alone counts as a server profile.
    if (server.full_name || server.phone) {
      const value: PersonalProfile = {
        fullName: server.full_name ?? '',
        phone: server.phone ?? '',
        email: loginEmail,
        avatarUri,
      };
      if (copy?.fullName !== value.fullName || copy?.phone !== value.phone)
        await local.save(userId, value, loginEmail).catch(() => {});
      return value;
    }
    // A profile saved only on this phone before the server kept profiles: upload it once.
    if (copy?.fullName) {
      await remote.put({ full_name: copy.fullName, phone: copy.phone }).catch(() => {});
      return copy;
    }
    return { ...emptyProfile(loginEmail), avatarUri };
  }
  async function save(userId: string, profile: PersonalProfile, loginEmail: string) {
    if (profile.email.trim() !== loginEmail)
      throw new Error('Email đăng nhập không thể thay đổi trong hồ sơ.');
    if (Object.keys(validateProfile(profile)).length || !validAvatar(profile.avatarUri))
      throw new Error('Vui lòng kiểm tra lại thông tin hồ sơ.');
    const value = normalizeProfile(profile);
    const server = await remote.put({ full_name: value.fullName, phone: value.phone });
    return local.save(
      userId,
      {
        fullName: server.full_name ?? value.fullName,
        phone: server.phone ?? value.phone,
        email: loginEmail,
        avatarUri: profile.avatarUri,
      },
      loginEmail,
    );
  }
  return { read, save };
}
