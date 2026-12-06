// pH đất và lượng mưa: ESP32 chỉ đo nhiệt độ và độ ẩm, nên hai số này là SỐ MÔ PHỎNG
// (theo yêu cầu họp mentor 06/12/2026). Mỗi ruộng có một chuỗi ngẫu nhiên trôi nhẹ, trong khoảng hợp lý
// cho ruộng lúa. Không gửi lên API và không dùng làm đầu vào dự báo.
export type SimulatedSoilRain = { soilPh: number; rainfall: number };

export const SOIL_PH_RANGE = { min: 5.5, max: 7.0 } as const;
export const RAINFALL_RANGE = { min: 0, max: 15 } as const;

const round1 = (value: number) => Math.round(value * 10) / 10;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

type Entry = { tick: string; value: SimulatedSoilRain };

export function createSimulatedSensors(random: () => number = Math.random) {
  const entries = new Map<string, Entry>();
  const between = (min: number, max: number) => min + random() * (max - min);

  /** Cùng ruộng và cùng `tick` (thời điểm số đo ESP32) trả cùng giá trị; `tick` mới thì trôi nhẹ. */
  function get(plotId: string, tick: string): SimulatedSoilRain {
    const previous = entries.get(plotId);
    if (previous && previous.tick === tick) return previous.value;
    const value = previous
      ? {
          soilPh: round1(clamp(previous.value.soilPh + between(-0.15, 0.15), SOIL_PH_RANGE.min, SOIL_PH_RANGE.max)),
          rainfall: round1(clamp(previous.value.rainfall + between(-2, 2), RAINFALL_RANGE.min, RAINFALL_RANGE.max)),
        }
      : { soilPh: round1(between(5.8, 6.8)), rainfall: round1(between(0, 8)) };
    entries.set(plotId, { tick, value });
    return value;
  }

  return { get };
}

export const simulatedSensors = createSimulatedSensors();
