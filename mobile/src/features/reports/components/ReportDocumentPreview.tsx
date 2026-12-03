import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Icon } from '../../../components/Design';
import { s } from '../../../styles/generated/styles';
import {
  alertSummary,
  DIAGNOSIS_SCOPE_NOTE,
  FORECAST_NOTE,
  REPORT_PROVENANCE,
  reportConclusion,
  reportDate,
  reportModelLines,
  reportNumber,
  reportRangeLabel,
  reportSourceLines,
  reportTimestamp,
  sampleReportPoints,
  type ReportData,
} from '../reportModel';

export function ReportPaper({
  report,
  page = 1,
  compact = false,
}: {
  report: ReportData;
  page?: 1 | 2;
  compact?: boolean;
}) {
  const { environment, diagnoses, alerts } = report;
  return (
    <View style={s.reportPaper}>
      <Text style={s.reportPaperBrand}>AEGIS</Text>
      <Text style={s.reportPaperTitle}>BÁO CÁO THEO DÕI RUỘNG</Text>
      <Text style={s.reportPaperText}>
        {report.plot.name} · {report.farm.name}
      </Text>
      <Text style={s.reportPaperText}>{reportRangeLabel(report.range)}</Text>
      <View style={s.reportPaperRule} />
      {page === 1 ? (
        <>
          {[
            ['Số đo môi trường', `${environment.total_readings}`],
            ['Cảnh báo của ruộng', alerts ? `${alerts.total}` : '—'],
            ['Ảnh chẩn đoán (cả tài khoản)', `${diagnoses.total}`],
          ].map(([label, value]) => (
            <View key={label} style={s.reportPaperRow}>
              <Text style={s.reportPaperMuted}>{label}</Text>
              <Text style={s.reportPaperValue}>{value}</Text>
            </View>
          ))}
          {!compact && (
            <>
              <Text style={s.reportPaperHeading}>Quan trắc môi trường</Text>
              {sampleReportPoints(environment.days).map(day => (
                <View key={day.day} style={s.reportPaperObservation}>
                  <Text style={s.reportPaperValue}>{reportDate(day.day)}</Text>
                  <Text style={s.reportPaperText}>
                    {`Nhiệt độ ${reportNumber(day.temperature.average)} °C · Độ ẩm không khí ${reportNumber(day.humidity.average)}% (trung bình ${day.readings} số đo)`}
                  </Text>
                </View>
              ))}
              <Text style={s.reportPaperHeading}>Nguồn dữ liệu</Text>
              {reportSourceLines(report).map(line => (
                <Text key={line} style={s.reportPaperText}>
                  {line}
                </Text>
              ))}
            </>
          )}
        </>
      ) : (
        <>
          <Text style={s.reportPaperHeading}>Khám lúa bằng AI</Text>
          <Text style={s.reportPaperMuted}>{DIAGNOSIS_SCOPE_NOTE}</Text>
          <Text style={s.reportPaperText}>
            {diagnoses.suspected} nghi có vùng bệnh · {diagnoses.uncertain} chưa đủ độ tin cậy ·{' '}
            {diagnoses.no_sign} chưa thấy dấu hiệu rõ
          </Text>
          {reportModelLines(report).map(line => (
            <Text key={line} style={s.reportPaperText}>
              {line}
            </Text>
          ))}
          <Text style={s.reportPaperHeading}>Dự báo và cảnh báo</Text>
          <Text style={s.reportPaperText}>{FORECAST_NOTE}</Text>
          <Text style={s.reportPaperText}>{alertSummary(report)}</Text>
          {alerts?.items.slice(0, 10).map(alert => (
            <Text key={alert.id} style={s.reportPaperText}>
              {reportTimestamp(alert.generated_at)} · {alert.title}
            </Text>
          ))}
        </>
      )}
      <Text style={s.reportPaperConclusion}>{reportConclusion(report)}</Text>
      <View style={s.reportPaperFooter}>
        <Text style={s.reportPaperSmall}>{REPORT_PROVENANCE}</Text>
        <Text style={s.reportPaperSmall}>Trang {page}/2</Text>
      </View>
    </View>
  );
}

export function ReportFullPreview({
  report,
  onClose,
}: {
  report: ReportData;
  onClose: () => void;
}) {
  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={s.reportPreviewPage}>
        <View style={s.reportPreviewHeader}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Đóng xem trước báo cáo"
            onPress={onClose}
            style={s.profileHeaderButton}
          >
            <Icon name="arrow-left" size={23} color="#4b5563" />
          </Pressable>
          <Text style={s.profileTitle}>Xem trước báo cáo</Text>
          <Text style={s.reportMuted}>2 trang</Text>
        </View>
        <ScrollView contentContainerStyle={s.reportPreviewScroll}>
          <View style={s.profileColumn}>
            <ReportPaper report={report} />
            <ReportPaper report={report} page={2} />
          </View>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}
