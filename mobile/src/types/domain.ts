export type Role = 'farmer' | 'admin';
export interface Session {
  access_token: string;
  expires_at?: number;
  user: { id: string; email: string; avatar_url?: string | null };
}
export interface Plot {
  id: string;
  name: string;
  area: number;
  crop: string;
  cycle: string;
}
export interface Telemetry {
  temperature: number;
  humidity: number;
  soilMoisture: number;
  ph: number;
  recordedAt: string;
  source: 'iot' | 'manual' | 'historical';
}
export interface Prediction {
  disease: string;
  probability: number;
  source: string;
}

export type Rejection = 'rejected_non_rice' | 'rejected_poor_quality' | 'rejected_uncertain_scope';
// Domain rejection (HTTP 200, not stored): analysis_id/created_at are absent and `rejected` is true.
export interface Analysis {
  analysis_id: string;
  created_at: string;
  status: string;
  model_version: string;
  rejected?: boolean;
  message?: string;
  is_rice?: boolean | null;
  diagnosis?: { status: string; message?: string };
  /** Set when an administrator has confirmed the disease in this very photo. */
  confirmed?: { label: string; confirmed_at: string };
  image?: { width: number; height: number; orientation?: string };
  detections: {
    disease: string;
    confidence: number;
    // The server decides what counts as low (FR09); the app only shows its answer.
    confidence_level?: 'low' | 'likely';
    confidence_label?: string;
    bbox: { x1: number; y1: number; x2: number; y2: number };
  }[];
}
export type HistoryFilters = {
  disease?: 'rice_blast' | 'brown_spot' | 'sheath_blight';
  result?: 'detected' | 'none';
  from?: string;
  to?: string;
};
export interface HistoryPage {
  items: { analysis_id: string; created_at: string; status: string; detection_count: number }[];
  pagination: { page: number; has_next: boolean };
}
