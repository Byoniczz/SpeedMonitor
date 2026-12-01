export function computeBufferbloatGrade(idlePingMs, downloadLatencyMs, uploadLatencyMs) {
  if (typeof idlePingMs !== 'number' || !Number.isFinite(idlePingMs)) return null;
  const loaded = [downloadLatencyMs, uploadLatencyMs].filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (loaded.length === 0) return null;

  const maxLoaded = Math.max(...loaded);
  const delta = Math.max(0, maxLoaded - idlePingMs);
  if (delta < 5) return 'A+';
  if (delta < 30) return 'A';
  if (delta < 60) return 'B';
  if (delta < 200) return 'C';
  if (delta < 400) return 'D';
  return 'F';
}
