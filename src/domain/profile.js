import { normalizeMobile, validateMobile } from './auth.js';

export function blankProfile() {
  return {
    id: '',
    full_name: '',
    mobile_no: '',
    phone_2: '',
    join_date: '',
    dob: '',
    address: '',
    auth_photo_paths: [],
    gov_id_paths: [],
    is_active: true,
    must_change_password: true,
    role: 'employee',
  };
}

export function validateProfileInput(input) {
  const full_name = String(input.full_name || '').trim();
  if (!full_name || full_name.length > 120) {
    throw new Error('Enter a valid full name (1–120 characters).');
  }
  const mobile_no = validateMobile(input.mobile_no, 'Phone number 1 (login mobile)');
  const phone2Raw = normalizeMobile(input.phone_2);
  if (phone2Raw && !/^[0-9]{10,15}$/.test(phone2Raw)) {
    throw new Error('Enter a valid 10-digit Phone number 2, or leave it blank.');
  }
  const address = String(input.address || '').trim();
  if (address.length > 500) {
    throw new Error('Address must be 500 characters or fewer.');
  }
  return {
    full_name,
    mobile_no,
    phone_2: phone2Raw || null,
    join_date: input.join_date || null,
    dob: input.dob || null,
    address: address || null,
    is_active: input.is_active !== false,
    role: ['admin', 'manager', 'employee'].includes(input.role) ? input.role : 'employee',
  };
}
