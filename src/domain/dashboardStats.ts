import type { LodgeEvent, Member } from '@/types';
import { getIsoDateInTimeZone, normalizeDateOnly } from '@/lib/dateUtils';

export interface DashboardStats {
  activeCount: number;
  upcomingTenidasCount: number;
  upcomingReunionsCount: number;
}

/** Returns the calendar date in the browser's local timezone. */
export function getLocalIsoDate(now = new Date()): string {
  return getIsoDateInTimeZone(now);
}

/** Supabase date columns can arrive as a date or as an ISO timestamp. */
export function getEventIsoDate(value: string | undefined): string {
  return normalizeDateOnly(value);
}

export function isUpcomingEvent(event: LodgeEvent, today = getLocalIsoDate()): boolean {
  return event.status !== 'cancelada' && getEventIsoDate(event.startDate) >= today;
}

export function getEventCategory(event: Pick<LodgeEvent, 'eventCategory'>): LodgeEvent['eventCategory'] {
  return event.eventCategory;
}

/**
 * Actividades que cuentan para el porcentaje oficial de tenidas UF21.
 * Las celebraciones sociales (por ejemplo, Fiesta Fin de Año) no afectan
 * asistencia aunque por datos históricos hayan quedado categorizadas como
 * tenida.
 */
export function isUf21AttendanceTenida(event: LodgeEvent): boolean {
  if (event.bodyId !== 'uf21' || event.eventCategory !== 'tenida') return false;
  const activityText = `${event.title} ${event.notes || ''}`.toLowerCase();
  return !/(fiesta\s+(de\s+)?fin\s+de\s+a[nñ]o|fin\s+de\s+a[nñ]o)/i.test(activityText);
}

export function calculateDashboardStats(
  members: Member[],
  events: LodgeEvent[],
  today = getLocalIsoDate(),
): DashboardStats {
  const upcoming = events.filter((event) => isUpcomingEvent(event, today));

  return {
    activeCount: members.filter((member) => member.isActive).length,
    upcomingTenidasCount: upcoming.filter((event) => getEventCategory(event) === 'tenida').length,
    upcomingReunionsCount: upcoming.filter((event) => getEventCategory(event) !== 'tenida').length,
  };
}
