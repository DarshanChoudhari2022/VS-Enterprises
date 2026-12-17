const timeZone = 'Asia/Kolkata';
const day = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
const date = new Intl.DateTimeFormat('en-IN', { timeZone, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const when = new Intl.DateTimeFormat('en-IN', { timeZone, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });

export const dayKey = (value = new Date()) => day.format(new Date(value));
export const displayDate = (value = new Date()) => date.format(new Date(value));
export const displayTime = (value) => when.format(new Date(value)) + ' IST';
export const money = (paise) => currency.format(paise / 100);
export const splitNames = (value) => value.split(/[,\n]/).map((name) => name.trim()).filter(Boolean);
export const blankSite = () => ({ workers: '', lineman: '', site: '', work: '', description: '' });

export function workPayload(sites) {
  return {
    sites: sites.map((entry, index) => {
      const { workers, lineman, site, work, description } = Object.fromEntries(
        Object.entries(entry).map(([key, value]) => [key, value.trim()]),
      );
      const names = splitNames(workers);
      if (!index || Object.values(entry).some((value) => value.trim())) {
        if (!names.length || !lineman || !site || !work) {
          throw new Error('Fill employee names, lineman, site and work for site ' + (index + 1) + ', or remove the extra site.');
        }
        return { workers: names, lineman, site, work, ...(description ? { description } : {}) };
      }
      return null;
    }).filter(Boolean),
  };
}

export function advancePayload(worker, amount, notes) {
  const value = amount.trim();
  if (!worker.trim()) throw new Error('Enter an employee name.');
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(value)) throw new Error('Enter a valid rupee amount with up to two decimals.');
  const [rupees, fraction = ''] = value.split('.');
  const amountPaise = Number(rupees) * 100 + Number(fraction.padEnd(2, '0'));
  if (!amountPaise) throw new Error('Enter an amount greater than zero.');
  return { worker: worker.trim(), amountPaise, notes: notes.trim() };
}
