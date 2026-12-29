import type { Kind } from './fields';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const iso = (y: number, m: number, d: number) => {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null;
};

export function parseMoney(s: string): number | null {
  const m = s.replace(/,/g, '').match(/(-?\d+(?:\.\d+)?)(?: ?(k|mm|m|million|thousand|bn|billion)\b)?/i);
  if (!m) return null;
  const unit = (m[2] ?? '').toLowerCase();
  const by = unit.startsWith('b') ? 1e9 : unit === 'k' || unit === 'thousand' ? 1e3 : unit ? 1e6 : 1;
  return Math.round(Number(m[1]) * by);
}

/** How finely an amount was written. "$18.4m" could be up to $50,000 either way, while "$18,400,000" is exact. */
export function moneyStep(s: string): number {
  const m = s.replace(/,/g, '').match(/\d+(?:\.(\d+))? ?(k|mm|m|million|thousand|bn|billion)\b/i);
  if (!m) return 1;
  const u = m[2].toLowerCase();
  return (u.startsWith('b') ? 1e9 : u === 'k' || u === 'thousand' ? 1e3 : 1e6) / 10 ** (m[1]?.length ?? 0);
}

export function parseDate(s: string): string | null {
  let m = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = s.match(/(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/); // US order
  if (m) return iso(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[1], +m[2]);
  m = s.match(/([A-Za-z]{3,9})\.? (\d{1,2})(?:st|nd|rd|th)?,? (\d{4})/);
  if (m) { const i = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()); if (i >= 0) return iso(+m[3], i + 1, +m[2]); }
  m = s.match(/(\d{1,2}) ([A-Za-z]{3,9}) (\d{4})/);
  if (m) { const i = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()); if (i >= 0) return iso(+m[3], i + 1, +m[1]); }
  m = s.match(/\b([A-Za-z]{3,9})\.? (\d{4})\b/); // month only, kept as YYYY-MM
  if (m) { const i = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()); if (i >= 0) return `${m[2]}-${String(i + 1).padStart(2, '0')}`; }
  return null;
}

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** A comparable form of a value, or null when it is not a value of that kind. */
export function normalize(kind: Kind, value: string): string | null {
  const v = value.trim();
  if (!v || /^(n\/?a|tbd|tba|unknown|not (stated|provided|known)|pending|-+|\?+)$/i.test(v)) return null;
  switch (kind) {
    case 'money': { const n = parseMoney(v); return n === null ? null : String(n); }
    case 'year': { const m = v.match(/\b(1[6-9]\d\d|20\d\d)\b/); return m ? m[1] : null; }
    case 'date': return parseDate(v);
    case 'count': {
      if (/^(none|nil|zero|no claims?)$/i.test(v)) return '0';
      const words = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
      const w = words.indexOf(plain(v).split(' ')[0]);
      if (w >= 0) return String(w);
      const m = v.replace(/,/g, '').match(/\d+/); return m ? String(+m[0]) : null;
    }
    case 'yesno': {
      const p = plain(v);
      if (/^(n|no|none|unsprinklered|not sprinklered|0 ?%?)\b/.test(p)) return 'no';
      if (/partial/.test(p)) return 'partial';
      if (/^(y|yes|full|fully|sprinklered|100)\b/.test(p)) return 'yes';
      return null;
    }
    case 'name': return plain(v).replace(/\b(incorporated|inc|llc|ltd|co|corp|corporation|company|the)\b/g, '').replace(/ +/g, ' ').trim() || null;
    default: return plain(v) || null;
  }
}

export const usd = (n: number) => '$' + Math.round(n).toLocaleString('en-US');
export const usdShort = (n: number) => (n >= 1e6 ? `$${+(n / 1e6).toFixed(1)}m` : n >= 1e3 ? `$${Math.round(n / 1e3)}k` : `$${n}`);
export const longDate = (d: string) => d.length === 7
  ? new Date(d + '-01T00:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', year: 'numeric', month: 'long' })
  : new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' });

/** How a value is shown once it is settled. */
export function display(kind: Kind, value: string): string {
  const n = normalize(kind, value);
  if (n === null) return value;
  if (kind === 'money') return usd(+n);
  if (kind === 'date') return longDate(n);
  if (kind === 'yesno') return { yes: 'Yes', no: 'No', partial: 'Partly' }[n] ?? value;
  if (kind === 'count') return (+n).toLocaleString('en-US');
  if (kind === 'year') return n;
  return value.trim();
}
