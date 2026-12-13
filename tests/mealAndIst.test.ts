import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  addDaysIst,
  computeClientIstStatus,
  dateStrToInt,
  DEFAULT_RULES,
  formatCountdown,
} from '../src/lib/istClock.ts';
import { validateMealToggleWindow } from '../src/lib/messValidation.ts';

function setUtcForIst(istIsoWithoutOffset: string) {
  // Parse an IST wall time (e.g. "2026-12-13T15:59:00") -> subtract 5h30m to set real UTC instant
  const asUtc = Date.parse(`${istIsoWithoutOffset}Z`);
  const realUtcMs = asUtc - 330 * 60 * 1000;
  vi.useFakeTimers();
  vi.setSystemTime(new Date(realUtcMs));
}

describe('IST Meal Deadlines, Cutoff Locking & Clock-Tampering Resilience', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('computes accurate IST dates, countdown, and helper utilities', () => {
    setUtcForIst('2026-12-13T10:00:00');
    const ist = computeClientIstStatus(DEFAULT_RULES, 0);
    expect(ist.istDateStr).toBe('2026-12-13');
    expect(ist.tomorrowDateStr).toBe('2026-12-14');
    expect(ist.dinnerLocked).toBe(false);
    expect(ist.lunchLocked).toBe(false);
    expect(ist.countdownSeconds).toBe(6 * 3600);
    expect(formatCountdown(ist.countdownSeconds)).toBe('06:00:00');
    expect(addDaysIst('2026-12-31', 1)).toBe('2027-01-01');
    expect(dateStrToInt('2026-12-13')).toBe(20261213);
  });

  it('allows Dinner toggle before 4:00 PM IST and locks automatically at 4:00:00 PM IST', () => {
    setUtcForIst('2026-12-13T15:59:59');
    const beforeCutoff = validateMealToggleWindow({
      dateStr: '2026-12-13',
      mealType: 'dinner',
      nextValue: false,
      currentValue: true,
    });
    expect(beforeCutoff).toEqual({ allowed: true });

    setUtcForIst('2026-12-13T16:00:00');
    const atCutoff = validateMealToggleWindow({
      dateStr: '2026-12-13',
      mealType: 'dinner',
      nextValue: false,
      currentValue: true,
    });
    expect(atCutoff.allowed).toBe(false);
    expect(atCutoff.error).toContain('LOCKED');
  });

  it('allows tomorrow Lunch toggle before 10:30 PM IST and locks automatically at 10:30:00 PM IST', () => {
    setUtcForIst('2026-12-13T22:29:59');
    const beforeLunchCutoff = validateMealToggleWindow({
      dateStr: '2026-12-14',
      mealType: 'lunch',
      nextValue: false,
      currentValue: true,
    });
    expect(beforeLunchCutoff).toEqual({ allowed: true });

    setUtcForIst('2026-12-13T22:30:00');
    const atLunchCutoff = validateMealToggleWindow({
      dateStr: '2026-12-14',
      mealType: 'lunch',
      nextValue: false,
      currentValue: true,
    });
    expect(atLunchCutoff.allowed).toBe(false);
    expect(atLunchCutoff.error).toContain('LOCKED');

    // Same-day lunch is always locked once past previous day 10:30 PM
    setUtcForIst('2026-12-13T08:00:00');
    const sameDayLunch = validateMealToggleWindow({
      dateStr: '2026-12-13',
      mealType: 'lunch',
      nextValue: false,
      currentValue: true,
    });
    expect(sameDayLunch.allowed).toBe(false);
  });

  it('blocks client device-clock tampering using authoritative serverOffsetMs', () => {
    // Device clock lies that it is 10:00 AM IST, but server offset pushes authoritative IST +7 hours to 5:00 PM IST
    setUtcForIst('2026-12-13T10:00:00');
    const tamperedOffsetMs = 7 * 3600 * 1000;
    const res = validateMealToggleWindow({
      dateStr: '2026-12-13',
      mealType: 'dinner',
      nextValue: false,
      currentValue: true,
      serverOffsetMs: tamperedOffsetMs,
    });
    expect(res.allowed).toBe(false);
    expect(res.error).toContain('LOCKED');
  });

  it('rejects duplicate identical meal submissions and malformed dates', () => {
    setUtcForIst('2026-12-13T11:00:00');
    const dup = validateMealToggleWindow({
      dateStr: '2026-12-13',
      mealType: 'dinner',
      nextValue: true,
      currentValue: true,
    });
    expect(dup.allowed).toBe(false);
    expect(dup.isDuplicate).toBe(true);
    expect(dup.error).toContain('duplicate');

    const badDate = validateMealToggleWindow({
      dateStr: '13-12-2026',
      mealType: 'dinner',
      nextValue: false,
    });
    expect(badDate.allowed).toBe(false);
  });
});
