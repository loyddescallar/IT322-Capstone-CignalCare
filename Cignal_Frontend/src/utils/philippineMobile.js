// FD-01: Keep request-only contact validation separate from verified recovery numbers.
// Two permitted formats: 09XXXXXXXXX or +639XXXXXXXXX.
export function normalizePhilippineMobile(value) {
  const text = String(value || '').trim().replace(/[\s()-]/g, '');
  return /^(09\d{9}|\+639\d{9})$/.test(text) ? text : null;
}

export function samePhilippineMobile(first, second) {
  const left = normalizePhilippineMobile(first);
  const right = normalizePhilippineMobile(second);
  if (!left || !right) return false;
  const local = (number) => number.startsWith('+63') ? `0${number.slice(3)}` : number;
  return local(left) === local(right);
}
