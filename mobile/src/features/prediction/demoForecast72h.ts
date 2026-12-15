import type {
  Esp32HourlyProjection,
  Esp32InfectionHistory,
  Esp32InfectionRisk,
  Esp32ProjectedSlot,
  Esp32Reading,
} from './iotClient';

/** Match only explicit demo/mock plot names so real plots are never altered. */
export function isDemoForecastPlot(plotName: string | undefined | null): boolean {
  if (!plotName) return false;
  return /demo|mô phỏng|mo phong/i.test(plotName);
}

function addDaysIso(days: number): string {
  const dt = new Date(Date.now() + days * 86400_000 + 7 * 3600_000);
  return dt.toISOString().slice(0, 10);
}

function buildProjectedSlots(): Esp32ProjectedSlot[] {
  const base = Math.floor(Date.now() / 3600_000) * 3600_000;
  return Array.from({ length: 72 }, (_, idx) => {
    const lead = idx + 1;
    const ts = new Date(base + lead * 3600_000);
    const hour = ts.getUTCHours();
    const temp = Number((25.2 + 3.1 * Math.sin(((hour - 7) / 24) * 2 * Math.PI)).toFixed(1));
    const rh = Number((86.5 - 8.5 * Math.sin(((hour - 7) / 24) * 2 * Math.PI)).toFixed(1));
    const rain = rh >= 88 ? Number((((lead % 5) + 1) * 0.8).toFixed(1)) : 0;
    return {
      start_at: ts.toISOString(),
      lead_hours: lead,
      temperature_c: temp,
      humidity_pct: rh,
      simulated_rainfall_mm: rain,
      rainfall_simulated: true,
    };
  });
}

export function buildDemoForecastSnapshot(plotId: string): {
  reading: Esp32Reading;
  simulated: { soilPh: number; rainfall: number };
  infectionRisk: Esp32InfectionRisk;
  projection: Esp32HourlyProjection;
  history: Esp32InfectionHistory;
} {
  const baseHour = Math.floor(Date.now() / 3600_000) * 3600_000;
  const fixedIso = new Date(baseHour).toISOString();
  const blastFrom = addDaysIso(4);
  const blastTo = addDaysIso(7);
  const sheathFrom = addDaysIso(3);
  const sheathTo = addDaysIso(6);

  const reading: Esp32Reading = {
    id: 0,
    device_uid: 'DEMO-SIM-01',
    plot_id: plotId,
    temperature: 25.4,
    humidity: 91.5,
    alert: {
      level: 'high',
      disease: 'rice_blast',
      title: 'Nguy cơ đạo ôn cao',
      message: 'Nhiệt độ 25,4°C và độ ẩm 91,5% kéo dài thuận lợi cho nấm đạo ôn.',
    },
    topic: 'demo/simulated',
    source: 'demo_ui',
    observed_at: fixedIso,
    created_at: fixedIso,
  };

  const infectionRisk: Esp32InfectionRisk = {
    status: 'forecast_ready',
    message: 'Đánh giá đợt xâm nhiễm từ lịch sử nhiệt độ và độ ẩm của ruộng.',
    issued_at: new Date(baseHour).toISOString(),
    season: 'dong_xuan',
    season_label: 'Đông Xuân',
    horizon_hours: 72,
    projection_status: 'forecast_ready',
    observed_hours: 148,
    observed_hours_72h: 72,
    diseases: {
      rice_blast: {
        label: 'Đạo ôn',
        risk_level: 'high',
        score: 0.68,
        episodes: 2,
        projected_only_episodes: 1,
        symptom_window: { from: blastFrom, to: blastTo },
        reasons: [
          'Độ ẩm ≥ 90% ở 18–28 °C kéo dài 14 giờ liên tục.',
        ],
      },
      sheath_blight: {
        label: 'Khô vằn',
        risk_level: 'medium',
        score: 0.34,
        episodes: 1,
        projected_only_episodes: 0,
        symptom_window: { from: sheathFrom, to: sheathTo },
        reasons: [
          'Độ ẩm ≥ 92% ở 24–30 °C kéo dài 12 giờ.',
        ],
      },
      brown_spot: {
        label: 'Đốm nâu',
        risk_level: 'low',
        score: 0.14,
        episodes: 0,
        projected_only_episodes: 0,
        symptom_window: null,
        reasons: ['Chưa có đợt đủ ngưỡng xâm nhiễm.'],
      },
    },
  };

  const projection: Esp32HourlyProjection = {
    status: 'forecast_ready',
    observed_hours_72h: 72,
    basis: {
      history_start: new Date(baseHour - 96 * 3600_000).toISOString(),
      history_end: new Date(baseHour).toISOString(),
      history_hours: 96,
      complete_hours: 72,
      coverage_ratio: 0.96,
    },
    projected_series: buildProjectedSlots(),
    diseases: {},
  };

  const history: Esp32InfectionHistory = {
    plot_id: plotId,
    field_validated: false,
    observations: [],
    items: Array.from({ length: 12 }, (_, idx) => ({
      issued_at: new Date(baseHour - idx * 3600_000).toISOString(),
      season: 'dong_xuan',
      diseases: {
        rice_blast: {
          risk_level: idx < 4 ? 'high' : 'medium',
          score: idx < 4 ? 0.68 : 0.42,
          symptom_window: { from: blastFrom, to: blastTo },
        },
        sheath_blight: {
          risk_level: 'medium',
          score: 0.34,
          symptom_window: { from: sheathFrom, to: sheathTo },
        },
        brown_spot: {
          risk_level: 'low',
          score: 0.14,
          symptom_window: null,
        },
      },
    })),
  };

  const simulated = { soilPh: 6.1, rainfall: 4.5 };
  return { reading, simulated, infectionRisk, projection, history };
}
