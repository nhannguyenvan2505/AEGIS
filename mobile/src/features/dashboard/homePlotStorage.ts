import * as SecureStore from 'expo-secure-store';
import { profileNamespace } from '../profile/profileModel';

/** Ruộng trang chủ đã chọn lần cuối, lưu riêng cho từng tài khoản. */
export type HomePlotChoice = { farmId: string; plotId: string };

const key = (userId: string) => `aegis.homePlot.v1.${profileNamespace(userId)}`;
// Bản trong bộ nhớ giúp quay lại trang chủ hiện đúng ruộng ngay, không chờ đọc SecureStore.
const memory = new Map<string, HomePlotChoice>();
// Mỗi tài khoản chỉ khôi phục nông trại đã lưu một lần mỗi phiên mở app.
const restored = new Set<string>();

export const cachedHomePlot = (userId: string) => memory.get(userId);

export async function readHomePlot(userId: string): Promise<HomePlotChoice | undefined> {
  const cached = memory.get(userId);
  if (cached) return cached;
  try {
    const raw = await SecureStore.getItemAsync(key(userId));
    const value = raw ? (JSON.parse(raw) as Partial<HomePlotChoice>) : undefined;
    if (typeof value?.farmId !== 'string' || typeof value?.plotId !== 'string') return undefined;
    const choice = { farmId: value.farmId, plotId: value.plotId };
    if (!memory.has(userId)) memory.set(userId, choice);
    return memory.get(userId);
  } catch {
    return undefined;
  }
}

export function saveHomePlot(userId: string, choice: HomePlotChoice) {
  memory.set(userId, choice);
  void SecureStore.setItemAsync(key(userId), JSON.stringify(choice)).catch(() => {});
}

/** Trả về true đúng một lần cho mỗi tài khoản trong phiên hiện tại. */
export function claimFarmRestore(userId: string) {
  if (restored.has(userId)) return false;
  restored.add(userId);
  return true;
}
