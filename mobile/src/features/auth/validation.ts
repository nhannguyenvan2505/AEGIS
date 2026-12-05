export type FieldErrors<T> = Partial<Record<keyof T, string>>;

export type LoginValues = { email: string; password: string };
export type RegisterValues = LoginValues & { fullName: string; confirmPassword: string };
export type ChangePasswordValues = {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
};
export type InitialPasswordValues = {
  newPassword: string;
  confirmPassword: string;
};
export type OtpChangePasswordValues = {
  otp: string;
  newPassword: string;
  confirmPassword: string;
};
export type RegisterOtpValues = {
  otp: string;
};

function validateEmail(email: string): string | undefined {
  const value = email.trim();
  if (!value) return 'Vui lòng nhập email.';
  if (!/^[^\s@.]+(?:\.[^\s@.]+)*@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(value)) {
    return 'Email không đúng định dạng.';
  }
}

function validatePassword(
  password: string,
  label: string,
  minimumLength = false,
): string | undefined {
  if (!password.trim()) return `Vui lòng nhập ${label}.`;
  if (minimumLength && (password.length < 12 || password.length > 128))
    return 'Mật khẩu phải có từ 12 đến 128 ký tự.';
}

export function validateLogin(values: LoginValues): FieldErrors<LoginValues> {
  return {
    email: validateEmail(values.email),
    password: validatePassword(values.password, 'mật khẩu'),
  };
}

export function validateRegister(values: RegisterValues): FieldErrors<RegisterValues> {
  return {
    fullName: values.fullName.trim() ? undefined : 'Vui lòng nhập họ và tên.',
    email: validateEmail(values.email),
    password: validatePassword(values.password, 'mật khẩu', true),
    confirmPassword: !values.confirmPassword.trim()
      ? 'Vui lòng xác nhận mật khẩu.'
      : values.confirmPassword !== values.password
        ? 'Mật khẩu xác nhận không trùng khớp.'
        : undefined,
  };
}

function validateConfirmPassword(
  password: string,
  confirmPassword: string,
  label = 'mật khẩu mới',
): string | undefined {
  if (!confirmPassword.trim()) return `Vui lòng xác nhận ${label}.`;
  return confirmPassword !== password ? `Mật khẩu ${label === 'mật khẩu' ? 'xác nhận' : 'mới xác nhận'} không trùng khớp.` : undefined;
}

export function validateChangePassword(
  values: ChangePasswordValues,
): FieldErrors<ChangePasswordValues> {
  return {
    currentPassword: validatePassword(values.currentPassword, 'mật khẩu hiện tại'),
    newPassword: validatePassword(values.newPassword, 'mật khẩu mới', true),
    confirmPassword: validateConfirmPassword(values.newPassword, values.confirmPassword),
  };
}

export function validateInitialPassword(
  values: InitialPasswordValues,
): FieldErrors<InitialPasswordValues> {
  return {
    newPassword: validatePassword(values.newPassword, 'mật khẩu mới', true),
    confirmPassword: validateConfirmPassword(values.newPassword, values.confirmPassword),
  };
}

function validateOtpCode(otpValue: string): string | undefined {
  const otp = otpValue.trim();
  if (!otp) return 'Vui lòng nhập mã OTP.';
  return /^\d{6}$/.test(otp) ? undefined : 'Mã OTP phải gồm đúng 6 chữ số.';
}

export function validateRegisterOtp(values: RegisterOtpValues): FieldErrors<RegisterOtpValues> {
  return {
    otp: validateOtpCode(values.otp),
  };
}

export function validateOtpChangePassword(
  values: OtpChangePasswordValues,
): FieldErrors<OtpChangePasswordValues> {
  return {
    otp: validateOtpCode(values.otp),
    newPassword: validatePassword(values.newPassword, 'mật khẩu mới', true),
    confirmPassword: validateConfirmPassword(values.newPassword, values.confirmPassword),
  };
}
