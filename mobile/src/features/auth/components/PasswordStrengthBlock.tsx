import { Text, View } from 'react-native';
import { Icon } from '../../../components/Design';
import { s } from '../../../styles/generated/styles';

const strengthLevels = [
  { label: 'Chưa nhập', color: '#9ca3af' },
  { label: 'Yếu', color: '#dc2626' },
  { label: 'Trung bình', color: '#d97706' },
  { label: 'Khá', color: '#0b7a54' },
  { label: 'Mạnh', color: '#0b7a54' },
];

/** Presentation-only hint; server and form validation enforce 12–128 characters. */
function passwordStrength(value: string) {
  if (!value) return 0;
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter(rule => rule.test(value)).length;
  if (value.length < 12) return 1;
  return Math.min(4, 1 + Math.ceil(kinds / 2) + (value.length >= 16 ? 1 : 0));
}

function Rule({ ok, text }: { ok: boolean; text: string }) {
  return (
    <View style={s.pwRule}>
      <Icon name={ok ? 'check-circle' : 'circle'} size={15} color={ok ? '#0b7a54' : '#9ca3af'} />
      <Text style={[s.pwRuleText, ok && s.pwRuleTextOk]}>{text}</Text>
    </View>
  );
}

export function PasswordStrengthMeter({ password }: { password: string }) {
  const level = passwordStrength(password);
  return (
    <View
      style={s.pwMeter}
      accessible
      accessibilityLabel={`Độ mạnh mật khẩu: ${strengthLevels[level].label}`}
    >
      <View style={s.pwBars}>
        {[1, 2, 3, 4].map(step => (
          <View
            key={step}
            style={[
              s.pwBar,
              step <= level && {
                backgroundColor: strengthLevels[level].color,
              },
            ]}
          />
        ))}
      </View>
      <Text style={[s.pwStrengthText, { color: strengthLevels[level].color }]}>
        {strengthLevels[level].label}
      </Text>
    </View>
  );
}

export function PasswordRulesChecklist({
  password,
  confirmPassword,
}: {
  password: string;
  confirmPassword: string;
}) {
  const lengthOk = password.length >= 12 && password.length <= 128;
  const matches = !!confirmPassword && confirmPassword === password;
  return (
    <View style={s.pwRules}>
      <Rule ok={lengthOk} text="Từ 12 đến 128 ký tự" />
      <Rule ok={matches} text="Khớp với mật khẩu xác nhận" />
    </View>
  );
}
