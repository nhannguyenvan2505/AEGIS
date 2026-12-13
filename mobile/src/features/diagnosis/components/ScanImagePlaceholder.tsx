import { Image, Text, View } from 'react-native';
import { s } from '../../../styles/generated/styles';
import { keepSize } from '../../../styles/scale';

const sprout = require('../../../../assets/icons/navigation/sprout.png');

/** Stands where a scanned photo cannot be shown, so it never reads as a blank or broken box. */
export function ScanImagePlaceholder({ small = false }: { small?: boolean }) {
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel="Ảnh không hiển thị được"
      style={s.scanNoImage}
    >
      <View style={small ? s.scanNoImageBadgeSmall : s.scanNoImageBadge}>
        <Image
          source={sprout}
          resizeMode="contain"
          style={[small ? s.scanNoImageIconSmall : s.scanNoImageIcon, { tintColor: '#0a7544' }]}
        />
      </View>
      <Text
        maxFontSizeMultiplier={keepSize(small ? 1 : 1.3)}
        style={small ? s.scanNoImageCaption : s.scanNoImageTitle}
      >
        {small ? 'Không có ảnh' : 'Ảnh không hiển thị được'}
      </Text>
      {!small && <Text style={s.scanNoImageNote}>Kết quả phân tích của lần quét vẫn được lưu.</Text>}
    </View>
  );
}
