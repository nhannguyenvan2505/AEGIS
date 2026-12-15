import { forwardRef, useCallback, useEffect, useRef, useState, type Ref } from 'react';
import { TextInput, type TextInputProps } from 'react-native';
import {
  isNumericMaskInput,
  normalizeVietnameseText,
  shouldSyncExternalValue,
} from './vietnameseInputModel';

export type VietnameseTextInputProps = TextInputProps & {
  /** Force controlled mode for inputs that synchronously rewrite characters on each keystroke. */
  controlled?: boolean;
};

function assignRef<T>(target: Ref<T> | undefined, instance: T | null) {
  if (!target) return;
  if (typeof target === 'function') target(instance);
  else (target as { current: T | null }).current = instance;
}

/**
 * TextInput optimized for Vietnamese IME (UniKey/EVKey over LDPlayer bridge, Gboard, Laban Key).
 *
 * On Android/Fabric, passing a controlled `value` prop causes `useTextInputStateSynchronization`
 * to dispatch `setTextAndSelection` back to native after async JS renders, racing with rapid
 * Telex/VNI backspace+Unicode bursts on LDPlayer and dropping or duplicating diacritics.
 * Keeping the native EditText buffer uncontrolled (`defaultValue`) during typing avoids native
 * buffer clobbering while still emitting normalized NFC strings via `onChangeText`.
 */
export const VietnameseTextInput = forwardRef<TextInput, VietnameseTextInputProps>(
  function VietnameseTextInput(
    {
      value,
      defaultValue,
      onChangeText,
      onFocus,
      onBlur,
      controlled,
      keyboardType,
      autoCorrect,
      spellCheck,
      autoCapitalize,
      disableFullscreenUI,
      underlineColorAndroid,
      ...rest
    },
    forwardedRef,
  ) {
    const useControlled = isNumericMaskInput(keyboardType, controlled);
    const initial = normalizeVietnameseText(value ?? defaultValue ?? '');
    const innerRef = useRef<TextInput | null>(null);
    const focusedRef = useRef(false);
    const lastRawRef = useRef(initial);
    const lastNormalizedRef = useRef(initial);
    const [seed, setSeed] = useState(() => ({ key: 0, text: initial }));

    const setRefs = useCallback(
      (instance: TextInput | null) => {
        innerRef.current = instance;
        assignRef(forwardedRef, instance);
      },
      [forwardedRef],
    );

    useEffect(() => {
      if (useControlled) return;
      if (!shouldSyncExternalValue(value, lastRawRef.current, lastNormalizedRef.current)) {
        return;
      }
      const next = normalizeVietnameseText(value);
      lastRawRef.current = next;
      lastNormalizedRef.current = next;
      if (next === '' && innerRef.current) {
        innerRef.current.clear();
        setSeed(current => (current.text === '' ? current : { key: current.key, text: '' }));
        return;
      }
      setSeed(current => ({ key: current.key + 1, text: next }));
    }, [useControlled, value]);

    const handleChangeText = useCallback(
      (rawText: string) => {
        lastRawRef.current = rawText;
        const normalized = useControlled ? rawText : normalizeVietnameseText(rawText);
        lastNormalizedRef.current = normalized;
        onChangeText?.(normalized);
      },
      [onChangeText, useControlled],
    );

    return (
      <TextInput
        {...rest}
        key={useControlled ? undefined : seed.key}
        ref={setRefs}
        keyboardType={keyboardType}
        value={useControlled ? value : undefined}
        defaultValue={useControlled ? defaultValue : seed.text}
        onChangeText={onChangeText ? handleChangeText : undefined}
        onFocus={event => {
          focusedRef.current = true;
          onFocus?.(event);
        }}
        onBlur={event => {
          focusedRef.current = false;
          onBlur?.(event);
        }}
        autoCorrect={autoCorrect ?? false}
        spellCheck={spellCheck ?? false}
        autoCapitalize={autoCapitalize ?? 'none'}
        disableFullscreenUI={disableFullscreenUI ?? true}
        underlineColorAndroid={underlineColorAndroid ?? 'transparent'}
      />
    );
  },
);
