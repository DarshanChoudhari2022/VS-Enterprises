export function managerEmail(username) {
  return username.trim().toLowerCase() + '@managers.vsenterprises.invalid';
}

export function employeeEmail(username) {
  return username.trim().toLowerCase() + '@employees.vsenterprises.invalid';
}
