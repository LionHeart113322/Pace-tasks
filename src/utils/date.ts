import type { CheckinTime } from '../types/models';

export function toDateISO(date: Date): string {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, '0');
  const day = `${date.getDate()}`.padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isValidDateISO(dateISO: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateISO)) {
    return false;
  }

  const candidate = new Date(`${dateISO}T00:00:00.000Z`);
  if (Number.isNaN(candidate.getTime())) {
    return false;
  }

  return candidate.toISOString().slice(0, 10) === dateISO;
}

export function parseDateISO(dateISO: string): Date {
  if (!isValidDateISO(dateISO)) {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  }

  const [year, month, day] = dateISO.split('-').map(Number);
  return new Date(year, month - 1, day, 0, 0, 0, 0);
}

export function dateAtTime(dateISO: string, time: CheckinTime): Date {
  const base = parseDateISO(dateISO);
  base.setHours(time.hour, time.minute, 0, 0);
  return base;
}

export function addMinutes(date: Date, minutes: number): Date {
  return new Date(date.getTime() + minutes * 60_000);
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

export function startOfWeekMonday(date: Date): Date {
  const normalized = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);
  const dayOfWeek = normalized.getDay();
  const deltaToMonday = (dayOfWeek + 6) % 7;
  return addDays(normalized, -deltaToMonday);
}

export function formatDayTitle(date: Date): string {
  return new Intl.DateTimeFormat('en-US', { weekday: 'long' }).format(date);
}

export function formatDateLong(date: Date): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    day: 'numeric',
  }).format(date);
}

export function formatDateShort(dateISO: string): string {
  const date = parseDateISO(dateISO);
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
  }).format(date);
}

export function formatTime(checkinTime: CheckinTime): string {
  const date = new Date();
  date.setHours(checkinTime.hour, checkinTime.minute, 0, 0);
  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

export function sortCheckinTimes(times: CheckinTime[]): CheckinTime[] {
  return [...times].sort((a, b) => a.hour * 60 + a.minute - (b.hour * 60 + b.minute));
}
