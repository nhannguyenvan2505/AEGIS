import { useState } from 'react';
import { PixelRatio, View } from 'react-native';
import { s } from '../../../styles/generated/styles';

const HEIGHT = 40;
const PAD = 4;
const STROKE = 2.5;
const FILL_STEP = 2;

/**
 * Line chart with a soft area underneath, oldest value first. Drawn with plain views,
 * so it needs no SVG library: rotated bars for the line, thin columns for the area.
 */
export function Sparkline({
  values,
  color,
  height = HEIGHT,
}: {
  values: number[];
  color: string;
  height?: number;
}) {
  const [width, setWidth] = useState(0);
  const min = Math.min(...values);
  const span = Math.max(...values) - min;
  const points =
    values.length < 2
      ? []
      : values.map((value, index) => ({
          x: (index / (values.length - 1)) * width,
          // An unchanged series is drawn at mid height rather than flat on the floor.
          y: span ? PAD + (1 - (value - min) / span) * (height - PAD * 2 - 6) : height / 2,
        }));
  const segments = points.slice(1).map((end, index) => ({ start: points[index], end }));
  const columns = Math.floor(width / FILL_STEP);

  return (
    <View
      style={[s.dashSpark, { height }]}
      onLayout={event => setWidth(event.nativeEvent.layout.width)}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
    >
      {!points.length && <View style={s.dashSparkEmpty} />}
      {!!points.length &&
        width > 0 &&
        Array.from({ length: columns }, (_, column) => {
          // Whole device pixels, so neighbouring columns neither overlap nor leave gaps.
          const left = PixelRatio.roundToNearestPixel((column * width) / columns);
          const right = PixelRatio.roundToNearestPixel(((column + 1) * width) / columns);
          const x = (left + right) / 2;
          const { start, end } =
            segments.find(segment => x <= segment.end.x) ?? segments[segments.length - 1];
          const ratio = (x - start.x) / (end.x - start.x || 1);
          const y = start.y + (end.y - start.y) * ratio;
          return (
            <View
              key={`fill-${column}`}
              style={[
                s.dashSparkFill,
                { left, width: right - left, top: y, backgroundColor: color },
              ]}
            />
          );
        })}
      {width > 0 &&
        segments.map(({ start, end }, index) => {
          const length = Math.hypot(end.x - start.x, end.y - start.y) + STROKE / 2;
          return (
            <View
              key={`line-${index}`}
              style={[
                s.dashSparkLine,
                {
                  width: length,
                  left: (start.x + end.x - length) / 2,
                  top: (start.y + end.y - STROKE) / 2,
                  backgroundColor: color,
                  transform: [{ rotate: `${Math.atan2(end.y - start.y, end.x - start.x)}rad` }],
                },
              ]}
            />
          );
        })}
    </View>
  );
}
