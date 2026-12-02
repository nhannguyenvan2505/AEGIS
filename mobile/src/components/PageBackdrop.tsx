import { Image, View } from 'react-native';
import { s } from '../styles/generated/styles';

// Veil in the page background colour: keeps header text readable, then hides the photo's edge.
const fade =
  'linear-gradient(180deg, rgba(246,247,245,0.74) 0%, rgba(246,247,245,0.5) 45%, ' +
  'rgba(246,247,245,0.84) 76%, rgba(246,247,245,1) 100%)';

/**
 * Decorative rice field photo behind the top of a page.
 * Render it as the first child of the page container so everything else draws above it.
 */
export function PageBackdrop() {
  return (
    <View
      style={s.pageBackdrop}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Image
        source={require('../../assets/images/rice-field-morning.jpg')}
        style={s.pageBackdropImage}
        resizeMode="cover"
        accessible={false}
      />
      <View style={[s.pageBackdropImage, { experimental_backgroundImage: fade }]} />
    </View>
  );
}
