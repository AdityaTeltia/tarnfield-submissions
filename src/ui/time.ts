const TZ = 'America/New_York';
export const when = (d: Date | string) => new Date(d).toLocaleString('en-US', { timeZone: TZ, month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' ET';
export function ago(d: Date | string, now = Date.now()) {
  const m = Math.max(0, Math.round((now - new Date(d).getTime()) / 60000));
  if (m < 1) return 'moments';
  if (m < 60) return `${m} min`;
  const h = Math.round(m / 60);
  return h < 36 ? `${h} hour${h === 1 ? '' : 's'}` : `${Math.round(h / 24)} days`;
}
