import type { IstClockStatus, MessRulesConfig } from '../../shared/types.ts';
import { getApiBaseUrl } from './nativeBridge.ts';

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_UPPER = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

export const DEFAULT_RULES: MessRulesConfig = {
  lunchCutoffHour: 22,
  lunchCutoffMinute: 30,
  dinnerCutoffHour: 16,
  dinnerCutoffMinute: 0,
  wastageFineDefault: 150,
  monthlyMessBaseFee: 2100,
  perMealRate: 62,
};

export function format12Hour(hours24: number, minutes: number, seconds?: number): string {
  const period = hours24 >= 12 ? 'PM' : 'AM';
  const h12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  const hh = String(h12).padStart(2, '0');
  const mm = String(minutes).padStart(2, '0');
  if (typeof seconds === 'number') {
    const ss = String(seconds).padStart(2, '0');
    return `${hh}:${mm}:${ss} ${period}`;
  }
  return `${hh}:${mm} ${period}`;
}

export function formatBadgeDate(dateStr: string): string {
  const [, mStr, dStr] = dateStr.split('-');
  const mIdx = Math.max(0, Number(mStr) - 1);
  return `${dStr} ${MONTHS_UPPER[mIdx] || 'DEC'}`;
}

export function formatDisplayDate(dateStr: string): string {
  const [yStr, mStr, dStr] = dateStr.split('-');
  const mIdx = Math.max(0, Number(mStr) - 1);
  return `${dStr} ${MONTHS_SHORT[mIdx] || 'Dec'} ${yStr}`;
}

export function dateStrToInt(dateStr: string): number {
  return Number(dateStr.replace(/-/g, ''));
}

export function addDaysIst(dateStr: string, delta: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const utc = Date.UTC(y, m - 1, d + delta);
  const dt = new Date(utc);
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

export function computeClientIstStatus(
  rules: MessRulesConfig = DEFAULT_RULES,
  serverOffsetMs = 0,
): IstClockStatus {
  const nowMs = Date.now() + serverOffsetMs;
  const istMs = nowMs + 330 * 60 * 1000;
  const d = new Date(istMs);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth();
  const day = d.getUTCDate();
  const hours24 = d.getUTCHours();
  const minutes = d.getUTCMinutes();
  const seconds = d.getUTCSeconds();

  const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const tomorrow = new Date(istMs + 24 * 60 * 60 * 1000);
  const tomorrowStr = `${tomorrow.getUTCFullYear()}-${String(tomorrow.getUTCMonth() + 1).padStart(2, '0')}-${String(tomorrow.getUTCDate()).padStart(2, '0')}`;

  const secOfDay = hours24 * 3600 + minutes * 60 + seconds;
  const lunchCutoffSec = rules.lunchCutoffHour * 3600 + rules.lunchCutoffMinute * 60;
  const dinnerCutoffSec = rules.dinnerCutoffHour * 3600 + rules.dinnerCutoffMinute * 60;

  const dinnerLocked = secOfDay >= dinnerCutoffSec;
  const lunchLocked = secOfDay >= lunchCutoffSec;

  let nextCutoffTitle = 'NEXT CUTOFF • TODAY DINNER';
  let nextCutoffSubtitle = `Locks today at ${format12Hour(rules.dinnerCutoffHour, rules.dinnerCutoffMinute)} IST`;
  let countdownSeconds = dinnerCutoffSec - secOfDay;

  if (dinnerLocked && !lunchLocked) {
    nextCutoffTitle = 'NEXT CUTOFF • TOMORROW LUNCH';
    nextCutoffSubtitle = `Locks tonight at ${format12Hour(rules.lunchCutoffHour, rules.lunchCutoffMinute)} IST`;
    countdownSeconds = lunchCutoffSec - secOfDay;
  } else if (lunchLocked) {
    nextCutoffTitle = 'NEXT CUTOFF • TOMORROW DINNER';
    nextCutoffSubtitle = `Locks tomorrow at ${format12Hour(rules.dinnerCutoffHour, rules.dinnerCutoffMinute)} IST`;
    countdownSeconds = 24 * 3600 - secOfDay + dinnerCutoffSec;
  }

  return {
    isoUtc: new Date(nowMs).toISOString(),
    istDateStr: dateStr,
    tomorrowDateStr: tomorrowStr,
    formattedFull: `${String(day).padStart(2, '0')} ${MONTHS_SHORT[month]} ${year} • ${format12Hour(hours24, minutes, seconds)} IST`,
    formattedTimeShort: `${format12Hour(hours24, minutes)} IST`,
    lunchCardDateStr: tomorrowStr,
    lunchCardDateBadge: formatBadgeDate(tomorrowStr),
    lunchLocked,
    lunchCutoffLabel: `${lunchLocked ? 'Closed' : 'Cutoff'}: ${format12Hour(rules.lunchCutoffHour, rules.lunchCutoffMinute)} IST`,
    dinnerCardDateStr: dateStr,
    dinnerCardDateBadge: formatBadgeDate(dateStr),
    dinnerLocked,
    dinnerCutoffLabel: `${dinnerLocked ? 'Closed' : 'Cutoff'}: ${format12Hour(rules.dinnerCutoffHour, rules.dinnerCutoffMinute)} IST`,
    nextCutoffTitle,
    nextCutoffSubtitle,
    countdownSeconds: Math.max(0, countdownSeconds),
  };
}

export function formatCountdown(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = String(Math.floor(s / 3600)).padStart(2, '0');
  const m = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const sec = String(s % 60).padStart(2, '0');
  return `${h}:${m}:${sec}`;
}

export async function fetchServerTimeOffset(): Promise<number> {
  try {
    const t0 = Date.now();
    const apiBase = getApiBaseUrl();
    const res = await fetch(`${apiBase}/api/ist-status`);
    if (!res.ok) return 0;
    const data = (await res.json()) as IstClockStatus;
    const t1 = Date.now();
    const rttHalf = (t1 - t0) / 2;
    const serverMs = new Date(data.isoUtc).getTime();
    return serverMs + rttHalf - t1;
  } catch (err) {
    console.warn('IST server clock sync failed, using local offset 0:', err instanceof Error ? err.message : String(err));
    return 0;
  }
}
