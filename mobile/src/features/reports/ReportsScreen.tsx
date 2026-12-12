import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { router } from 'expo-router';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { Icon } from '../../components/Design';
import { s } from '../../styles/generated/styles';
import { keepSize } from '../../styles/scale';
import { useAuth } from '../../state/AuthContext';
import { useFarmWorkspace } from '../farms/FarmWorkspace';
import type { FarmPlot } from '../farms/client';
import { useFarmActionFocus, useFarmData } from '../farms/useFarmData';
import { HomePlotPicker } from '../dashboard/components/HomePlotPicker';
import { ApiError } from '../../services/api';
import {
  ProfileButton,
  ProfileNotice,
  ProfilePage,
  ProfileSheet,
} from '../profile/components/ProfileUI';
import { reportDataSource } from './reportData';
import { createReportFile, shareReportFile, type ReportFormat } from './reportExport';
import {
  alertStatusLabel,
  alertSummary,
  defaultReportRange,
  DIAGNOSIS_SCOPE_NOTE,
  FORECAST_NOTE,
  reportConclusion,
  reportHasData,
  reportKey,
  reportModelLines,
  reportNumber,
  reportRangeDays,
  reportRangeLabel,
  reportShortRange,
  reportSourceLines,
  reportTimestamp,
  type ReportData,
  type ReportInput,
} from './reportModel';
import { EnvironmentPanel } from './components/ReportCharts';
import { ReportFullPreview } from './components/ReportDocumentPreview';
import { ReportPeriodPicker } from './components/ReportPeriodPicker';

function ReportCard({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <View style={s.reportCard}>
      <View style={s.reportCardHeading}>
        <Text accessibilityRole="header" style={s.reportCardTitle}>
          {title}
        </Text>
        {action}
      </View>
      {children}
    </View>
  );
}

function ReportSession() {
  const { session, expireSession } = useAuth();
  const workspace = useFarmWorkspace();
  const { loadPlots, selectedFarmId, selectFarm } = workspace;
  const farm = workspace.farms.find(item => item.id === selectedFarmId) ?? workspace.farms[0];
  const farmId = farm?.id;
  const [selectedPlot, setSelectedPlot] = useState<FarmPlot>();
  const [range, setRange] = useState(defaultReportRange);
  const [sheet, setSheet] = useState<'plot' | 'period' | 'alerts'>();
  const [preview, setPreview] = useState<ReportData>();
  const [exporting, setExporting] = useState<ReportFormat>();
  const [exportError, setExportError] = useState('');
  const exportingRef = useRef(false);
  const active = useRef(true);
  const stillHere = useFarmActionFocus();
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const plotsLoader = useCallback(
    async () => ({ farmId, plots: farmId ? await loadPlots(farmId) : [] }),
    [farmId, loadPlots],
  );
  const plotsResource = useFarmData(plotsLoader);
  const plots = plotsResource.data?.farmId === farmId ? (plotsResource.data?.plots ?? []) : [];
  const plot =
    plotsResource.data?.farmId === farmId
      ? (plots.find(item => item.id === selectedPlot?.id) ?? plots[0])
      : selectedPlot?.farm_id === farmId
        ? selectedPlot
        : undefined;
  const input: ReportInput | null = farm && plot ? { farm, plot, range } : null;
  const request = input ? JSON.stringify(input) : '';
  const requestedKey = input ? reportKey(input) : '';
  const token = session?.access_token;
  const loader = useCallback(async () => {
    if (!request) return null;
    try {
      return await reportDataSource.load(JSON.parse(request) as ReportInput, token);
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 401 && token)
        void expireSession(token).catch(() => {});
      throw reason;
    }
  }, [request, token, expireSession]);
  const resource = useFarmData(loader);
  const report = resource.data?.key === requestedKey ? resource.data : null;
  const problem = workspace.error || plotsResource.error || resource.error;
  const loading =
    !problem &&
    (workspace.loading || plotsResource.loading || resource.loading || (!!request && !report));
  const hasData = !!report && reportHasData(report);
  function retry() {
    setExportError('');
    void workspace.load();
    plotsResource.reload();
    resource.reload();
  }
  function openCurrentForecast() {
    setSheet(undefined);
    if (session && farm && plot)
      router.push({ pathname: '/analysis/[plotId]', params: { farmId: farm.id, plotId: plot.id } });
    else router.push('/analysis');
  }
  async function exportFile(format: ReportFormat) {
    if (!report || !hasData || loading || exportingRef.current) return;
    exportingRef.current = true;
    setExporting(format);
    setExportError('');
    try {
      const uri = await createReportFile(report, format);
      if (stillHere()) await shareReportFile(uri, format);
    } catch {
      if (stillHere()) setExportError('Chưa xuất được báo cáo PDF. Vui lòng thử lại.');
    } finally {
      exportingRef.current = false;
      if (active.current) setExporting(undefined);
    }
  }

  const showExport = loading || (hasData && !problem);
  const exportBar =
    showExport || !!exportError ? (
      <>
        {!!exportError && <ProfileNotice message={exportError} />}
        {showExport && (
          <ProfileButton
            title={exporting === 'pdf' ? 'Đang tạo PDF…' : 'Xuất PDF'}
            icon="file-text"
            testID="report-export-pdf"
            busy={exporting === 'pdf'}
            disabled={loading || !hasData || !!exporting}
            onPress={() => void exportFile('pdf')}
          />
        )}
      </>
    ) : undefined;

  return (
    <ProfilePage title="Báo cáo thống kê" backTo="/profile" footer={exportBar}>
      <View style={s.reportFilters}>
        <Pressable
          testID="report-select-plot"
          accessibilityRole="button"
          accessibilityLabel={
            plot ? `Chọn ruộng báo cáo, đang chọn ${plot.name}` : 'Chọn ruộng báo cáo'
          }
          disabled={!!exporting}
          onPress={() => setSheet('plot')}
          style={({ pressed }) => [s.reportFilter, pressed && s.profilePressed]}
        >
          <View style={s.profileGrow}>
            <Text maxFontSizeMultiplier={keepSize(1.2)} style={s.reportFilterLabel}>
              Ruộng
            </Text>
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={keepSize(1.2)}
              style={s.reportFilterValue}
            >
              {plot?.name ??
                (workspace.loading || plotsResource.loading ? 'Đang tải…' : 'Chọn ruộng')}
            </Text>
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={keepSize(1.2)}
              style={s.reportFilterLabel}
            >
              {plot
                ? [plot.area_ha === null ? null : `${reportNumber(plot.area_ha)} ha`, farm?.name]
                    .filter(Boolean)
                    .join(' · ')
                : 'Chưa chọn'}
            </Text>
          </View>
          <Icon name="chevron-down" color="#4b5563" size={16} />
        </Pressable>
        <Pressable
          testID="report-select-period"
          accessibilityRole="button"
          accessibilityLabel={`Chọn kỳ báo cáo, đang chọn ${reportRangeLabel(range)}`}
          disabled={!!exporting}
          onPress={() => setSheet('period')}
          style={({ pressed }) => [s.reportFilter, pressed && s.profilePressed]}
        >
          <View style={s.profileGrow}>
            <Text maxFontSizeMultiplier={keepSize(1.2)} style={s.reportFilterLabel}>
              Kỳ báo cáo
            </Text>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
              maxFontSizeMultiplier={keepSize(1.2)}
              style={s.reportFilterValue}
            >
              {reportShortRange(range)}
            </Text>
            <Text maxFontSizeMultiplier={keepSize(1.2)} style={s.reportFilterLabel}>
              {reportRangeDays(range)} ngày
            </Text>
          </View>
          <Icon name="chevron-down" color="#4b5563" size={16} />
        </Pressable>
      </View>
      {report && !loading && (
        <View style={s.reportAsOf}>
          <Icon name="check-circle" size={16} color="#0b7a54" />
          <Text style={s.reportMuted}>
            {report.environment.latest_observed_at
              ? `Số đo mới nhất ${reportTimestamp(report.environment.latest_observed_at)}`
              : `Tổng hợp ${reportTimestamp(report.generated_at)}`}
          </Text>
        </View>
      )}
      {!!problem && (
        <>
          <ProfileNotice message={problem} />
          <ProfileButton title="Thử tải lại báo cáo" outline onPress={retry} />
        </>
      )}

      {loading && (
        <View testID="report-loading" style={s.reportLoading}>
          <ActivityIndicator color="#0b7a54" />
          <View style={s.profileGrow}>
            <Text style={s.reportPlotName}>Đang tổng hợp báo cáo</Text>
            <Text style={s.reportMuted}>
              {plot?.name ?? 'Ruộng của bạn'} · {reportRangeLabel(range)}
            </Text>
          </View>
        </View>
      )}
      {!loading && !problem && !hasData && (
        <View testID="report-empty" style={s.reportEmpty}>
          <Icon name="bar-chart-2" size={38} color="#0b7a54" />
          <Text style={s.reportEmptyTitle}>Chưa có dữ liệu báo cáo</Text>
          <Text style={s.reportEmptyText}>
            {plot?.name ?? 'Ruộng của bạn'} · {reportRangeLabel(range)}. Hãy thử chọn ruộng khác
            hoặc mở rộng khoảng ngày.
          </Text>
          <ProfileButton
            title="Đổi ruộng hoặc kỳ báo cáo"
            outline
            onPress={() => setSheet(plot ? 'period' : 'plot')}
          />
        </View>
      )}

      {!loading && !problem && hasData && report && (
        <>
          <ReportCard title="Quan trắc môi trường">
            <EnvironmentPanel days={report.environment.days} />
            {reportSourceLines(report).map(line => (
              <Text key={line} style={s.reportFootnote}>
                {line}
              </Text>
            ))}
          </ReportCard>
          <ReportCard
            title="Khám lúa bằng AI"
            action={
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Mở khám lúa bằng ảnh"
                onPress={() => router.push('/diagnosis')}
                style={s.reportIconAction}
              >
                <Icon name="maximize" size={19} color="#0b7a54" />
              </Pressable>
            }
          >
            <Text style={s.reportMuted}>{report.diagnoses.total} ảnh được đánh giá trong kỳ</Text>
            <View style={s.reportStats}>
              {(
                [
                  ['Nghi có vùng bệnh', report.diagnoses.suspected],
                  ['Chưa đủ tin cậy', report.diagnoses.uncertain],
                  ['Chưa thấy dấu hiệu', report.diagnoses.no_sign],
                ] as const
              ).map(([label, value], index) => (
                <View key={label} style={[s.reportStat, index > 0 && s.reportStatDivided]}>
                  <Text style={s.reportStatValue}>{value}</Text>
                  <Text style={s.reportStatLabel}>{label}</Text>
                </View>
              ))}
            </View>
            {reportModelLines(report).map(line => (
              <Text key={line} style={s.reportFootnote}>
                {line}
              </Text>
            ))}
            <Text style={s.reportFootnote}>
              {DIAGNOSIS_SCOPE_NOTE} Số lần AI nghi ngờ không phải số ca nhiễm bệnh.
            </Text>
          </ReportCard>
          <ReportCard title="Dự báo nguy cơ">
            <Text style={s.reportMuted}>{FORECAST_NOTE}</Text>
          </ReportCard>
          <ReportCard title="Tổng hợp cảnh báo">
            <Text style={s.reportMuted}>{alertSummary(report)}</Text>
            {report.alerts?.items.length ? (
              <Pressable
                testID="report-open-alerts"
                accessibilityRole="button"
                onPress={() => setSheet('alerts')}
                style={s.reportAlertLink}
              >
                <Text style={s.reportAlertLinkText}>
                  {report.alerts.items[0].title} ·{' '}
                  {reportTimestamp(report.alerts.items[0].generated_at)}
                </Text>
                <Icon name="chevron-right" size={20} color="#0b7a54" />
              </Pressable>
            ) : (
              <Text style={s.reportFootnote}>Không có cảnh báo trong kỳ đã chọn.</Text>
            )}
          </ReportCard>
          <Pressable
            testID="report-open-preview"
            accessibilityRole="button"
            accessibilityLabel="Xem trước báo cáo, 2 trang"
            onPress={() => setPreview(report)}
            style={({ pressed }) => [s.reportPreviewCard, pressed && s.profilePressed]}
          >
            <View style={s.reportPreviewIcon}>
              <Icon name="file-text" size={20} color="#0b7a54" />
            </View>
            <View style={s.profileGrow}>
              <Text style={s.reportCardTitle}>Xem trước báo cáo</Text>
              <Text style={s.reportMuted}>2 trang · {report.plot.name}</Text>
            </View>
            <Icon name="chevron-right" size={18} color="#0b7a54" />
          </Pressable>
        </>
      )}

      {hasData && !loading && (
        <Text style={s.reportFootnote}>
          Xuất theo ruộng và kỳ đang chọn. Kết quả AI chỉ hỗ trợ theo dõi, không thay thế xác minh
          thực tế.
        </Text>
      )}

      {sheet === 'plot' && (
        <ProfileSheet title="Chọn ruộng báo cáo" onClose={() => setSheet(undefined)}>
          <HomePlotPicker
            farmId={farmId}
            plotId={plot?.id}
            onClose={() => setSheet(undefined)}
            onSelect={item => {
              selectFarm(item.farm_id);
              setSelectedPlot(item);
              setExportError('');
              setSheet(undefined);
            }}
          />
        </ProfileSheet>
      )}
      {sheet === 'period' && (
        <ProfileSheet title="Chọn kỳ báo cáo" onClose={() => setSheet(undefined)}>
          <ReportPeriodPicker
            range={range}
            onApply={value => {
              setRange(value);
              setExportError('');
              setSheet(undefined);
            }}
          />
        </ProfileSheet>
      )}
      {sheet === 'alerts' && report && (
        <ProfileSheet title="Cảnh báo trong kỳ" onClose={() => setSheet(undefined)}>
          {report.alerts?.items.map(alert => (
            <View key={alert.id} style={s.reportAlertDetail}>
              <Text style={s.reportPlotName}>{alert.title}</Text>
              <Text style={s.reportMuted}>
                {reportTimestamp(alert.generated_at)} · {alertStatusLabel(alert.status)}
              </Text>
            </View>
          ))}
          <Text style={s.reportMuted}>{reportConclusion(report)}</Text>
          <ProfileButton title="Xem dự báo hiện tại" onPress={openCurrentForecast} />
          <ProfileButton title="Đóng" outline onPress={() => setSheet(undefined)} />
        </ProfileSheet>
      )}
      {preview && <ReportFullPreview report={preview} onClose={() => setPreview(undefined)} />}
    </ProfilePage>
  );
}

export function ReportsScreen() {
  const { session, ready } = useAuth();
  if (session) return <ReportSession key={session.user.id} />;
  return (
    <ProfilePage title="Báo cáo thống kê" backTo="/profile">
      <View testID="report-sign-in" style={s.reportEmpty}>
        <Icon name="bar-chart-2" size={38} color="#0b7a54" />
        <Text style={s.reportEmptyTitle}>Báo cáo ruộng</Text>
        <Text style={s.reportEmptyText}>
          {ready ? 'Đăng nhập để xem báo cáo từ dữ liệu của bạn.' : 'Đang khôi phục phiên…'}
        </Text>
        {ready && <ProfileButton title="Đăng nhập" outline onPress={() => router.push('/login')} />}
      </View>
    </ProfilePage>
  );
}
