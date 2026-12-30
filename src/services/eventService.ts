import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import type { LodgeEvent, EventConflict, EventDegreeSegment, MasonicBodyId, InstitutionalRoleCode, MasonicDegree, EventCategory, ConvocationPdf } from '@/types';
import { auditService } from './auditService';
import { getIsoDateInTimeZone, parseLodgeDateTime } from '@/lib/dateUtils';

function roleFromLegacyDegree(degree: MasonicDegree): InstitutionalRoleCode {
  if (degree === 'companero') return 'comp';
  if (degree === 'maestro') return 'mae';
  return 'apr';
}

/**
 * Convierte un evento en timestamps para comparar solapamiento exacto
 */
function getEventTimeRange(event: LodgeEvent): { startMs: number; endMs: number } {
  const startMs = parseLodgeDateTime(event.startDate, event.isAllDay || !event.startTime ? '00:00:00' : event.startTime).getTime();

  let endMs: number;
  if (event.endDate) {
    endMs = parseLodgeDateTime(event.endDate, event.isAllDay || !event.endTime ? '23:59:59' : event.endTime).getTime();
  } else if (event.isAllDay || !event.endTime) {
    endMs = parseLodgeDateTime(event.startDate, '23:59:59').getTime();
  } else {
    endMs = parseLodgeDateTime(event.startDate, event.endTime).getTime();
  }

  return { startMs, endMs };
}

export const eventService = {
  /**
   * Sincroniza en Supabase las actividades cuyo horario de finalización ya
   * pasó. La función SQL es SECURITY DEFINER para que también se ejecute al
   * abrir el calendario con una cuenta que no administra eventos.
   */
  async syncPastEvents(): Promise<number> {
    if (!isSupabaseConfigured()) return 0;
    const { data, error } = await supabase.rpc('mark_past_events_completed');
    if (error) throw error;
    return Number(data || 0);
  },

  async getDegreeSegments(eventIds?: string[]): Promise<EventDegreeSegment[]> {
    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');
    let query = supabase.from('event_degree_segments').select('*').order('sequence', { ascending: true });
    if (eventIds?.length) query = query.in('event_id', eventIds);
    const { data, error } = await query;
    if (error) throw error;
    return (data || []).map((d) => ({
      id: d.id,
      eventId: d.event_id,
      degree: d.degree as MasonicDegree,
      sequence: d.sequence,
      startTime: d.start_time || undefined,
      endTime: d.end_time || undefined,
      createdAt: d.created_at,
    }));
  },

  async replaceDegreeSegments(eventId: string, degrees: MasonicDegree[]): Promise<EventDegreeSegment[]> {
    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');
    const ordered = Array.from(new Set(degrees));
    if (ordered.length === 0) throw new Error('La tenida debe tener al menos un grado.');
    const { error: deleteError } = await supabase.from('event_degree_segments').delete().eq('event_id', eventId);
    if (deleteError) throw deleteError;
    const { data, error } = await supabase.from('event_degree_segments').insert(
      ordered.map((degree, index) => ({ event_id: eventId, degree, sequence: index + 1 }))
    ).select('*');
    if (error) throw error;
    return (data || []).map((d) => ({
      id: d.id,
      eventId: d.event_id,
      degree: d.degree as MasonicDegree,
      sequence: d.sequence,
      startTime: d.start_time || undefined,
      endTime: d.end_time || undefined,
      createdAt: d.created_at,
    }));
  },

  async getAllEvents(filterBodyId?: MasonicBodyId): Promise<LodgeEvent[]> {
    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');
    let query = supabase.from('events').select('*').is('deleted_at', null);
    if (filterBodyId) query = query.eq('body_id', filterBodyId);
    const { data, error } = await query.order('start_date', { ascending: true });
    if (error) throw error;
    if (data) {
      const segments = await this.getDegreeSegments(data.map((d) => d.id));
      const { data: pdfRows } = await supabase
        .from('event_convocation_pdfs')
        .select('id,event_id,path,file_name,file_size,created_at')
        .in('event_id', data.map((d) => d.id))
        .order('created_at', { ascending: true });
      const pdfsByEvent = new Map<string, ConvocationPdf[]>();
      (pdfRows || []).forEach((row) => {
        const list = pdfsByEvent.get(row.event_id) || [];
        list.push({ id: row.id, eventId: row.event_id, path: row.path, fileName: row.file_name, fileSize: row.file_size || undefined, createdAt: row.created_at });
        pdfsByEvent.set(row.event_id, list);
      });
      return data.map((d) => ({
            id: d.id,
            title: d.title,
            bodyId: d.body_id,
            degreeRequired: d.degree_required,
            roleRequired: d.role_required || roleFromLegacyDegree(d.degree_required),
            startDate: d.start_date,
            endDate: d.end_date,
            startTime: d.start_time,
            endTime: d.end_time,
            isAllDay: d.is_all_day,
            eventCategory: d.event_category as EventCategory,
            location: d.location,
            notes: d.notes,
            convocationText: d.convocation_text || undefined,
            convocationPdfUrl: d.convocation_pdf_url,
            convocationPdfFileName: d.convocation_pdf_file_name,
            convocationPdfFileSize: d.convocation_pdf_file_size,
            convocationPdfs: pdfsByEvent.get(d.id) || [],
            googleCalendarEventId: d.google_calendar_event_id || undefined,
            googleCalendarHtmlLink: d.google_calendar_html_link || undefined,
            googleCalendarSyncStatus: d.google_calendar_sync_status || 'not_connected',
            googleCalendarSyncError: d.google_calendar_sync_error || undefined,
            googleCalendarSyncedAt: d.google_calendar_synced_at || undefined,
            status: d.status,
            conflictJustification: d.conflict_justification,
            conflictApprovedBy: d.conflict_approved_by,
            conflictApprovedAt: d.conflict_approved_at,
            createdBy: d.created_by,
            createdAt: d.created_at,
            updatedAt: d.updated_at,
            attendancePeriodId: d.attendance_period_id || undefined,
            degreeSegments: segments.filter((segment) => segment.eventId === d.id),
          }));
    }
    return [];
  },

  /**
   * Detecta si un evento colisiona con otros eventos existentes en fecha y hora.
   * Ignora eventos con status 'cancelada'.
   */
  detectConflicts(candidate: LodgeEvent, existingEvents: LodgeEvent[]): LodgeEvent[] {
    if (candidate.status === 'cancelada') return [];

    const candidateRange = getEventTimeRange(candidate);

    return existingEvents.filter((ev) => {
      // Ignorar el mismo evento si es una edición
      if (ev.id === candidate.id) return false;
      // Ignorar eventos cancelados
      if (ev.status === 'cancelada') return false;

      const evRange = getEventTimeRange(ev);

      // Superposición: StartA < EndB && EndA > StartB
      return candidateRange.startMs < evRange.endMs && candidateRange.endMs > evRange.startMs;
    });
  },

  /**
   * Genera fechas alternativas disponibles en los próximos 60 días,
   * priorizando el mismo día de la semana y manteniendo la duración.
   */
  suggestAlternativeDates(
    candidate: LodgeEvent,
    existingEvents: LodgeEvent[],
    maxSuggestions = 4
  ): { startDate: string; endDate?: string; label: string }[] {
    const candidateStartDate = parseLodgeDateTime(candidate.startDate, '12:00:00');
    const dayOfWeek = candidateStartDate.getDay(); // 0-6

    // Duración en días si es multi-día
    let durationDays = 0;
    if (candidate.endDate) {
      const startMs = parseLodgeDateTime(candidate.startDate, '12:00:00').getTime();
      const endMs = parseLodgeDateTime(candidate.endDate, '12:00:00').getTime();
      durationDays = Math.max(0, Math.round((endMs - startMs) / (1000 * 60 * 60 * 24)));
    }

    const suggestions: { startDate: string; endDate?: string; label: string }[] = [];
    const weekdaysNames = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

    // Buscar en los próximos 60 días
    for (let offset = 1; offset <= 60; offset++) {
      const probeDate = new Date(candidateStartDate);
      probeDate.setUTCDate(probeDate.getUTCDate() + offset);

      // Priorizar el mismo día de la semana
      if (probeDate.getDay() !== dayOfWeek && suggestions.length < 2) {
        // En los primeros intentos buscar exclusivamente el mismo día de la semana
        continue;
      }

      const startStr = getIsoDateInTimeZone(probeDate);

      let endStr: string | undefined = undefined;
      if (durationDays > 0) {
        const probeEndDate = new Date(probeDate);
        probeEndDate.setUTCDate(probeEndDate.getUTCDate() + durationDays);
        endStr = getIsoDateInTimeZone(probeEndDate);
      }

      const hypothetical: LodgeEvent = {
        ...candidate,
        id: 'hypothetical',
        startDate: startStr,
        endDate: endStr,
      };

      const clashes = this.detectConflicts(hypothetical, existingEvents);
      if (clashes.length === 0) {
        const [, labelMonth, labelDay] = startStr.split('-');
        const labelYear = startStr.slice(0, 4);
        const dayName = weekdaysNames[new Date(`${startStr}T12:00:00-05:00`).getUTCDay()];
        suggestions.push({
          startDate: startStr,
          endDate: endStr,
          label: `${dayName} ${labelDay}/${labelMonth}/${labelYear}`,
        });
        if (suggestions.length >= maxSuggestions) break;
      }
    }

    return suggestions;
  },

  async saveEvent(
    event: Omit<LodgeEvent, 'id' | 'createdAt'> & { id?: string },
    user: { id?: string; email?: string; name?: string },
    justification?: string
  ): Promise<{ savedEvent: LodgeEvent; conflicts: LodgeEvent[] }> {
    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');
    const existingEvents = await this.getAllEvents();
    // La UI puede enviar un ID visual provisional (ev-...). Solo es edición
    // si ese ID ya existe en la fuente actual; las altas usan UUID de Supabase.
    const isNew = !event.id || !existingEvents.some((existing) => existing.id === event.id);
    const eventId = isNew ? crypto.randomUUID() : event.id!;
    const now = new Date().toISOString();

    const fullEvent: LodgeEvent = {
      ...event,
      id: eventId,
      createdAt: now,
      updatedAt: now,
      createdByName: event.createdByName || user.name || user.email || 'Secretaría',
      conflictJustification: justification || event.conflictJustification,
      conflictApprovedBy: justification ? user.id : event.conflictApprovedBy,
      conflictApprovedAt: justification ? now : event.conflictApprovedAt,
    };

    // Validar conflictos
    const conflicts = this.detectConflicts(fullEvent, existingEvents);

    // Si existen conflictos y no se aportó justificación, reportamos conflicto sin guardar o para decisión
    {
      try {
        const payload = {
          title: fullEvent.title,
          body_id: fullEvent.bodyId,
          degree_required: fullEvent.degreeRequired,
          role_required: fullEvent.roleRequired || roleFromLegacyDegree(fullEvent.degreeRequired),
          start_date: fullEvent.startDate,
          end_date: fullEvent.endDate,
          start_time: fullEvent.startTime,
          end_time: fullEvent.endTime,
          is_all_day: fullEvent.isAllDay,
          // is_meeting se conserva únicamente como columna legacy sincronizada
          // desde la categoría canónica por la migración de Supabase.
          is_meeting: fullEvent.eventCategory === 'tenida',
          event_category: fullEvent.eventCategory,
          location: fullEvent.location,
          notes: fullEvent.notes,
          convocation_pdf_url: fullEvent.convocationPdfUrl,
          convocation_pdf_file_name: fullEvent.convocationPdfFileName,
          convocation_pdf_file_size: fullEvent.convocationPdfFileSize,
          status: fullEvent.status,
          conflict_justification: fullEvent.conflictJustification,
          conflict_approved_by: fullEvent.conflictApprovedBy,
          conflict_approved_at: fullEvent.conflictApprovedAt,
        };

        if (isNew) {
          const { data, error } = await supabase.from('events').insert(payload).select().single();
          if (error) throw error;
          if (data?.id) fullEvent.id = data.id;
        } else {
          const { error } = await supabase.from('events').update(payload).eq('id', fullEvent.id);
          if (error) throw error;
        }

        // Registrar conflictos en event_conflicts
        for (const c of conflicts) {
          const { error } = await supabase.from('event_conflicts').insert({
            event_id_1: fullEvent.id,
            event_id_2: c.id,
            reason: `Conflicto de horario entre '${fullEvent.title}' y '${c.title}'`,
            resolved: Boolean(justification),
            resolved_by: user.id,
            justification,
          });
          if (error) throw error;
        }
      } catch (e) {
        console.error('Error guardando en Supabase events:', e);
        throw new Error(e instanceof Error ? e.message : 'No se pudo guardar la tenida en Supabase.');
      }
    }

    await auditService.log(
      isNew ? 'CREAR_EVENTO' : 'ACTUALIZAR_EVENTO',
      'events',
      fullEvent.id,
      user,
      {
        title: fullEvent.title,
        startDate: fullEvent.startDate,
        hadConflicts: conflicts.length > 0,
        conflictJustification: justification,
      }
    );

    return { savedEvent: fullEvent, conflicts };
  },

  async updateEventStatus(
    id: string,
    status: LodgeEvent['status'],
    user: { id?: string; email?: string }
  ): Promise<void> {
    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');
    const { error } = await supabase.from('events').update({ status }).eq('id', id);
    if (error) throw error;
    await auditService.log('CAMBIO_ESTADO_EVENTO', 'events', id, user, { newStatus: status });
  },

  async updateConvocationText(
    id: string,
    text: string,
    user: { id?: string; email?: string }
  ): Promise<void> {
    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');
    const { error } = await supabase
      .from('events')
      .update({ convocation_text: text.trim() || null })
      .eq('id', id);
    if (error) throw error;
    await auditService.log('ACTUALIZAR_TEXTO_CONVOCATORIA', 'events', id, user, {
      textLength: text.trim().length,
    });
  },

  validateConvocationPdfFile(file: File): { valid: boolean; error?: string } {
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      return { valid: false, error: 'Solo se permiten archivos PDF.' };
    }
    if (file.size > 15 * 1024 * 1024) {
      return { valid: false, error: 'El PDF no puede superar los 15 MB.' };
    }
    return { valid: true };
  },

  async uploadConvocationPdf(eventId: string, file: File): Promise<{
    id: string;
    eventId: string;
    path: string;
    fileName: string;
    fileSize: number;
    createdAt: string;
  }> {
    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');
    const validation = this.validateConvocationPdfFile(file);
    if (!validation.valid) throw new Error(validation.error);

    const path = `${eventId}/${crypto.randomUUID()}.pdf`;
    const { error: uploadError } = await supabase.storage
      .from('convocation-pdfs')
      .upload(path, file, { contentType: 'application/pdf', upsert: false });
    if (uploadError) throw uploadError;

    const { data, error: insertError } = await supabase
      .from('event_convocation_pdfs')
      .insert({ event_id: eventId, path, file_name: file.name, file_size: file.size })
      .select('id,event_id,path,file_name,file_size,created_at')
      .single();
    if (insertError) throw insertError;

    return { id: data.id, eventId: data.event_id, path: data.path, fileName: data.file_name, fileSize: data.file_size, createdAt: data.created_at };
  },

  async getConvocationPdfViewerUrl(pdfPath: string): Promise<string> {
    if (/^https?:\/\//i.test(pdfPath)) return pdfPath;
    const { data, error } = await supabase.storage
      .from('convocation-pdfs')
      .createSignedUrl(pdfPath, 60 * 60);
    if (error || !data?.signedUrl) throw error || new Error('No se pudo abrir el PDF.');
    return data.signedUrl;
  },

  async deleteConvocationPdf(eventId: string, pdfPath?: string, pdfId?: string): Promise<void> {
    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');
    if (pdfPath && !/^https?:\/\//i.test(pdfPath)) {
      const { error: storageError } = await supabase.storage.from('convocation-pdfs').remove([pdfPath]);
      if (storageError) throw storageError;
    }
    const baseQuery = supabase.from('event_convocation_pdfs').delete().eq('event_id', eventId);
    const { error } = await (pdfId ? baseQuery.eq('id', pdfId) : baseQuery.eq('path', pdfPath || ''));
    if (error) throw error;
  },

  async deleteEvent(id: string, user: { id?: string; email?: string }): Promise<void> {
    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');
    const { data, error } = await supabase
      .from('events')
      .update({ deleted_at: new Date().toISOString(), status: 'cancelada' })
      .eq('id', id)
      .select('title, start_date')
      .maybeSingle();
    if (error) throw error;
    await auditService.log('ELIMINAR_EVENTO', 'events', id, user, {
      title: data?.title,
      startDate: data?.start_date,
    });
  },

  async getUnresolvedConflicts(): Promise<EventConflict[]> {
    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');
    {
        const { data, error } = await supabase
          .from('event_conflicts')
          .select('*')
          .eq('resolved', false)
          .order('created_at', { ascending: false });
        if (error) throw error;
        if (data) {
          return data.map((d) => ({
            id: d.id,
            eventId1: d.event_id_1,
            eventId2: d.event_id_2,
            reason: d.reason,
            resolved: d.resolved,
            resolvedBy: d.resolved_by,
            resolvedAt: d.resolved_at,
            justification: d.justification,
            createdAt: d.created_at,
          }));
        }
      }
    return [];
  },

  async resolveConflict(
    conflictId: string,
    user: { id?: string; email?: string; name?: string },
    justification: string
  ): Promise<void> {
    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');
    if (!user.id) throw new Error('No se pudo identificar al usuario que resuelve el conflicto.');
    const { error } = await supabase
      .from('event_conflicts')
      .update({
        resolved: true,
        resolved_by: user.id,
        resolved_at: new Date().toISOString(),
        justification,
      })
      .eq('id', conflictId);
    if (error) throw error;
    await auditService.log('RESOLVER_CONFLICTO_EVENTO', 'event_conflicts', conflictId, user, { justification });
  },
};
