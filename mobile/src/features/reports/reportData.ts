import { request } from '../../services/api';
import { toReportData, type ReportData, type ReportInput, type ServerReport } from './reportModel';

export type ReportDataSource = {
  load: (input: ReportInput, token?: string) => Promise<ReportData>;
};

export const reportDataSource: ReportDataSource = {
  async load(input, token) {
    if (!token) throw new Error('Đăng nhập để xem báo cáo.');
    const { report } = await request<{ report: ServerReport }>(
      `/farm/plots/${encodeURIComponent(input.plot.id)}/report?from=${input.range.start}&to=${input.range.end}`,
      {},
      token,
      20000,
      'Chưa tải được báo cáo. Hãy thử lại.',
    );
    return toReportData(report, input);
  },
};
