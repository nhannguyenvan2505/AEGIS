import { useEffect, useState } from 'react';
import { Switch, Text, View } from 'react-native';
import { request } from '../../../services/api';
import { s } from '../../../styles/generated/styles';
import { ProfileNotice } from './ProfileUI';

type Consent = { consented: boolean };

/** Off unless the user turns it on. The server only uses photos taken from that moment. */
export function ImageConsentToggle({ token }: { token: string }) {
  const [consented, setConsented] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    request<Consent>('/auth/image-consent', {}, token).then(
      data => current && setConsented(data.consented),
      (e: Error) => current && setError(e.message),
    );
    return () => {
      current = false;
    };
  }, [token]);
  async function change(value: boolean) {
    setBusy(true);
    setError('');
    try {
      const data = await request<Consent>(
        '/auth/image-consent',
        { method: 'PUT', body: JSON.stringify({ consented: value }) },
        token,
      );
      setConsented(data.consented);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Text style={s.profileMuted}>
        Khi bật, ảnh lá bạn quét từ lúc này có thể được quản trị viên AEGIS xem và dùng để huấn
        luyện cho AI nhận diện tốt hơn. Ảnh được gỡ vị trí GPS và thông tin máy, không kèm tên hay
        email của bạn. Bạn tắt được bất cứ lúc nào.
      </Text>
      <View style={s.profileToggleRow}>
        <Text style={s.profileSettingTitle}>Cho phép dùng ảnh của tôi</Text>
        <Switch
          testID="image-consent"
          accessibilityLabel="Cho phép dùng ảnh của tôi"
          value={consented === true}
          disabled={busy || consented === undefined}
          onValueChange={value => void change(value)}
          trackColor={{ false: '#d1d5db', true: '#0b7a54' }}
          thumbColor="#ffffff"
        />
      </View>
      {!!error && <ProfileNotice message={error} />}
    </>
  );
}
