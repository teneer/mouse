export function useCloudHome() {
  const mode = new URLSearchParams(location.search).get('classroom');
  if (mode === '0') return false;
  return mode === '1' || location.protocol === 'https:';
}
