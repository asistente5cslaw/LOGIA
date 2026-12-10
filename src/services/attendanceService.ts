import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import type { AttendanceRecord, AttendanceResponse, VisitorAttendance, PermanentVisitorAttendance, AttendanceStatus, LodgeEvent } from '@/types';
import { auditService } from './auditService';

const PERMANENT_VISITOR_MARKER = '__GRAN_VISITADOR_PERMANENTE__';

async function notifyAttendanceResponse(
  eventId: string,
  memberId: string,
  response: 'confirmada' | 'excusa',
  reason?: string,
): Promise<void> {
  try {
    const { supabase } = await import('@/lib/supabase');
    const [{ data: event }, { data: member }] = await Promise.all([
      supabase.from('events').select('title').eq('id', eventId).maybeSingle(),
      supabase.from('members').select('first_name, last_name').eq('id', memberId).maybeSingle(),
    ]);
    const { pushNotificationService } = await import('./pushNotificationService');
    await pushNotificationService.notifyAttendanceResponse(
      `${member?.first_name || 'Un hermano'} ${member?.last_name || ''}`.trim(),
      event?.title || 'una tenida',
      response,
      reason,
    );
  } catch (error) {
    // La respuesta de asistencia ya quedó guardada; un fallo push no debe
    // impedir que el hermano complete la operación.
    console.warn('No se pudo notificar la respuesta de asistencia:', error);
  }
}

const notifyAttendanceChanged = (eventId: string) => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('logia:data-changed', {
      detail: { table: 'attendance', event: 'CHANGE', eventId },
    }));
  }
};

export const attendanceService = {
  async getPermanentVisitorForEvent(eventId: string): Promise<PermanentVisitorAttendance | null> {
    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');
    const { data: event, error: eventError } = await supabase.from('events')
      .select('attendance_period_id').eq('id', eventId).maybeSingle();
    if (eventError) throw eventError;
    const { data: visitor, error: visitorError } = await supabase.from('attendance_visitors')
      .select('id, event_id, full_name, lodge, notes, created_at')
      .eq('event_id', eventId).eq('lodge', PERMANENT_VISITOR_MARKER).limit(1).maybeSingle();
    if (visitorError) throw visitorError;
    if (!visitor) return null;
    return {
      id: visitor.id,
      periodId: event?.attendance_period_id || eventId,
      fullName: visitor.full_name,
      eventId,
      attended: visitor.notes === 'permanent_attended:true' ? true : visitor.notes === 'permanent_attended:false' ? false : undefined,
    };
  },

  async savePermanentVisitorName(
    eventId: string,
    fullName: string,
    user: { id?: string; email?: string },
  ): Promise<PermanentVisitorAttendance> {
    if (!fullName.trim()) throw new Error('El nombre del Gran Visitador Permanente es obligatorio.');
    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');
    const { data: event, error: eventError } = await supabase.from('events')
      .select('attendance_period_id').eq('id', eventId).single();
    if (eventError) throw eventError;
    if (!event.attendance_period_id) throw new Error('La tenida no pertenece a un período de control.');
    const { data: events, error: eventsError } = await supabase.from('events')
      .select('id, attendance_period_id').eq('attendance_period_id', event.attendance_period_id);
    if (eventsError) throw eventsError;
    const targetEventIds = Array.from(new Set([eventId, ...(events || []).map((item) => item.id)]));
    const { data: existing, error: existingError } = await supabase.from('attendance_visitors')
      .select('id, event_id, notes').in('event_id', targetEventIds).eq('lodge', PERMANENT_VISITOR_MARKER);
    if (existingError) throw existingError;
    const existingByEvent = new Map((existing || []).map((item) => [item.event_id, item]));
    for (const targetEventId of targetEventIds) {
      const current = existingByEvent.get(targetEventId);
      if (current) {
        const { error } = await supabase.from('attendance_visitors').update({ full_name: fullName.trim() }).eq('id', current.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('attendance_visitors').insert({
          event_id: targetEventId,
          full_name: fullName.trim(),
          lodge: PERMANENT_VISITOR_MARKER,
          degree: 'maestro',
          created_by: user.id || null,
        });
        if (error) throw error;
      }
    }
    await auditService.log('CONFIGURACION_GRAN_VISITADOR_PERMANENTE', 'attendance_visitors', eventId, user, { fullName: fullName.trim() });
    // Recuperar el registro real después de insertar para que marcar
    // asistencia inmediatamente después de configurar el nombre no use un
    // identificador provisional.
    const { data: savedVisitor, error: savedVisitorError } = await supabase.from('attendance_visitors')
      .select('id')
      .eq('event_id', eventId)
      .eq('lodge', PERMANENT_VISITOR_MARKER)
      .limit(1)
      .maybeSingle();
    if (savedVisitorError) throw savedVisitorError;
    if (!savedVisitor) throw new Error('No se pudo recuperar el Gran Visitador Permanente guardado.');
    return { id: savedVisitor.id, periodId: event.attendance_period_id, fullName: fullName.trim(), eventId };
  },

  async setPermanentVisitorAttendance(
    eventId: string,
    attended: boolean,
    user: { id?: string; email?: string },
  ): Promise<void> {
    const visitor = await this.getPermanentVisitorForEvent(eventId);
    if (!visitor) throw new Error('Primero configure el nombre del Gran Visitador Permanente.');
    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');
    const { error } = await supabase.from('attendance_visitors').update({
      notes: attended ? 'permanent_attended:true' : 'permanent_attended:false',
    }).eq('id', visitor.id).eq('lodge', PERMANENT_VISITOR_MARKER);
    if (error) throw error;
    await auditService.log('ASISTENCIA_GRAN_VISITADOR_PERMANENTE', 'attendance_visitors', visitor.id, user, { eventId, attended });
  },

  async deletePermanentVisitor(
    eventId: string,
    user: { id?: string; email?: string },
  ): Promise<void> {
    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');
    const { data: event, error: eventError } = await supabase.from('events')
      .select('attendance_period_id').eq('id', eventId).single();
    if (eventError) throw eventError;
    const { data: events, error: eventsError } = await supabase.from('events')
      .select('id').eq('attendance_period_id', event.attendance_period_id);
    if (eventsError) throw eventsError;
    const eventIds = [eventId, ...(events || []).map((item) => item.id)];
    const { data: visitors, error: visitorsError } = await supabase.from('attendance_visitors')
      .select('id').in('event_id', Array.from(new Set(eventIds))).eq('lodge', PERMANENT_VISITOR_MARKER);
    if (visitorsError) throw visitorsError;
    const visitorIds = (visitors || []).map((visitor) => visitor.id);
    if (visitorIds.length > 0) {
      const { error } = await supabase.from('attendance_visitors').delete().in('id', visitorIds);
      if (error) throw error;
    }
    await auditService.log('ELIMINAR_GRAN_VISITADOR_PERMANENTE', 'attendance_visitors', eventId, user, {});
  },

  async getAttendanceForEvent(
    eventId: string,
    segmentId: string,
    viewer?: { canViewExcuseReasons?: boolean; memberId?: string }
  ): Promise<AttendanceRecord[]> {
    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');
    {
        const { data, error } = await supabase.from('attendance').select('*').eq('event_id', eventId).eq('segment_id', segmentId);
        if (error) throw error;
        if (data) {
          const responseReasons: Record<string, string> = {};
          if (viewer?.canViewExcuseReasons || viewer?.memberId) {
            const { data: responses } = await supabase
              .from('attendance_responses')
              .select('member_id, excuse_reason')
              .eq('event_id', eventId)
              .eq('segment_id', segmentId);
            (responses || []).forEach((response) => {
              if (response.excuse_reason?.trim()) responseReasons[response.member_id] = response.excuse_reason.trim();
            });
          }
          return data.filter((d) => d.lodge !== PERMANENT_VISITOR_MARKER).map((d) => ({
            id: d.id,
            eventId: d.event_id,
            segmentId: d.segment_id,
            memberId: d.member_id,
            status: d.status,
            updatedBy: d.updated_by,
            updatedAt: d.updated_at,
            excuseReason:
              viewer?.canViewExcuseReasons || d.member_id === viewer?.memberId
                ? (d.excuse_reason?.trim() || responseReasons[d.member_id] || undefined)
                : undefined,
            excuseSubmittedAt: d.excuse_submitted_at || undefined,
          }));
        }
      }
    return [];
  },

  async getAttendanceHistory(): Promise<Pick<AttendanceRecord, 'eventId' | 'memberId' | 'status'>[]> {
    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');
    const { data, error } = await supabase
      .from('attendance')
      .select('event_id, member_id, status');
    if (error) throw error;
    return (data || []).map((record) => ({
      eventId: record.event_id,
      memberId: record.member_id,
      status: record.status as AttendanceStatus,
    }));
  },

  async getPendingExcusesForMember(memberId: string): Promise<{ eventId: string }[]> {
    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');

    const { data, error } = await supabase
      .from('attendance_responses')
      .select('event_id, excuse_reason')
      .eq('member_id', memberId)
      .eq('status', 'excusa');
    if (error) throw error;

    return (data || [])
      .filter((record) => !record.excuse_reason?.trim())
      .map((record) => ({ eventId: record.event_id }));
  },

  async getResponsesForEvent(eventId: string, segmentId: string, viewer?: { canViewAll?: boolean; memberId?: string }): Promise<AttendanceResponse[]> {
    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');
    let query = supabase.from('attendance_responses').select('*').eq('event_id', eventId).eq('segment_id', segmentId);
    if (!viewer?.canViewAll && viewer?.memberId) query = query.eq('member_id', viewer.memberId);
    const { data, error } = await query;
    if (error) throw error;
    const officialReasons: Record<string, string> = {};
    if (viewer?.canViewAll || viewer?.memberId) {
      const { data: officialAttendance } = await supabase
        .from('attendance')
        .select('member_id, excuse_reason')
        .eq('event_id', eventId)
        .eq('segment_id', segmentId);
      (officialAttendance || []).forEach((record) => {
        if (record.excuse_reason?.trim()) officialReasons[record.member_id] = record.excuse_reason.trim();
      });
    }
    return (data || []).map((d) => ({
      id: d.id,
      eventId: d.event_id,
      segmentId: d.segment_id,
      memberId: d.member_id,
      status: d.status,
      excuseReason: d.excuse_reason?.trim() || officialReasons[d.member_id] || undefined,
      submittedAt: d.submitted_at,
      updatedAt: d.updated_at,
    }));
  },

  async getHistoricalExcuseReasonsForEvent(eventId: string, memberIds: string[]): Promise<Record<string, string>> {
    if (!isSupabaseConfigured() || memberIds.length === 0) return {};
    const { data, error } = await supabase
      .from('audit_logs')
      .select('entity_id, details, created_at')
      .eq('action', 'REGISTRO_EXCUSA')
      .in('entity', ['attendance_responses', 'attendance'])
      .order('created_at', { ascending: false });
    if (error) throw error;

    const allowedMembers = new Set(memberIds);
    const reasons: Record<string, string> = {};
    (data || []).forEach((entry) => {
      if (entry.entity_id && entry.entity_id !== eventId) return;
      const details = entry.details as Record<string, unknown> | null;
      const auditEventId = typeof details?.eventId === 'string' ? details.eventId : '';
      if (auditEventId && auditEventId !== eventId) return;
      const memberId = typeof details?.memberId === 'string' ? details.memberId : '';
      const reason = typeof details?.reason === 'string' ? details.reason.trim() : '';
      if (memberId && reason && allowedMembers.has(memberId) && !reasons[memberId]) {
        reasons[memberId] = reason;
      }
    });
    return reasons;
  },

  async getVisitorsForEvent(eventId: string): Promise<VisitorAttendance[]> {
    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');
    {
        const { data, error } = await supabase.from('attendance_visitors').select('*').eq('event_id', eventId);
        if (error) throw error;
        if (data) {
          return data.map((d) => ({
            id: d.id,
            eventId: d.event_id,
            fullName: d.full_name,
            lodge: d.lodge,
            degree: d.degree || undefined,
            notes: d.notes,
            createdAt: d.created_at,
          }));
        }
      }
    return [];
  },

  async saveAttendanceBatch(
    eventId: string,
    segmentId: string,
    records: { memberId: string; status: AttendanceStatus; excuseReason?: string }[],
    user: { id?: string; email?: string }
  ): Promise<void> {
    const invalidExcuse = records.find((record) => record.status === 'excusa' && !record.excuseReason?.trim());
    if (invalidExcuse) throw new Error('Toda excusa debe tener un motivo antes de guardarse.');
    const now = new Date().toISOString();
    const updatedRecords: AttendanceRecord[] = records.map((r) => ({
      id: `att-${eventId}-${r.memberId}`,
      eventId,
      segmentId,
      memberId: r.memberId,
      status: r.status,
      updatedBy: user.id || 'sistema',
      updatedAt: now,
    }));

    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');
    {
        const upsertPayload = updatedRecords.map((r) => ({
          event_id: r.eventId,
          segment_id: r.segmentId,
          member_id: r.memberId,
          status: r.status,
          ...(r.status === 'excusa' && r.excuseReason?.trim()
            ? { excuse_reason: r.excuseReason.trim() }
            : r.status !== 'excusa'
              ? { excuse_reason: null }
              : {}),
          updated_by: r.updatedBy,
          updated_at: r.updatedAt,
        }));
        const { error } = await supabase.from('attendance').upsert(upsertPayload, { onConflict: 'event_id,segment_id,member_id' });
        if (error) throw error;
    }

    await auditService.log('REGISTRO_ASISTENCIA', 'attendance', eventId, user, {
      total: records.length,
      presentes: records.filter((r) => r.status === 'presente').length,
    });
    notifyAttendanceChanged(eventId);
  },

  async copyAttendanceToEvent(
    sourceEventId: string,
    sourceSegmentId: string,
    targetEventId: string,
    targetSegmentId: string,
    user: { id?: string; email?: string },
  ): Promise<number> {
    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');
    const source = await this.getAttendanceForEvent(sourceEventId, sourceSegmentId, { canViewExcuseReasons: true });
    const records = source.map((record) => ({
      memberId: record.memberId,
      status: record.status,
      excuseReason: record.excuseReason,
    }));
    if (records.length > 0) {
      await this.saveAttendanceBatch(targetEventId, targetSegmentId, records, user);
    }
    return records.length;
  },

  async saveMemberExcuse(
    eventId: string,
    segmentId: string,
    memberId: string,
    reason: string,
    user: { id?: string; email?: string }
  ): Promise<void> {
    const cleanReason = reason.trim();
    if (!cleanReason) throw new Error('La explicación de la excusa es obligatoria.');
    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');

    const { data: event, error: eventError } = await supabase
      .from('events')
      .select('start_date, start_time, status')
      .eq('id', eventId)
      .maybeSingle();
    if (eventError) throw eventError;
    if (!event || event.status === 'cancelada') throw new Error('La actividad ya no está disponible para registrar excusas.');
    const eventStart = new Date(`${event.start_date}T${event.start_time || '23:59:59'}-05:00`);
    if (Number.isNaN(eventStart.getTime()) || Date.now() >= eventStart.getTime()) {
      throw new Error('El plazo para presentar o editar la excusa venció al iniciar el evento.');
    }

    const { data: current, error: currentError } = await supabase
      .from('attendance_responses')
      .select('submitted_at')
      .eq('event_id', eventId)
      .eq('segment_id', segmentId)
      .eq('member_id', memberId)
      .maybeSingle();
    if (currentError) throw currentError;

    const submittedAt = current?.submitted_at as string | null | undefined;

    const { error } = await supabase.from('attendance_responses').upsert({
      event_id: eventId,
      segment_id: segmentId,
      member_id: memberId,
      status: 'excusa',
      excuse_reason: cleanReason,
      submitted_at: submittedAt || new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }, { onConflict: 'event_id,segment_id,member_id' });
    if (error) throw error;

    await auditService.log('REGISTRO_EXCUSA', 'attendance_responses', eventId, user, {
      memberId,
      reason: cleanReason,
    });
    await notifyAttendanceResponse(eventId, memberId, 'excusa', cleanReason);
    notifyAttendanceChanged(eventId);
  },

  async clearMemberAttendance(
    eventId: string,
    segmentId: string,
    memberId: string,
    user: { id?: string; email?: string }
  ): Promise<void> {
    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');
    const { error } = await supabase
      .from('attendance_responses')
      .delete()
      .eq('event_id', eventId)
      .eq('segment_id', segmentId)
      .eq('member_id', memberId);
    if (error) throw error;

    await auditService.log('RETIRAR_RESPUESTA_ASISTENCIA', 'attendance_responses', eventId, user, { memberId });
    notifyAttendanceChanged(eventId);
  },

  async saveMemberConfirmation(
    eventId: string,
    segmentId: string,
    memberId: string,
    user: { id?: string; email?: string }
  ): Promise<void> {
    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');
    const { error } = await supabase.from('attendance_responses').upsert({
      event_id: eventId,
      segment_id: segmentId,
      member_id: memberId,
      status: 'confirmada',
      excuse_reason: null,
      submitted_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }, { onConflict: 'event_id,segment_id,member_id' });
    if (error) throw error;
    await auditService.log('CONFIRMACION_ASISTENCIA', 'attendance_responses', eventId, user, { memberId });
    await notifyAttendanceResponse(eventId, memberId, 'confirmada');
    notifyAttendanceChanged(eventId);
  },

  async saveMemberExcusePending(
    eventId: string,
    segmentId: string,
    memberId: string,
    user: { id?: string; email?: string }
  ): Promise<void> {
    void eventId;
    void segmentId;
    void memberId;
    void user;
    throw new Error('No se puede guardar una excusa sin motivo.');
  },

  async addVisitor(
    visitor: Omit<VisitorAttendance, 'id' | 'createdAt'>,
    user: { id?: string; email?: string }
  ): Promise<VisitorAttendance> {
    const fullVisitor: VisitorAttendance = {
      ...visitor,
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
    };

    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');
    {
        const { error } = await supabase.from('attendance_visitors').insert({
          id: fullVisitor.id,
          event_id: fullVisitor.eventId,
          full_name: fullVisitor.fullName,
          lodge: fullVisitor.lodge,
          degree: fullVisitor.degree || null,
          notes: fullVisitor.notes,
          created_by: user.id,
        });
        if (error) throw error;
    }

    await auditService.log('VISITANTE_REGISTRADO', 'attendance_visitors', fullVisitor.id, user, {
      fullName: fullVisitor.fullName,
      lodge: fullVisitor.lodge,
    });

    return fullVisitor;
  },

  async updateVisitor(
    visitorId: string,
    visitor: Pick<VisitorAttendance, 'fullName' | 'lodge' | 'degree' | 'notes'>,
    user: { id?: string; email?: string }
  ): Promise<VisitorAttendance> {
    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');
    const { data, error } = await supabase.from('attendance_visitors').update({
      full_name: visitor.fullName.trim(),
      lodge: visitor.lodge.trim(),
      degree: visitor.degree || null,
      notes: visitor.notes?.trim() || null,
    }).eq('id', visitorId).select('id,event_id,full_name,lodge,degree,notes,created_at').single();
    if (error) throw error;
    const updated: VisitorAttendance = {
      id: data.id,
      eventId: data.event_id,
      fullName: data.full_name,
      lodge: data.lodge,
      degree: data.degree || undefined,
      notes: data.notes || undefined,
      createdAt: data.created_at,
    };
    await auditService.log('ACTUALIZAR_VISITANTE', 'attendance_visitors', visitorId, user, { fullName: updated.fullName });
    return updated;
  },

  async removeVisitor(visitorId: string, user: { id?: string; email?: string }): Promise<void> {
    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');
    const { error } = await supabase.from('attendance_visitors').delete().eq('id', visitorId);
    if (error) throw error;
    await auditService.log('ELIMINAR_VISITANTE', 'attendance_visitors', visitorId, user, {});
  },

  /**
   * Calcula estadísticas históricas excluyendo eventos que no sean tenidas.
   */
  calculateStatistics(
    events: LodgeEvent[],
    attendanceList: AttendanceRecord[],
    activeMembersCount: number
  ): {
    totalMeetings: number;
    averageAttendanceRate: number;
    averagePresentCount: number;
  } {
    // REGLA: Excluir eventos que no sean tenidas rituales o que estén cancelados
    const meetings = events.filter((e) => e.eventCategory === 'tenida' && e.status !== 'cancelada');

    if (meetings.length === 0 || activeMembersCount === 0) {
      return { totalMeetings: 0, averageAttendanceRate: 0, averagePresentCount: 0 };
    }

    let totalPresentsAcrossMeetings = 0;
    let meetingsWithAttendanceRecorded = 0;

    for (const m of meetings) {
      const records = attendanceList.filter((a) => a.eventId === m.id);
      if (records.length > 0) {
        meetingsWithAttendanceRecorded++;
        const presentCount = records.filter((r) => r.status === 'presente').length;
        totalPresentsAcrossMeetings += presentCount;
      }
    }

    if (meetingsWithAttendanceRecorded === 0) {
      return {
        totalMeetings: meetings.length,
        averageAttendanceRate: 0,
        averagePresentCount: 0,
      };
    }

    const averagePresentCount = Math.round((totalPresentsAcrossMeetings / meetingsWithAttendanceRecorded) * 10) / 10;
    const averageAttendanceRate = Math.min(100, Math.round((averagePresentCount / activeMembersCount) * 100));

    return {
      totalMeetings: meetings.length,
      averageAttendanceRate,
      averagePresentCount,
    };
  },
};
