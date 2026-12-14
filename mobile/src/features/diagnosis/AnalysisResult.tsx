import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Image, Pressable, Text, View, type ImageURISource } from 'react-native';
import { Icon, type IconName } from '../../components/Design';
import { s } from '../../styles/generated/styles';
import type { Analysis } from '../../types/domain';
import { DiseaseGuide } from './components/LensUI';
import { RecommendationCard } from './components/RecommendationCard';
import { ResultFeedback } from './components/ResultFeedback';
import { ScanImagePlaceholder } from './components/ScanImagePlaceholder';
import { confirmedName, diseaseName, resultSummary, scanDate } from './scanHelpers';
import { useAuthenticatedImage, type ResolvedImageState } from './useAuthenticatedImage';

const rejectionTitles: Record<string, string> = {
  rejected_non_rice: 'Chưa nhận ra cây lúa trong ảnh',
  rejected_poor_quality: 'Ảnh chưa đủ chất lượng để phân tích',
  rejected_uncertain_scope: 'Chưa chắc đây là cây lúa',
};

// Early leaf blast looks like brown spot, and the labelling rule calls such lesions brown spot.
const BROWN_SPOT_FOLLOW_UP =
  'Đốm nâu và đạo ôn giai đoạn đầu rất giống nhau. Hãy xem lại lá sau vài ngày; nếu vết kéo dài và có tâm xám hoặc trắng thì có thể là đạo ôn, nên báo cán bộ kỹ thuật.';

type Size = { width: number; height: number };
type Detection = Analysis['detections'][number];

/** Boxes arrive in pixels of the original photo, so its size is needed to place them. */
function useImageSize(source?: ImageURISource, known?: Size) {
  const [loaded, setLoaded] = useState<Size & { uri: string }>();
  // Strings, not the source object: callers build a new object on every render.
  const uri = source?.uri;
  const authorization = source?.headers?.Authorization;
  useEffect(() => {
    if (!uri || known) return;
    let active = true;
    const done = (width: number, height: number) => {
      if (active) setLoaded({ uri, width, height });
    };
    // Without the size the photo is still shown, only without boxes.
    if (authorization)
      Image.getSizeWithHeaders(uri, { Authorization: authorization }, done, () => {});
    else Image.getSize(uri, done, () => {});
    return () => {
      active = false;
    };
  }, [uri, authorization, known]);
  return known ?? (loaded && loaded.uri === uri ? loaded : undefined);
}

function BoxedPhoto({
  imageState,
  size,
  detections,
  selected,
  onSelect,
}: {
  imageState: ResolvedImageState;
  size?: Size;
  detections: Detection[];
  selected: number;
  onSelect: (index: number) => void;
}) {
  const [frame, setFrame] = useState<Size>();
  const [failedUri, setFailedUri] = useState<string>();
  const resolvedUri = imageState.source?.uri;
  const failed = imageState.failed || (!!resolvedUri && failedUri === resolvedUri);
  const ready = !failed && !imageState.loading && !!imageState.source;
  // Same fit as resizeMode="contain", so the boxes line up with the drawn photo.
  const scale = frame && size ? Math.min(frame.width / size.width, frame.height / size.height) : 0;
  const left = scale ? (frame!.width - size!.width * scale) / 2 : 0;
  const top = scale ? (frame!.height - size!.height * scale) / 2 : 0;
  return (
    <View style={s.lensPhoto} onLayout={event => setFrame(event.nativeEvent.layout)}>
      {failed ? (
        <ScanImagePlaceholder />
      ) : !ready ? (
        <View style={[s.lensFill, { alignItems: 'center', justifyContent: 'center' }]}>
          <ActivityIndicator color="#ffffff" />
        </View>
      ) : (
        <Image
          source={imageState.source!}
          resizeMode="contain"
          style={s.lensFill}
          accessibilityLabel="Ảnh lá lúa đã quét"
          onError={() => setFailedUri(resolvedUri)}
        />
      )}
      {!!scale &&
        ready &&
        detections.map((item, index) => (
          <Pressable
            key={index}
            accessibilityRole="button"
            accessibilityLabel={`Vùng ${index + 1}, ${diseaseName(item.disease)}`}
            onPress={() => onSelect(index)}
            style={[
              s.lensBox,
              index === selected && s.lensBoxSelected,
              {
                left: left + item.bbox.x1 * scale,
                top: top + item.bbox.y1 * scale,
                width: (item.bbox.x2 - item.bbox.x1) * scale,
                height: (item.bbox.y2 - item.bbox.y1) * scale,
              },
            ]}
          >
            <View style={s.lensBoxTag}>
              <Text style={s.lensBoxTagText}>{index + 1}</Text>
            </View>
          </Pressable>
        ))}
    </View>
  );
}

function Note({ tone, icon, text }: { tone: 'info' | 'warn'; icon: IconName; text: string }) {
  const color = tone === 'info' ? '#0a528f' : '#7a5200';
  return (
    <View style={[s.lensNote, tone === 'info' ? s.lensNoteInfo : s.lensNoteWarn]}>
      <Icon name={icon} size={20} color={color} />
      <Text style={[s.lensNoteText, { color }]}>{text}</Text>
    </View>
  );
}

/** An administrator already named this very photo: their answer replaces the AI's. */
function ConfirmedResult({ result, image }: { result: Analysis; image?: ImageURISource }) {
  const resolvedImage = useAuthenticatedImage(image);
  return (
    <View style={s.lensResult} accessibilityLiveRegion="polite">
      {image && (
        <BoxedPhoto imageState={resolvedImage} detections={[]} selected={0} onSelect={() => {}} />
      )}
      <View style={s.lensScore}>
        <Icon name="check-circle" size={34} color="#0e9a5f" />
        <View style={s.lensScoreBody}>
          <Text accessibilityRole="header" style={s.lensScoreTitle}>
            {confirmedName(result.confirmed!.label)}
          </Text>
          <Text style={s.lensScoreText}>Quản trị viên đã xác nhận cho đúng ảnh này</Text>
        </View>
      </View>
      {['rice_blast', 'brown_spot', 'sheath_blight'].includes(result.confirmed!.label) && (
        <RecommendationCard disease={result.confirmed!.label} />
      )}
      <Note
        tone="info"
        icon="info"
        text="Đây không phải kết quả AI tự đoán. Vẫn nên ra ruộng kiểm tra trước khi quyết định dùng thuốc."
      />
    </View>
  );
}

function RejectionResult({ result }: { result: Analysis }) {
  return (
    <View style={s.lensResult} accessibilityLiveRegion="polite">
      <View style={s.lensScore}>
        <Icon name="alert-triangle" size={34} color="#b26a00" />
        <View style={s.lensScoreBody}>
          <Text accessibilityRole="header" style={s.lensScoreTitle}>
            {rejectionTitles[result.status] ?? 'Không phân tích được ảnh'}
          </Text>
          <Text style={s.lensScoreText}>
            {result.message || 'Hãy chụp lại ảnh lá lúa rõ nét, đủ sáng.'}
          </Text>
        </View>
      </View>
      <Text style={s.lensHint}>
        Ảnh này không được lưu vào lịch sử và không có kết quả chẩn đoán bệnh.
      </Text>
    </View>
  );
}

export function AnalysisResult({
  result,
  image,
  imageSize,
}: {
  result: Analysis;
  /** The scanned photo; boxes are drawn on it when its size is known. */
  image?: ImageURISource;
  imageSize?: Size;
}) {
  const [selected, setSelected] = useState(0);
  const resolvedImage = useAuthenticatedImage(image);
  const knownWidth = imageSize?.width ?? result.image?.width;
  const knownHeight = imageSize?.height ?? result.image?.height;
  const knownSize = useMemo(
    () =>
      knownWidth && knownHeight && knownWidth > 0 && knownHeight > 0
        ? { width: knownWidth, height: knownHeight }
        : undefined,
    [knownWidth, knownHeight],
  );
  const size = useImageSize(resolvedImage.source, knownSize);
  if (result.confirmed) return <ConfirmedResult result={result} image={image} />;
  if (result.rejected) return <RejectionResult result={result} />;
  const { needsCheck, title, body } = resultSummary(result);
  const detections = [...result.detections].sort((a, b) => b.confidence - a.confidence);
  const index = Math.min(selected, Math.max(0, detections.length - 1));
  const current = detections[index];
  const percent = current ? Math.round(current.confidence * 100) : 0;
  const low = current?.confidence_level === 'low';
  const step = (delta: number) =>
    setSelected((index + delta + detections.length) % detections.length);

  return (
    <View style={s.lensResult} accessibilityLiveRegion="polite">
      {image && (
        <BoxedPhoto
          imageState={resolvedImage}
          size={size}
          detections={detections}
          selected={index}
          onSelect={setSelected}
        />
      )}
      {detections.length > 1 && (
        <View style={s.lensPager}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Vùng trước"
            onPress={() => step(-1)}
            style={s.lensPagerButton}
          >
            <Icon name="chevron-left" size={22} color="#056b3a" />
          </Pressable>
          <Text style={s.lensPagerText}>
            Vùng {index + 1} / {detections.length}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Vùng tiếp theo"
            onPress={() => step(1)}
            style={s.lensPagerButton}
          >
            <Icon name="chevron-right" size={22} color="#056b3a" />
          </Pressable>
        </View>
      )}
      {current ? (
        <View
          style={s.lensScore}
          accessible
          accessibilityLabel={`Nghi ngờ ${diseaseName(current.disease)}, độ tin cậy ${percent}%`}
        >
          <View style={[s.lensRing, { borderColor: low ? '#d98a00' : '#0e9a5f' }]}>
            <Text style={s.lensRingText}>{percent}%</Text>
          </View>
          <View style={s.lensScoreBody}>
            <Text accessibilityRole="header" style={s.lensScoreTitle}>
              Nghi ngờ · {diseaseName(current.disease)}
            </Text>
            <Text style={s.lensScoreText}>Độ tin cậy của vùng này</Text>
          </View>
        </View>
      ) : (
        <View style={s.lensScore}>
          <Icon
            name={needsCheck ? 'alert-triangle' : 'info'}
            size={34}
            color={needsCheck ? '#b26a00' : '#0e9a5f'}
          />
          <View style={s.lensScoreBody}>
            <Text accessibilityRole="header" style={s.lensScoreTitle}>
              {title}
            </Text>
            <Text style={s.lensScoreText}>{body}</Text>
          </View>
        </View>
      )}
      {low && (
        <Note
          tone="warn"
          icon="alert-triangle"
          text={`${current.confidence_label ? `${current.confidence_label}. ` : ''}Độ tin cậy thấp, cần ra ruộng kiểm tra trước khi xử lý.`}
        />
      )}
      {current && <RecommendationCard disease={current.disease} />}
      {detections.some(detection => detection.disease === 'brown_spot') && (
        <Note tone="info" icon="clock" text={BROWN_SPOT_FOLLOW_UP} />
      )}
      {!current && <DiseaseGuide title="Tự đối chiếu với lá của bạn" />}
      <Note
        tone="info"
        icon="info"
        text="Không phải chẩn đoán xác nhận. Nhờ cán bộ kỹ thuật kiểm tra trước khi quyết định dùng thuốc."
      />
      <Text style={s.lensHint}>
        Để rõ hơn: chụp gần một lá, vết bệnh chiếm rõ trong khung hình, đủ sáng, không bị mờ; chụp
        thêm mặt dưới lá.
      </Text>
      <Text style={s.lensHint}>Đã lưu vào lịch sử · {scanDate(result.created_at)}</Text>
      <ResultFeedback key={result.analysis_id} analysisId={result.analysis_id} />
    </View>
  );
}
