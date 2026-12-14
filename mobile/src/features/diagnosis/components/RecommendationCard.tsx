import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { recommendations, type Recommendation } from '../../../services/api';
import { useAuth } from '../../../state/AuthContext';
import { s } from '../../../styles/generated/styles';
import { diseaseName } from '../scanHelpers';

type State = { disease: string; items?: Recommendation[]; failed?: boolean };

/** What the administrator recommends for the disease of the selected box. */
export function RecommendationCard({ disease }: { disease: string }) {
  const { session } = useAuth();
  const token = session?.access_token;
  const [state, setState] = useState<State>({ disease });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!token) return;
    let active = true;
    setState({ disease });
    recommendations(token, disease)
      .then(({ items }) => active && setState({ disease, items }))
      .catch(() => active && setState({ disease, failed: true }));
    return () => {
      active = false;
    };
  }, [token, disease, attempt]);

  if (!token) return null;
  // The answer for the previously selected disease must not show under the new one.
  const { items, failed } = state.disease === disease ? state : ({} as Partial<State>);

  return (
    <View style={s.card}>
      <Text accessibilityRole="header" style={s.heading}>
        Khuyến nghị · {diseaseName(disease)}
      </Text>
      {failed ? (
        <>
          <Text style={s.lensHint} accessibilityRole="alert">
            Chưa tải được khuyến nghị.
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => setAttempt(attempt + 1)}
            style={s.lensSecondary}
          >
            <Text style={s.lensSecondaryText}>Thử lại</Text>
          </Pressable>
        </>
      ) : !items ? (
        <ActivityIndicator accessibilityLabel="Đang tải khuyến nghị" color="#0e9a5f" />
      ) : items.length === 0 ? (
        <Text style={s.lensHint}>Chưa có khuyến nghị cho bệnh này.</Text>
      ) : (
        items.map((item) => (
          <View key={item.id}>
            <Text style={s.lensScoreTitle}>{item.title}</Text>
            <Text style={s.lensScoreText}>{item.recommendation_text}</Text>
            {!!item.precautions && <Text style={s.lensHint}>Lưu ý: {item.precautions}</Text>}
            {!!item.source_reference && (
              <Text style={s.lensHint} selectable>
                Nguồn: {item.source_reference}
              </Text>
            )}
          </View>
        ))
      )}
    </View>
  );
}
