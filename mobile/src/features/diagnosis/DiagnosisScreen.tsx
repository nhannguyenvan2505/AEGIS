import { useCallback, useEffect, useRef, useState } from 'react';
import { router, useFocusEffect } from 'expo-router';
import {
  Image,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { File } from 'expo-file-system';
import { Icon } from '../../components/Design';
import { useAuth } from '../../state/AuthContext';
import { ApiError, detect } from '../../services/api';
import type { Analysis } from '../../types/domain';
import { AnalysisResult } from './AnalysisResult';
import { LensCorners, LensGuide, LensHeader, LensProgress, LensRound } from './components/LensUI';
import { combineShots, MAX_SHOTS, validateScanImage } from './scanHelpers';
import { s } from '../../styles/generated/styles';
import { keepSize } from '../../styles/scale';

const guidePhoto = require('../../../assets/images/scan/la-lua.jpg');
export function DiagnosisScreen() {
  const { session, ready } = useAuth();
  return (
    <ScanSession key={session?.user.id ?? 'guest'} token={session?.access_token} ready={ready} />
  );
}
function ScanSession({ token, ready }: { token?: string; ready: boolean }) {
  const { expireSession } = useAuth();
  const [asset, setAsset] = useState<ImagePicker.ImagePickerAsset>();
  const [result, setResult] = useState<Analysis>();
  // Accepted photos of the leaf being checked; rejected ones never count.
  const [shots, setShots] = useState<Analysis[]>([]);
  const [error, setError] = useState('');
  const [operation, setOperation] = useState<'camera' | 'library' | 'scan'>();
  const [settingsNeeded, setSettingsNeeded] = useState(false);
  const locked = useRef(false);
  const active = useRef(true);
  const busy = !!operation;
  const accept = useCallback((picked: ImagePicker.ImagePickerAsset) => {
    const problem = validateScanImage(picked);
    if (problem) {
      setError(problem);
      return;
    }
    setAsset(picked);
    setResult(undefined);
    setError('');
  }, []);
  useEffect(() => {
    active.current = true;
    if (Platform.OS === 'android')
      void ImagePicker.getPendingResultAsync()
        .then(pending => {
          if (
            active.current &&
            !locked.current &&
            pending &&
            !('code' in pending) &&
            !pending.canceled
          )
            accept(pending.assets[0]);
        })
        .catch(() => {});
    return () => {
      active.current = false;
    };
  }, [accept]);
  async function pick(camera: boolean) {
    if (locked.current) return;
    locked.current = true;
    setOperation(camera ? 'camera' : 'library');
    setError('');
    setSettingsNeeded(false);
    try {
      if (camera) {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!active.current) return;
        if (!permission.granted) {
          setError('Cần quyền camera để chụp ảnh. Bạn vẫn có thể tải ảnh từ thư viện.');
          setSettingsNeeded(!permission.canAskAgain);
          return;
        }
      }
      const options: ImagePicker.ImagePickerOptions = {
        mediaTypes: ['images'],
        quality: 0.8,
        allowsMultipleSelection: false,
      };
      const picked = camera
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);
      if (active.current && !picked.canceled) accept(picked.assets[0]);
    } catch {
      if (active.current)
        setError('Không mở được ảnh hoặc camera. Hãy thử lại hoặc chọn ảnh khác.');
    } finally {
      locked.current = false;
      if (active.current) setOperation(undefined);
    }
  }
  async function analyze() {
    if (!asset || !token || locked.current) return;
    locked.current = true;
    setOperation('scan');
    setError('');
    setResult(undefined);
    try {
      const body = new FormData();
      if (Platform.OS === 'web' && asset.file) body.append('image', asset.file);
      else body.append('image', new File(asset.uri));
      const response = await detect(token, body);
      if (active.current) {
        setResult(response);
        if (!response.rejected)
          // The same file scanned twice comes back as the same record: count it once.
          setShots(previous => [
            ...previous.filter(shot => shot.analysis_id !== response.analysis_id),
            response,
          ]);
      }
    } catch (err) {
      if (!active.current) return;
      if (err instanceof ApiError && err.status === 401) {
        void expireSession(token).catch(() => {});
        return;
      }
      setError(
        err instanceof Error
          ? err.message
          : 'Chưa phân tích được ảnh. Hãy kiểm tra lịch sử trước khi gửi lại.',
      );
    } finally {
      locked.current = false;
      if (active.current) setOperation(undefined);
    }
  }
  const scanning = operation === 'scan';
  const done = !!result && !result.rejected;
  const rejected = !!result?.rejected;
  // A little over a third of the screen, leaving room for the guide below it.
  const { height: windowHeight } = useWindowDimensions();
  const finderHeight = Math.round(Math.min(370, Math.max(230, windowHeight * 0.35)));
  function reset() {
    setAsset(undefined);
    setResult(undefined);
    setError('');
    setSettingsNeeded(false);
  }
  function newLeaf() {
    setShots([]);
    reset();
  }
  const preview = asset ? { uri: asset.uri } : undefined;
  const combined = shots.length > 1 ? combineShots(shots) : undefined;

  if (done)
    return (
      <SafeAreaView style={s.lensPage} edges={['top', 'bottom']}>
        <LensHeader eyebrow="QUÉT LÁ" title="Kết quả quét" />
        <ScrollView contentContainerStyle={s.lensResultScroll}>
          {combined && (
            <View style={s.lensCard} accessibilityLiveRegion="polite">
              <Text style={s.lensCardTitle}>Gộp {shots.length} ảnh của lá này</Text>
              <Text style={s.lensCardTitle}>{combined.title}</Text>
              <Text style={s.lensCardText}>{combined.body}</Text>
            </View>
          )}
          <AnalysisResult
            result={result}
            image={preview}
            imageSize={asset && { width: asset.width, height: asset.height }}
          />
          {shots.length < MAX_SHOTS && (
            <Pressable accessibilityRole="button" onPress={reset} style={s.lensSecondary}>
              <Icon name="plus" size={18} color="#0a7544" />
              <Text style={s.lensSecondaryText}>
                Chụp thêm ảnh lá này ({shots.length}/{MAX_SHOTS})
              </Text>
            </Pressable>
          )}
          <Pressable
            accessibilityRole="button"
            onPress={newLeaf}
            style={({ pressed }) => [s.lensResultButton, pressed && s.lensPressed]}
          >
            <Icon name="camera" size={20} color="#ffffff" />
            <Text style={s.lensResultButtonText}>Quét lá mới</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/history')}
            style={s.lensResultLink}
          >
            <Text style={s.lensResultLinkText}>Xem lịch sử quét</Text>
          </Pressable>
        </ScrollView>
      </SafeAreaView>
    );

  const heading = scanning ? 'Đang phân tích' : rejected ? 'Ảnh chưa đạt' : 'Quét lá';
  return (
    <SafeAreaView style={s.lensPage} edges={['top', 'bottom']}>
      <LensHeader eyebrow="AEGIS / KIỂM TRA LÁ" title={heading} disabled={scanning} />
      <ScrollView contentContainerStyle={s.lensBody} showsVerticalScrollIndicator={false}>
        <View style={s.lensFinderFrame}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={asset ? 'Ảnh lá lúa đã chọn để quét' : 'Chụp ảnh lá lúa'}
            disabled={!!asset || busy || !ready}
            onPress={() => void pick(true)}
            style={[s.lensFinder, { height: finderHeight }]}
          >
            {preview ? (
              <Image source={preview} resizeMode="contain" style={s.lensFill} />
            ) : (
              <>
                <Image source={guidePhoto} resizeMode="cover" style={[s.lensFill, s.lensDim]} />
                <View style={s.lensFinderIcon}>
                  <Icon name="camera" size={30} color="#0a7544" />
                </View>
                <View style={s.lensFinderLabel}>
                  <Text maxFontSizeMultiplier={keepSize(1.2)} style={s.lensFinderLabelText}>
                    Chụp gần một lá, rõ vết bệnh
                  </Text>
                </View>
              </>
            )}
            <LensCorners />
          </Pressable>
        </View>
        {scanning && <LensProgress />}
        {!scanning && shots.length > 0 && (
          <Pressable accessibilityRole="button" onPress={newLeaf} style={s.lensResultLink}>
            <Text style={s.lensResultLinkText}>
              Đang chụp thêm cho một lá (đã có {shots.length} ảnh). Bấm để bắt đầu lá mới.
            </Text>
          </Pressable>
        )}
        {!asset && !scanning && !rejected ? (
          <LensGuide />
        ) : (
          <View style={s.lensCard} accessibilityLiveRegion="polite">
            <Text style={s.lensCardTitle}>
              {scanning
                ? 'AI đang tìm vết bệnh'
                : rejected
                  ? 'Hãy chụp lại ảnh khác'
                  : 'Ảnh đã sẵn sàng'}
            </Text>
            <Text style={s.lensCardText}>
              {scanning
                ? 'Đang kiểm tra các vùng nghi ngờ trên lá. Kết quả sẽ được lưu vào lịch sử.'
                : rejected
                  ? result?.message || 'Ảnh bị mờ hoặc chưa phải lá lúa. Hãy chụp lại nơi đủ sáng.'
                  : token
                    ? 'Nhấn Quét bằng AI để xem kết quả.'
                    : 'Đăng nhập để phân tích ảnh này.'}
            </Text>
          </View>
        )}
        {!!error && (
          <View style={s.lensError} accessibilityRole="alert">
            <Icon name="alert-circle" size={19} color="#9e2725" />
            <Text style={s.lensErrorText}>{error}</Text>
          </View>
        )}
        {settingsNeeded && (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              void Linking.openSettings().catch(() =>
                setError('Không mở được cài đặt. Hãy cấp quyền camera trong cài đặt thiết bị.'),
              );
            }}
            style={s.lensSecondary}
          >
            <Icon name="settings" size={18} color="#0a7544" />
            <Text style={s.lensSecondaryText}>Mở cài đặt camera</Text>
          </Pressable>
        )}
      </ScrollView>
      {!scanning && (
        <View style={s.lensBar}>
          {rejected ? (
            <Pressable
              accessibilityRole="button"
              onPress={reset}
              style={({ pressed }) => [s.lensPrimary, pressed && s.lensPressed]}
            >
              <Icon name="refresh-cw" size={20} color="#ffffff" />
              <Text style={s.lensPrimaryText}>Chụp lại</Text>
            </Pressable>
          ) : asset ? (
            <>
              <Pressable
                accessibilityRole="button"
                disabled={busy || !ready}
                onPress={() => (token ? void analyze() : router.push('/login'))}
                style={({ pressed }) => [
                  s.lensPrimary,
                  pressed && s.lensPressed,
                  (busy || !ready) && s.lensDisabled,
                ]}
              >
                <Icon name={token ? 'zap' : 'log-in'} size={20} color="#ffffff" />
                <Text style={s.lensPrimaryText}>
                  {token ? 'Quét bằng AI' : 'Đăng nhập để quét'}
                </Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={reset} style={s.lensSecondary}>
                <Text style={s.lensSecondaryText}>Chọn ảnh khác</Text>
              </Pressable>
            </>
          ) : (
            <View style={s.lensShutterRow}>
              <LensRound
                label="Thư viện"
                icon="image"
                disabled={busy || !ready}
                onPress={() => void pick(false)}
              />
              <LensRound
                label="Chụp ảnh"
                icon="camera"
                primary
                disabled={busy || !ready}
                onPress={() => void pick(true)}
              />
              <LensRound label="Lịch sử" icon="clock" onPress={() => router.push('/history')} />
            </View>
          )}
        </View>
      )}
    </SafeAreaView>
  );
}
