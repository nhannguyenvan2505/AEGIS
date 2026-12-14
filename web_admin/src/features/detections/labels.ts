import { DISEASE_LABEL } from '../../shared/status/Badges';

export const CONFIRMABLE = ['rice_blast', 'brown_spot', 'sheath_blight', 'healthy', 'other'];
const OTHER: Record<string, string> = { healthy: 'Lá khỏe', other: 'Bệnh khác' };
export const confirmedName = (label: string) => DISEASE_LABEL[label] ?? OTHER[label] ?? label;
