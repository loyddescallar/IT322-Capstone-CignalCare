// FD-06: Alphabetize display copies without changing saved plan data or categories.
export function sortChannelsByName(channels = []) {
  return [...channels].sort((a, b) =>
    String(a?.name ?? '').trim().localeCompare(String(b?.name ?? '').trim(), 'en', {
      sensitivity: 'base',
      numeric: true,
    })
  );
}
