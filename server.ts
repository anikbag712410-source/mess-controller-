import path from 'node:path';
import express from 'express';
import type { Request, Response } from 'express';
import { createServer as createViteServer } from 'vite';
import type { IstClockStatus, MessRulesConfig } from './shared/types.ts';

const PORT = Number(process.env.PORT || 3000);
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_UPPER = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

const DEFAULT_RULES: MessRulesConfig = {
  lunchCutoffHour: 22,
  lunchCutoffMinute: 30,
  dinnerCutoffHour: 16,
  dinnerCutoffMinute: 0,
  wastageFineDefault: 150,
  monthlyMessBaseFee: 2100,
  perMealRate: 62,
};

function getIstParts(nowMs = Date.now()) {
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

  return {
    year,
    month,
    day,
    hours24,
    minutes,
    seconds,
    dateStr,
    tomorrowStr,
  };
}

function format12Hour(hours24: number, minutes: number, seconds?: number): string {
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

function formatBadgeDate(dateStr: string): string {
  const [, mStr, dStr] = dateStr.split('-');
  const mIdx = Math.max(0, Number(mStr) - 1);
  return `${dStr} ${MONTHS_UPPER[mIdx] || 'DEC'}`;
}

function computeIstStatus(rules: MessRulesConfig): IstClockStatus {
  const p = getIstParts();
  const secOfDay = p.hours24 * 3600 + p.minutes * 60 + p.seconds;
  const lunchCutoffSec = rules.lunchCutoffHour * 3600 + rules.lunchCutoffMinute * 60;
  const dinnerCutoffSec = rules.dinnerCutoffHour * 3600 + rules.dinnerCutoffMinute * 60;

  const dinnerLocked = secOfDay >= dinnerCutoffSec;
  const lunchLocked = secOfDay >= lunchCutoffSec;

  const lunchDateStr = p.tomorrowStr;
  const dinnerDateStr = p.dateStr;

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
    isoUtc: new Date().toISOString(),
    istDateStr: p.dateStr,
    tomorrowDateStr: p.tomorrowStr,
    formattedFull: `${String(p.day).padStart(2, '0')} ${MONTHS_SHORT[p.month]} ${p.year} • ${format12Hour(p.hours24, p.minutes, p.seconds)} IST`,
    formattedTimeShort: `${format12Hour(p.hours24, p.minutes)} IST`,
    lunchCardDateStr: lunchDateStr,
    lunchCardDateBadge: formatBadgeDate(lunchDateStr),
    lunchLocked,
    lunchCutoffLabel: `${lunchLocked ? 'Closed' : 'Cutoff'}: ${format12Hour(rules.lunchCutoffHour, rules.lunchCutoffMinute)} IST`,
    dinnerCardDateStr: dinnerDateStr,
    dinnerCardDateBadge: formatBadgeDate(dinnerDateStr),
    dinnerLocked,
    dinnerCutoffLabel: `${dinnerLocked ? 'Closed' : 'Cutoff'}: ${format12Hour(rules.dinnerCutoffHour, rules.dinnerCutoffMinute)} IST`,
    nextCutoffTitle,
    nextCutoffSubtitle,
    countdownSeconds: Math.max(0, countdownSeconds),
  };
}

async function startServer() {
  const app = express();
  app.use(express.json());

  // Allow Capacitor Android/iOS WebView origins to fetch authoritative IST clock & health status
  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (
      origin === 'https://localhost' ||
      origin === 'http://localhost' ||
      origin === 'capacitor://localhost' ||
      origin === 'ionic://localhost'
    ) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    }
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'bckv-smart-mess-controller' });
  });

  // Authoritative server UTC -> IST synchronization endpoint (prevents client clock tampering)
  app.get('/api/ist-status', (_req: Request, res: Response) => {
    res.json(computeIstStatus(DEFAULT_RULES));
  });

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Smart Mess Controller server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
