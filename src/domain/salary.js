export function calculateMonthlySalary({
  dailySummaries = [],
  advancesPaise = 0,
  monthlySalaryPaise = 0,
  otHourlyPaise = 0,
  workingDaysInMonth = 26,
}) {
  let fullDays = 0;
  let halfDays = 0;
  let otMinutes = 0;

  for (const day of dailySummaries) {
    if (!day) continue;
    if (day.halfDay) halfDays += 1;
    else fullDays += 1;
    otMinutes += Number(day.otMinutes || 0);
  }

  const payableDays = fullDays + halfDays * 0.5;
  const dailyRatePaise = workingDaysInMonth > 0 ? monthlySalaryPaise / workingDaysInMonth : 0;
  const baseEarnedPaise = Math.round(payableDays * dailyRatePaise);
  const otHours = Number((otMinutes / 60).toFixed(2));
  const otEarnedPaise = Math.round(otHours * otHourlyPaise);
  const grossPaise = baseEarnedPaise + otEarnedPaise;
  const netPayablePaise = grossPaise - advancesPaise;

  return {
    fullDays,
    halfDays,
    payableDays,
    otHours,
    baseEarnedPaise,
    otEarnedPaise,
    advancesPaise,
    grossPaise,
    netPayablePaise,
  };
}
