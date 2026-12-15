import { useState, type Ref } from 'react';
import { Pressable, Text, TextInput, View, type TextInputProps } from 'react-native';
import { Icon, type IconName } from '../../../components/Design';
import { VietnameseTextInput } from '../../../components/VietnameseTextInput';
import { s } from '../../../styles/generated/styles';
import { keepSize } from '../../../styles/scale';
import { authThemes, type AuthVariant } from '../authTheme';

type AuthFieldProps = Omit<TextInputProps, 'style' | 'secureTextEntry'> & {
  label: string;
  icon: IconName;
  password?: boolean;
  error?: string;
  hint?: string;
  variant?: AuthVariant;
  ref?: Ref<TextInput>;
};

export function AuthField({
  label,
  icon,
  password = false,
  error,
  hint,
  variant,
  ref,
  ...inputProps
}: AuthFieldProps) {
  const [visible, setVisible] = useState(false);
  const [focused, setFocused] = useState(false);
  const theme = variant ? authThemes[variant] : undefined;
  const iconColor = error ? '#dc2626' : (theme?.placeholder ?? '#4b5563');

  return (
    <View style={[s.authField, theme && s.authPageField]}>
      <Text
        style={[s.authFieldLabel, theme && s.authPageFieldLabel, theme && { color: theme.text }]}
      >
        {label}
      </Text>
      <View
        style={[
          s.authInputRow,
          theme && s.authPageInputRow,
          theme && { borderColor: theme.border },
          focused && { borderColor: theme?.primary ?? '#0b7a54' },
          !!error && s.authInputInvalid,
        ]}
      >
        <Icon name={icon} size={19} color={iconColor} />
        <VietnameseTextInput
          ref={ref}
          accessibilityLabel={label}
          accessibilityHint={error || hint}
          placeholderTextColor={theme?.placeholder ?? '#9ca3af'}
          selectionColor={theme?.primary ?? '#0b7a54'}
          underlineColorAndroid="transparent"
          maxFontSizeMultiplier={keepSize(1.05)}
          autoCapitalize={inputProps.autoCapitalize ?? 'none'}
          autoCorrect={inputProps.autoCorrect ?? false}
          autoComplete={password ? 'off' : undefined}
          importantForAutofill={password ? 'no' : 'auto'}
          {...inputProps}
          style={[s.authInput, theme && s.authPageInput, theme && { color: theme.text }]}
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
        {password && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${visible ? 'Ẩn' : 'Hiển thị'} ${label.toLowerCase()}`}
            accessibilityState={{ selected: visible }}
            style={s.authVisibility}
            onPress={() => setVisible(current => !current)}
          >
            <Icon
              name={theme ? (visible ? 'eye' : 'eye-off') : visible ? 'eye-off' : 'eye'}
              size={20}
              color={iconColor}
            />
          </Pressable>
        )}
      </View>
      {!!error && (
        <Text accessibilityLiveRegion="polite" style={s.authFieldError}>
          {error}
        </Text>
      )}
      {!error && !!hint && (
        <Text style={[s.authHint, theme && s.authPageHint, theme && { color: theme.placeholder }]}>
          {hint}
        </Text>
      )}
    </View>
  );
}
