import { Image, View } from 'react-native';
import { s } from '../styles/generated/styles';

// A dark tint keeps the white header readable over the bright sky; the lower part fades into
// the page colour so the text below stays on a light background.
const fade = (page: string) =>
  'linear-gradient(180deg, rgba(4,24,16,0.55) 0%, rgba(4,24,16,0.32) 50%, ' +
  `rgba(${page},0.75) 76%, rgba(${page},1) 90%)`;

/**
 * Decorative sunrise rice field behind the header of an inner page.
 * Render it as the first child of the page container so everything else draws above it.
 * `dim` matches the muted page colour; pair it with `s.pageDim`.
 */
export function PageBackdrop({ dim = false }: { dim?: boolean }) {
  const page = dim ? '217,227,219' : '246,247,245';
  return (
    <View
      style={s.pageBackdrop}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Image
        source={require('../../assets/images/anhBGsang.png')}
        style={s.pageBackdropImage}
        resizeMode="cover"
        accessible={false}
      />
      <View style={[s.pageBackdropImage, { experimental_backgroundImage: fade(page) }]} />
    </View>
  );
}
