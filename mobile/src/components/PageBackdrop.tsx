import { Image, View } from 'react-native';
import { s } from '../styles/generated/styles';

// Veil in the page background colour: keeps header text readable, then hides the photo's edge.
const fade =
  'linear-gradient(180deg, rgba(246,247,245,0.74) 0%, rgba(246,247,245,0.5) 45%, ' +
  'rgba(246,247,245,0.84) 76%, rgba(246,247,245,1) 100%)';

// A thinner veil so the brighter photo of the farm pages stays green.
const lushFade =
  'linear-gradient(180deg, rgba(246,247,245,0.52) 0%, rgba(246,247,245,0.12) 45%, ' +
  'rgba(246,247,245,0.48) 76%, rgba(246,247,245,1) 100%)';

/**
 * Decorative rice field photo behind the top of a page.
 * Render it as the first child of the page container so everything else draws above it.
 * `lush` swaps in the bright green photo (credit: assets/images/farm/SOURCES.md).
 */
export function PageBackdrop({ lush = false }: { lush?: boolean }) {
  return (
    <View
      style={s.pageBackdrop}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Image
        source={
          lush
            ? require('../../assets/images/farm/nen-lua-xanh.jpg')
            : require('../../assets/images/rice-field-morning.jpg')
        }
        style={s.pageBackdropImage}
        resizeMode="cover"
        accessible={false}
      />
      <View
        style={[s.pageBackdropImage, { experimental_backgroundImage: lush ? lushFade : fade }]}
      />
    </View>
  );
}
