export const COMMON_STARTER_PASSWORDS = ['vs123456', 'vse@123456', '1234567890', 'password123'];

export function normalizeMobile(value) {
  return String(value || '').replace(/\D/g, '');
}

export function validateMobile(value, label = 'Mobile number') {
  const digits = normalizeMobile(value);
  if (!/^[0-9]{10,15}$/.test(digits)) {
    throw new Error(`Enter a valid 10-digit ${label.toLowerCase()}.`);
  }
  return digits;
}

export function validateNewPassword(currentPassword, nextPassword, confirmPassword) {
  if (!nextPassword || nextPassword.length < 8) {
    throw new Error('New password must be at least 8 characters.');
  }
  if (nextPassword.length > 72) {
    throw new Error('New password must be 72 characters or fewer.');
  }
  if (COMMON_STARTER_PASSWORDS.includes(nextPassword.toLowerCase())) {
    throw new Error('Choose a personal password instead of the common starter password.');
  }
  if (currentPassword && nextPassword === currentPassword) {
    throw new Error('New password must be different from your current password.');
  }
  if (confirmPassword !== undefined && nextPassword !== confirmPassword) {
    throw new Error('The new passwords do not match.');
  }
  return nextPassword;
}
