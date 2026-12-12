// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 128;

export const PASSWORD_POLICY_DESCRIPTION =
  "Use at least 8 characters with at least one letter and one number.";

export interface PasswordValidationInput {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}

export function validatePasswordStrength(
  password: string,
): { ok: true } | { ok: false; error: string } {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return {
      ok: false,
      error: `New password must be at least ${MIN_PASSWORD_LENGTH} characters.`,
    };
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return {
      ok: false,
      error: `New password must be ${MAX_PASSWORD_LENGTH} characters or fewer.`,
    };
  }
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return {
      ok: false,
      error: "New password must include at least one letter and one number.",
    };
  }
  return { ok: true };
}

export function validateNewPassword(
  input: PasswordValidationInput,
): { ok: true } | { ok: false; error: string } {
  if (!input.currentPassword || input.currentPassword.length === 0) {
    return { ok: false, error: "Current password is required." };
  }
  const strength = validatePasswordStrength(input.newPassword);
  if (!strength.ok) {
    return strength;
  }
  if (input.newPassword === input.currentPassword) {
    return {
      ok: false,
      error: "New password must be different from your current password.",
    };
  }
  if (input.newPassword !== input.confirmPassword) {
    return {
      ok: false,
      error: "New password and confirmation do not match.",
    };
  }
  return { ok: true };
}
