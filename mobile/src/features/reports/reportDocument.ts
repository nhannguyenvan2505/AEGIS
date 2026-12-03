import { strToU8, zipSync } from 'fflate';
import {
  alertStatusLabel,
  alertSummary,
  DIAGNOSIS_SCOPE_NOTE,
  FORECAST_NOTE,
  LEAF_WETNESS_NOTE,
  REPORT_PROVENANCE,
  reportConclusion,
  reportDate,
  reportHasData,
  reportMetrics,
  reportModelLines,
  reportNumber,
  reportRangeLabel,
  reportSourceLines,
  reportStats,
  reportTimestamp,
  sampleReportPoints,
  type ReportData,
  type ReportDay,
  type ReportMetric,
} from './reportModel';

// Newest alerts printed in the PDF; the summary line still counts them all.
const PDF_ALERTS = 10;

export const escapeReportText = (value: unknown) =>
  String(value ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
export const reportFileName = (report: ReportData, extension: 'pdf' | 'xlsx') =>
  `AEGIS-${report.plot.id.replace(/[^a-z0-9-]/gi, '-').slice(0, 48)}-${report.range.start}-${report.range.end}.${extension}`;

const dayCell = (day: ReportDay, key: ReportMetric['key']) =>
  `${reportNumber(day[key].average)} (${reportNumber(day[key].minimum)}–${reportNumber(day[key].maximum)})`;

export function renderReportHtml(report: ReportData) {
  if (!reportHasData(report)) throw new Error('Chưa có dữ liệu để xuất báo cáo.');
  const { environment, diagnoses, alerts } = report;
  const e = escapeReportText;
  const header = `<div class="brand">AEGIS</div><h1>BÁO CÁO THEO DÕI RUỘNG</h1><p>${e(report.plot.name)} · ${e(report.farm.name)}</p><p>${e(reportRangeLabel(report.range))}</p>`;
  const table = (headers: string[], rows: (string | number | null)[][]) =>
    `<table><thead><tr>${headers.map(value => `<th>${e(value)}</th>`).join('')}</tr></thead><tbody>${rows.map(row => `<tr>${row.map(value => `<td>${e(value ?? '—')}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  const list = (lines: string[]) => lines.map(line => `<p>${e(line)}</p>`).join('');
  const footer = (page: number) =>
    `<footer><span>${e(REPORT_PROVENANCE)} · Tổng hợp ${e(reportTimestamp(report.generated_at))}</span><span>Trang ${page}/2</span></footer>`;
  const whole = reportMetrics.map(metric => {
    const stats = reportStats(environment.days, metric.key);
    return stats
      ? `${metric.label} cả kỳ: trung bình ${reportNumber(stats.average)}, thấp nhất ${reportNumber(stats.minimum)}, cao nhất ${reportNumber(stats.maximum)} ${metric.unit}.`
      : `${metric.label}: Chưa có số đo.`;
  });
  const items = alerts?.items.slice(0, PDF_ALERTS) ?? [];
  const hidden = (alerts?.total ?? 0) - items.length;
  return `<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><title>Báo cáo AEGIS</title><style>
    @page{size:A4;margin:12mm}*{box-sizing:border-box}body{font-family:Arial,sans-serif;color:#24324c;font-size:10pt;margin:0}h1{font-size:17pt;margin:12px 0}h2{font-size:13pt;margin:18px 0 10px}p{line-height:1.5;margin:4px 0}.brand{color:#119f96;font-weight:bold;letter-spacing:3px}.page{height:270mm;position:relative;page-break-after:always;padding-bottom:18mm}.page:last-child{page-break-after:auto}.badge{background:#edf7f4;padding:10px;border-radius:8px;margin:12px 0}.stats{display:flex;gap:12px;margin:14px 0}.stat{flex:1;background:#f2f5f8;padding:12px;border-radius:8px}.stat strong{display:block;font-size:19pt;color:#169e96}table{width:100%;border-collapse:collapse;margin:10px 0;font-size:9pt}th{background:#eaf5f2;text-align:left}td,th{padding:6px;border-bottom:1px solid #dce5ed;vertical-align:top}.muted{color:#7384a0;font-size:9pt}footer{position:absolute;bottom:0;width:100%;display:flex;justify-content:space-between;color:#7c8ba4;font-size:8pt;border-top:1px solid #dce5ed;padding-top:10px}
  </style></head><body><section class="page">${header}<div class="badge">${e(REPORT_PROVENANCE)} · ${environment.latest_observed_at ? `Số đo mới nhất ${e(reportTimestamp(environment.latest_observed_at))}` : 'Chưa có số đo trong kỳ'}</div>
    <div class="stats"><div class="stat"><strong>${environment.total_readings}</strong>số đo môi trường</div><div class="stat"><strong>${alerts ? alerts.total : '—'}</strong>cảnh báo của ruộng</div><div class="stat"><strong>${diagnoses.total}</strong>ảnh chẩn đoán (cả tài khoản)</div></div>
    <h2>Quan trắc môi trường</h2>${table(
      ['Ngày', 'Số đo', 'Nhiệt độ °C: TB (thấp–cao)', 'Độ ẩm không khí %: TB (thấp–cao)'],
      environment.days.length
        ? sampleReportPoints(environment.days).map(day => [
            reportDate(day.day),
            day.readings,
            dayCell(day, 'temperature'),
            dayCell(day, 'humidity'),
          ])
        : [['—', 0, 'Chưa có số đo', 'Chưa có số đo']],
    )}
    ${list(whole)}<p class="muted">Bảng trình bày tối đa 7 ngày đại diện; số liệu cả kỳ tính trên mọi ngày có số đo. ${e(LEAF_WETNESS_NOTE)}</p>
    <h2>Nguồn dữ liệu</h2>${list(reportSourceLines(report))}${environment.devices.length ? `<p>Thiết bị: ${e(environment.devices.join(', '))}</p>` : ''}${footer(1)}</section>
    <section class="page">${header}<h2>Khám lúa bằng AI</h2><p class="muted">${e(DIAGNOSIS_SCOPE_NOTE)}</p>${table(
      ['Kết quả', 'Số ảnh'],
      [
        ['Nghi có vùng bệnh', diagnoses.suspected],
        ['Chưa đủ độ tin cậy', diagnoses.uncertain],
        ['Chưa thấy dấu hiệu rõ', diagnoses.no_sign],
      ],
    )}<h2>Phiên bản model</h2>${list(reportModelLines(report))}
    <h2>Dự báo nguy cơ</h2><p>${e(FORECAST_NOTE)}</p>
    <h2>Cảnh báo của ruộng</h2><p>${e(alertSummary(report))}</p>${
      items.length
        ? table(
            ['Thời điểm', 'Nội dung', 'Trạng thái'],
            items.map(alert => [
              reportTimestamp(alert.generated_at),
              alert.title,
              alertStatusLabel(alert.status),
            ]),
          )
        : ''
    }${hidden > 0 ? `<p class="muted">Còn ${hidden} cảnh báo cũ hơn không in trong bảng.</p>` : ''}
    <p>${e(reportConclusion(report))}</p><p class="muted">Kết quả AI hỗ trợ theo dõi, không thay thế xác minh thực tế.</p>${footer(2)}</section></body></html>`;
}

type CellValue = string | number | null;
export function buildReportWorkbook(report: ReportData): Uint8Array {
  if (!reportHasData(report)) throw new Error('Chưa có dữ liệu để xuất báo cáo.');
  const { environment, diagnoses, alerts } = report;
  const metadata: CellValue[][] = [
    ['BÁO CÁO AEGIS'],
    ['Nông trại', report.farm.name, report.farm.id],
    ['Ruộng', report.plot.name, report.plot.id],
    ['Kỳ báo cáo', report.range.start, report.range.end],
    ['Nguồn', REPORT_PROVENANCE, 'Thời gian UTC+7'],
  ];
  const sheets: { name: string; headers: string[]; rows: CellValue[][] }[] = [
    {
      name: 'Tổng hợp',
      headers: ['Chỉ tiêu', 'Giá trị'],
      rows: [
        ['Số đo môi trường', environment.total_readings],
        ['Cảnh báo', alerts ? alerts.total : 'Chưa có dữ liệu'],
        ['Chưa đọc', alerts ? alerts.unread : 'Chưa có dữ liệu'],
        ['Ảnh chẩn đoán (cả tài khoản)', diagnoses.total],
        ['Dự báo nguy cơ', FORECAST_NOTE],
        ['Độ ướt lá', LEAF_WETNESS_NOTE],
        ['Kết luận theo dõi', reportConclusion(report)],
      ],
    },
    {
      name: 'Quan trắc',
      headers: [
        'Ngày',
        'Số đo',
        ...reportMetrics.flatMap(metric =>
          ['trung bình', 'thấp nhất', 'cao nhất'].map(
            kind => `${metric.label} ${kind} (${metric.unit})`,
          ),
        ),
      ],
      rows: environment.days.map(day => [
        reportDate(day.day),
        day.readings,
        ...reportMetrics.flatMap(metric => [
          day[metric.key].average,
          day[metric.key].minimum,
          day[metric.key].maximum,
        ]),
      ]),
    },
    {
      name: 'Khám lúa AI',
      headers: ['Kết quả', 'Số ảnh'],
      rows: [
        ['Nghi có vùng bệnh', diagnoses.suspected],
        ['Chưa đủ độ tin cậy', diagnoses.uncertain],
        ['Chưa thấy dấu hiệu rõ', diagnoses.no_sign],
        ['Phạm vi', DIAGNOSIS_SCOPE_NOTE],
        ...reportModelLines(report).map(line => ['Phiên bản model', line]),
      ],
    },
    {
      name: 'Nguồn dữ liệu',
      headers: ['Mục', 'Nội dung'],
      rows: [
        ...reportSourceLines(report).map(line => ['Số đo', line]),
        ...environment.devices.map(device => ['Thiết bị', device]),
      ],
    },
    {
      name: 'Cảnh báo',
      headers: ['Thời gian UTC+7', 'Nội dung', 'Trạng thái'],
      rows: (alerts?.items ?? []).map(alert => [
        reportTimestamp(alert.generated_at),
        alert.title,
        alertStatusLabel(alert.status),
      ]),
    },
  ];
  const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const files: Record<string, Uint8Array> = {};
  sheets.forEach((sheet, index) => {
    const rows = [...metadata, sheet.headers, ...sheet.rows];
    // Explicit inline strings keep user-supplied names as text, including names starting with '='.
    const data = rows
      .map(
        (row, rowIndex) =>
          `<row r="${rowIndex + 1}">${row
            .map((value, column) => {
              const reference = `${String.fromCharCode(65 + column)}${rowIndex + 1}`;
              const style = rowIndex === 0 || rowIndex === 5 ? ' s="1"' : '';
              if (value === null || value === undefined) return `<c r="${reference}"/>`;
              return typeof value === 'number' && Number.isFinite(value)
                ? `<c r="${reference}"${style}><v>${value}</v></c>`
                : `<c r="${reference}" t="inlineStr"${style}><is><t xml:space="preserve">${escapeReportText(value)}</t></is></c>`;
            })
            .join('')}</row>`,
      )
      .join('');
    files[`xl/worksheets/sheet${index + 1}.xml`] = strToU8(
      `${xml}<worksheet xmlns="${ns}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="6" topLeftCell="A7" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="1" width="26" customWidth="1"/><col min="2" max="8" width="24" customWidth="1"/></cols><sheetData>${data}</sheetData></worksheet>`,
    );
  });
  files['[Content_Types].xml'] = strToU8(
    `${xml}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`,
  );
  files['_rels/.rels'] = strToU8(
    `${xml}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  );
  files['xl/workbook.xml'] = strToU8(
    `${xml}<workbook xmlns="${ns}" xmlns:r="${rel}"><sheets>${sheets.map((sheet, index) => `<sheet name="${escapeReportText(sheet.name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join('')}</sheets></workbook>`,
  );
  files['xl/_rels/workbook.xml.rels'] = strToU8(
    `${xml}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, index) => `<Relationship Id="rId${index + 1}" Type="${rel}/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${rel}/styles" Target="styles.xml"/></Relationships>`,
  );
  files['xl/styles.xml'] = strToU8(
    `${xml}<styleSheet xmlns="${ns}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF159F96"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
  );
  return zipSync(files, { level: 6 });
}
