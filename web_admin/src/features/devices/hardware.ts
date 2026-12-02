import type { Device } from './types';

/** device_uid là ID phần cứng thật khi khác id và không phải uid giữ chỗ của thiết bị mô phỏng/đã gỡ. */
export const hasHardwareUid = (d: Pick<Device, 'id' | 'device_uid'>) =>
  Boolean(d.device_uid && d.device_uid !== d.id && !/^(mock:|raw:|released:)/i.test(d.device_uid));
