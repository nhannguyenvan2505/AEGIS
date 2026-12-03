export interface Overview {
  users: { total: number; active_7d: number };
  farms: number;
  plots: number;
  devices: { online: number; offline: number; unassigned: number; total: number; online_threshold_minutes: number };
  detections_today: number;
  alerts_open: number;
}

export interface RiskItem { risk_level: string; label: string; count: number }
export interface RiskDistribution { items: RiskItem[]; simulated: boolean; real_total: number }
