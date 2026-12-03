import { ApiError, request } from '../../services/api';
import type { FarmPlot, FarmSeason } from '../farms/client';
import {
  detailDate,
  forecastReason,
  loadForecastDetail,
  type ForecastDetail,
} from './forecastDetail';
import {
  fieldStatus,
  forecastNumber,
  type FieldStatus,
  type ForecastField,
} from './forecastFields';

export const MODEL_FORECAST_TITLE = 'Dự báo của model (dữ liệu mô phỏng)';
export const MODEL_FORECAST_NOTE =
  'Chỉ hỗ trợ quyết định, chưa xác nhận lúa đã nhiễm bệnh. Dự báo tính từ dữ liệu mô phỏng, không phải số đo cảm biến của ruộng.';

/** `null` when this backend has no forecast service, so the screen shows nothing for it. */
export async function loadModelForecast(
  token: string,
  plot: FarmPlot,
  season: FarmSeason | null,
): Promise<ForecastDetail | null> {
  try {
    const { forecast } = await request<{ forecast?: { api_available?: boolean } }>(
      '/mobile/capabilities',
      {},
      token,
    );
    if (forecast?.api_available !== true) return null;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
  return loadForecastDetail(token, plot, season);
}

export function modelForecastSummary(field: ForecastField): {
  title: string;
  tone: FieldStatus['tone'];
  lines: string[];
} {
  const { tone } = fieldStatus(field);
  const plain = (title: string, lines: string[] = []) => ({ title, tone, lines });
  if (field.error) return plain('Chưa tải đủ dữ liệu dự báo', [field.error]);
  if (!field.season) return plain('Ruộng chưa có mùa vụ theo dõi');
  if (!field.source) return plain('Mùa vụ chưa có dữ liệu mô phỏng để dự báo');
  const forecast = field.forecast;
  if (!forecast) return plain('Chưa có dự báo cho dữ liệu hiện tại');
  if (forecast.status !== 'forecast_ready')
    return plain('Chưa đủ dữ liệu để dự báo', forecast.reasons.map(forecastReason));
  return plain(tone === 'high' ? 'Nguy cơ đạo ôn lá cao' : 'Nguy cơ đạo ôn lá thấp', [
    `Điểm mô hình ${forecastNumber(forecast.score!, 3)} · chưa hiệu chuẩn, không phải xác suất nhiễm bệnh.`,
    `Dự báo ${forecast.horizon_hours} giờ, đến ${detailDate(forecast.target_window_end)} (giờ mô phỏng).`,
    `Phiên bản model: ${forecast.model_version}`,
  ]);
}
