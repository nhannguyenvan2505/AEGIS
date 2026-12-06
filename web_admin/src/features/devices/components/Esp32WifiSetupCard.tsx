import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../../../core/api/client';
import { ApiError } from '../../../core/api/errors';
import { useAuth } from '../../../core/auth/AuthContext';
import { formatDateTime } from '../../../core/utils/format';
import { ConnectionBadge } from '../../../shared/status/Badges';
import { Card } from '../../../shared/ui/Card';
import type { Esp32DeviceSummary } from '../types';

const ESP32_ONLINE_WINDOW_MS = 15_000;

type SerialPortLike = {
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  readable?: ReadableStream<Uint8Array>;
  writable?: WritableStream<Uint8Array>;
};

type NavigatorWithSerial = Navigator & {
  serial?: { requestPort(): Promise<SerialPortLike> };
};

interface Props {
  liveDevices: Esp32DeviceSummary[];
  mqttConnected: boolean;
  onRefresh(): void;
  onRegisterUid(deviceUid: string): void;
}

export function Esp32WifiSetupCard({ liveDevices, mqttConnected, onRefresh, onRegisterUid }: Props) {
  const { can } = useAuth();
  const [deviceUid, setDeviceUid] = useState('ESP32_NODE_01');
  const [ssid, setSsid] = useState('');
  const [password, setPassword] = useState('');
  const [intervalSec, setIntervalSec] = useState('5');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [usbConnected, setUsbConnected] = useState(false);
  const [usbReading, setUsbReading] = useState<{ device_uid: string; temperature: number; humidity: number; at: string } | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const portRef = useRef<SerialPortLike | null>(null);
  const readerCancelRef = useRef<(() => Promise<void>) | null>(null);

  const hasWebSerial = typeof navigator !== 'undefined' && Boolean((navigator as NavigatorWithSerial).serial);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 2000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (liveDevices.length > 0 && deviceUid === 'ESP32_NODE_01' && !liveDevices.some((d) => d.device_uid === deviceUid)) {
      setDeviceUid(liveDevices[0].device_uid);
    }
  }, [liveDevices, deviceUid]);

  useEffect(() => () => {
    void disconnectUsb();
  }, []);

  async function disconnectUsb() {
    try {
      if (readerCancelRef.current) await readerCancelRef.current();
    } catch { /* ignore */ }
    readerCancelRef.current = null;
    try {
      if (portRef.current) await portRef.current.close();
    } catch { /* ignore */ }
    portRef.current = null;
    setUsbConnected(false);
  }

  async function connectUsb() {
    setError(null);
    setNotice(null);
    const nav = navigator as NavigatorWithSerial;
    if (!nav.serial) {
      setError('Trình duyệt hiện tại không hỗ trợ Web Serial. Hãy mở bằng Chrome hoặc Edge để kết nối cáp USB.');
      return;
    }
    try {
      const port = await nav.serial.requestPort();
      await port.open({ baudRate: 115200 });
      portRef.current = port;
      setUsbConnected(true);
      setNotice('Đã kết nối trực tiếp tới ESP32 qua cổng USB. Nhập tên Wi-Fi và mật khẩu rồi bấm "Kết nối Wi-Fi".');

      if (port.readable) {
        const reader = port.readable.getReader();
        readerCancelRef.current = async () => {
          await reader.cancel();
          reader.releaseLock();
        };
        const decoder = new TextDecoder();
        let buffer = '';
        void (async () => {
          try {
            for (;;) {
              const { value, done } = await reader.read();
              if (done) break;
              buffer += decoder.decode(value, { stream: true });
              const lines = buffer.split(/\r?\n/);
              buffer = lines.pop() ?? '';
              for (const line of lines) {
                const jsonStart = line.indexOf('{');
                const jsonEnd = line.lastIndexOf('}');
                if (jsonStart >= 0 && jsonEnd > jsonStart) {
                  try {
                    const parsed = JSON.parse(line.slice(jsonStart, jsonEnd + 1)) as Record<string, unknown>;
                    if (typeof parsed.device_uid === 'string' && parsed.device_uid) {
                      setDeviceUid(parsed.device_uid);
                    }
                    if (typeof parsed.temperature === 'number' && typeof parsed.humidity === 'number') {
                      setUsbReading({
                        device_uid: String(parsed.device_uid ?? deviceUid),
                        temperature: parsed.temperature,
                        humidity: parsed.humidity,
                        at: new Date().toISOString(),
                      });
                    }
                  } catch { /* non-JSON log line */ }
                }
              }
            }
          } catch {
            setUsbConnected(false);
          }
        })();
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : '';
      if (msg.toLowerCase().includes('failed to open serial port') || msg.toLowerCase().includes('access')) {
        setError('Cổng COM của ESP32 đang bị phần mềm khác chiếm (hãy tắt Serial Monitor ở Arduino IDE hoặc tab trình duyệt khác rồi bấm lại).');
      } else {
        setError(msg || 'Không mở được cổng USB của ESP32.');
      }
    }
  }

  async function handleSubmit(ev: FormEvent) {
    ev.preventDefault();
    setError(null);
    setNotice(null);
    const cleanUid = deviceUid.trim();
    const cleanSsid = ssid.trim();
    if (!cleanUid) {
      setError('Vui lòng nhập ID phần cứng ESP32 (ví dụ: ESP32_NODE_01).');
      return;
    }
    if (!cleanSsid || !password) {
      setError('Vui lòng nhập đầy đủ Tên Wi-Fi và Mật khẩu Wi-Fi.');
      return;
    }
    const sec = Number(intervalSec || '5');
    const intervalMs = Number.isFinite(sec) && sec >= 2 ? Math.round(sec * 1000) : 5000;

    setBusy(true);
    try {
      let sentViaUsb = false;
      if (usbConnected && portRef.current?.writable) {
        const writer = portRef.current.writable.getWriter();
        const cmd = JSON.stringify({ wifi_ssid: cleanSsid, wifi_pass: password, interval_ms: intervalMs, restart: true }) + '\n';
        await writer.write(new TextEncoder().encode(cmd));
        writer.releaseLock();
        sentViaUsb = true;
      }

      const res = await api<{ published: boolean; topic: string }>('/iot/config', {
        method: 'PUT',
        body: {
          device_uid: cleanUid,
          wifi_ssid: cleanSsid,
          wifi_pass: password,
          interval_ms: intervalMs,
          restart: true,
        },
      });

      if (sentViaUsb) {
        setNotice(`Đã truyền Wi-Fi "${cleanSsid}" trực tiếp qua cáp USB xuống ${cleanUid}. Mạch đang tự khởi động lại và kết nối...`);
      } else if (res.published) {
        setNotice(`Đã gửi cấu hình Wi-Fi "${cleanSsid}" qua MQTT (${res.topic}) tới ${cleanUid}. Dữ liệu sẽ tự cập nhật bên dưới.`);
      } else {
        setNotice(`Đã lưu cấu hình cho ${cleanUid}, nhưng MQTT trên Backend hiện chưa bật/kết nối. Hãy cắm cáp USB bấm "Kết nối USB" hoặc bật MQTT.`);
      }
      setPassword('');
      setTimeout(onRefresh, 3000);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Không gửi được cấu hình Wi-Fi.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Kết nối Wi-Fi ESP32 & Số đo trực tiếp (Nhiệt độ · Độ ẩm)">
      {can('admin') && (
        <form onSubmit={(e) => void handleSubmit(e)} style={{ display: 'grid', gap: 12, marginBottom: 16 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
            {hasWebSerial && (
              usbConnected ? (
                <button type="button" className="btn secondary" onClick={() => void disconnectUsb()}>
                  Đã kết nối cáp USB (Ngắt kết nối)
                </button>
              ) : (
                <button type="button" className="btn secondary" onClick={() => void connectUsb()}>
                  1. Kết nối ESP32 qua cáp USB (nếu mạch chưa có Wi-Fi)
                </button>
              )
            )}
            <span className="small muted">
              {usbConnected
                ? 'Đang nối trực tiếp qua cổng USB.'
                : mqttConnected
                  ? 'Hoặc gửi từ xa qua MQTT nếu mạch ESP32 đang online.'
                  : 'Mẹo: cắm cáp USB vào máy tính để cài Wi-Fi lần đầu ngay trên trình duyệt Chrome/Edge.'}
            </span>
          </div>

          <div className="filters">
            <label className="field">
              Mã mạch ESP32 (device_uid)
              <input value={deviceUid} onChange={(e) => setDeviceUid(e.target.value)} placeholder="ESP32_NODE_01" list="esp32-uid-list" />
              <datalist id="esp32-uid-list">
                {liveDevices.map((d) => <option key={d.device_uid} value={d.device_uid} />)}
              </datalist>
            </label>
            <label className="field">
              Tên Wi-Fi (SSID 2.4GHz)
              <input value={ssid} onChange={(e) => setSsid(e.target.value)} placeholder="Nhập tên mạng Wi-Fi" />
            </label>
            <label className="field">
              Mật khẩu Wi-Fi
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Nhập mật khẩu Wi-Fi" />
            </label>
            <label className="field">
              Chu kỳ gửi (giây)
              <input type="number" min={2} value={intervalSec} onChange={(e) => setIntervalSec(e.target.value)} />
            </label>
            <div style={{ display: 'flex', alignItems: 'end' }}>
              <button type="submit" className="btn" disabled={busy}>
                {busy ? 'Đang gửi…' : 'Kết nối Wi-Fi'}
              </button>
            </div>
          </div>

          {error && <div className="error-box" role="alert">{error}</div>}
          {notice && <p className="small" style={{ color: '#0f766e', fontWeight: 600, margin: 0 }}>{notice}</p>}
        </form>
      )}

      <div style={{ display: 'grid', gap: 10 }}>
        <strong className="small muted">Số đo trực tiếp từ mạch ESP32 (tự cập nhật mỗi 5 giây):</strong>
        {usbReading && !liveDevices.some((d) => d.device_uid === usbReading.device_uid) && (
          <div className="measure-stats">
            <div>
              <span className="small muted">Mạch (USB trực tiếp)</span>
              <strong>{usbReading.device_uid}</strong>
            </div>
            <div>
              <span className="small muted">Nhiệt độ</span>
              <strong>{usbReading.temperature.toFixed(1)} °C</strong>
            </div>
            <div>
              <span className="small muted">Độ ẩm không khí</span>
              <strong>{usbReading.humidity.toFixed(1)} %</strong>
            </div>
            <div>
              <span className="small muted">Vừa đọc lúc</span>
              <span className="small">{formatDateTime(usbReading.at)}</span>
            </div>
          </div>
        )}

        {liveDevices.length === 0 && !usbReading ? (
          <p className="small muted" style={{ margin: 0 }}>
            Chưa nhận được gói tin nào từ ESP32. Sau khi mạch kết nối Wi-Fi và gửi MQTT, nhiệt độ và độ ẩm sẽ tự động hiện ngay tại đây.
          </p>
        ) : (
          liveDevices.map((d) => {
            const seenMs = Date.parse(d.observed_at);
            const isOnline = Number.isFinite(seenMs) && nowMs - seenMs <= ESP32_ONLINE_WINDOW_MS;
            return (
              <div key={d.device_uid} className="measure-stats" style={{ alignItems: 'center', opacity: isOnline ? 1 : 0.72 }}>
                <div>
                  <span className="small muted">ID mạch ESP32</span>
                  <strong>{d.device_uid}</strong>
                  <div style={{ marginTop: 4 }}>
                    <ConnectionBadge value={isOnline ? 'online' : 'offline'} />
                  </div>
                </div>
                <div>
                  <span className="small muted">{isOnline ? 'Nhiệt độ trực tiếp' : 'Nhiệt độ (số đo cuối)'}</span>
                  <strong>{isOnline ? `${d.temperature.toFixed(1)} °C` : `${d.temperature.toFixed(1)} °C (Đã ngắt)`}</strong>
                </div>
                <div>
                  <span className="small muted">{isOnline ? 'Độ ẩm trực tiếp' : 'Độ ẩm (số đo cuối)'}</span>
                  <strong>{isOnline ? `${d.humidity.toFixed(1)} %` : `${d.humidity.toFixed(1)} % (Đã ngắt)`}</strong>
                </div>
                <div>
                  <span className="small muted">{isOnline ? 'Đánh giá vi khí hậu' : 'Trạng thái kết nối'}</span>
                  <span className="small" style={{ fontWeight: 600 }}>
                    {isOnline ? d.alert.title : 'Mạch ESP32 đã mất nguồn / ngắt kết nối'}
                  </span>
                  <span className="small muted">Gói cuối: {formatDateTime(d.observed_at)}</span>
                </div>
                {can('admin') && (
                  <div style={{ display: 'flex', gap: 8, background: 'transparent', border: 0, padding: 0, minWidth: 'auto' }}>
                    <button type="button" className="btn small secondary" onClick={() => setDeviceUid(d.device_uid)}>
                      Đổi Wi-Fi mạch này
                    </button>
                    {!d.plot_id && (
                      <button type="button" className="btn small" onClick={() => onRegisterUid(d.device_uid)}>
                        Đăng ký vào ruộng
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </Card>
  );
}

