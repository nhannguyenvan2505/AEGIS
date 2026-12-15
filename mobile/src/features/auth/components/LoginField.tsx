import { useState, type Ref } from 'react';
import { Pressable, Text, TextInput, View, type TextInputProps } from 'react-native';
import { Icon, type IconName } from '../../../components/Design';
import { VietnameseTextInput } from '../../../components/VietnameseTextInput';
import { s } from '../../../styles/generated/styles';
import { keepSize } from '../../../styles/scale';

type LoginFieldProps = Omit<TextInputProps, 'style' | 'secureTextEntry'> & {
  label: string;
  /** Trailing icon; password fields show the visibility toggle instead. */
  icon?: IconName;
  password?: boolean;
  error?: string;
  ref?: Ref<TextInput>;
};

const muted = '#4f5f57';
const danger = '#dc2626';

export function LoginField({
  label,
  icon,
  password = false,
  error,
  ref,
  ...inputProps
}: LoginFieldProps) {
  const [visible, setVisible] = useState(false);
  const [focused, setFocused] = useState(false);
  const iconColor = error ? danger : muted;

  return (
    <View style={s.loginField}>
      <Text maxFontSizeMultiplier={keepSize(1.2)} style={s.loginFieldLabel}>
        {label}
      </Text>
      <View
        style={[s.loginInputRow, focused && s.loginInputFocused, !!error && s.loginInputInvalid]}
      >
        <VietnameseTextInput
          ref={ref}
          accessibilityLabel={label}
          accessibilityHint={error}
          placeholderTextColor="#6b7a72"
          selectionColor="#0b7a54"
          underlineColorAndroid="transparent"
          maxFontSizeMultiplier={keepSize(1.2)}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete={password ? 'off' : inputProps.autoComplete}
          importantForAutofill={password ? 'no' : 'auto'}
          {...inputProps}
          style={s.loginInput}
          secureTextEntry={password && !visible}
          onFocus={event => {
            setFocused(true);
            inputProps.onFocus?.(event);
          }}
          onBlur={event => {
            setFocused(false);
            if (password) setVisible(false);
            inputProps.onBlur?.(event);
          }}
        />
        {password ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${visible ? 'Ẩn' : 'Hiển thị'} ${label.toLowerCase()}`}
            accessibilityState={{ selected: visible }}
            onPress={() => setVisible(current => !current)}
            style={s.loginInputIcon}
          >
            <Icon name={visible ? 'eye-off' : 'eye'} size={22} color={iconColor} />
          </Pressable>
        ) : (
          icon && (
            <View style={s.loginInputIcon}>
              <Icon name={icon} size={22} color={iconColor} />
            </View>
          )
        )}
      </View>
      {!!error && (
        <Text accessibilityLiveRegion="polite" style={s.loginFieldError}>
          {error}
        </Text>
      )}
    </View>
  );
}
