import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { request } from '../../../services/api';
import { useAuth } from '../../../state/AuthContext';
import { s } from '../../../styles/generated/styles';

const answers = [
  ['rice_blast', 'Đạo ôn lá'],
  ['brown_spot', 'Đốm nâu'],
  ['sheath_blight', 'Khô vằn'],
  ['healthy', 'Lá khỏe'],
  ['other', 'Bệnh khác'],
  ['unsure', 'Tôi không rõ'],
] as const;

/** Lets the owner say a saved result is wrong. The result itself is never changed. */
export function ResultFeedback({ analysisId }: { analysisId: string }) {
  const { session } = useAuth();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const token = session?.access_token;
  if (!token) return null;

  async function send(answer: string) {
    setBusy(true);
    setError('');
    try {
      await request(
        `/disease/analyses/${encodeURIComponent(analysisId)}/feedback`,
        { method: 'PUT', body: JSON.stringify({ answer }) },
        token,
      );
      setSent(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (sent)
    return (
      <Text style={s.lensHint} accessibilityLiveRegion="polite">
        Đã ghi nhận. Nếu bạn bật “Góp ảnh cải thiện AI” trước khi quét, ảnh sẽ được người duyệt xem.
      </Text>
    );
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        style={s.lensResultLink}
      >
        <Text style={s.lensResultLinkText}>Kết quả sai?</Text>
      </Pressable>
      {open && (
        <>
          <Text style={s.lensHint}>Theo bạn, đáp án đúng là gì?</Text>
          {answers.map(([value, label]) => (
            <Pressable
              key={value}
              accessibilityRole="button"
              disabled={busy}
              onPress={() => void send(value)}
              style={[s.lensSecondary, busy && s.lensDisabled]}
            >
              <Text style={s.lensSecondaryText}>{label}</Text>
            </Pressable>
          ))}
        </>
      )}
      {!!error && (
        <Text style={s.lensHint} accessibilityRole="alert">
          {error}
        </Text>
      )}
    </View>
  );
}
