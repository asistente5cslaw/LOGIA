import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import type { Minute, MinuteCorrection, MasonicDegree, MinuteDocumentType, InstitutionalRoleCode, MinuteVisibilityMode } from '@/types';
import { auditService } from './auditService';

export const minuteService = {
  async updateMinuteStatus(id: string, status: Minute['status']): Promise<void> {
    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');
    const { error } = await supabase.rpc('update_minute_status', {
      target_minute_id: id,
      new_status: status,
    });
    if (error) throw error;
  },

  async approveMinute(id: string, approvalEventId: string): Promise<void> {
    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');
    const { error } = await supabase.rpc('approve_minute_at_tenida', {
      target_minute_id: id,
      approval_event_id: approvalEventId,
    });
    if (error) throw error;
  },

  async getAllMinutes(): Promise<Minute[]> {
    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');
    {
        const { data, error } = await supabase
          .from('minutes')
          .select('*, minute_corrections(*)')
          .is('deleted_at', null)
          .is('minute_corrections.deleted_at', null)
          .order('year', { ascending: false })
          .order('number', { ascending: false });

        if (error) throw error;
        if (data) {
          return data.map((d) => ({
            id: d.id,
            number: d.number,
            year: d.year,
            formatNumber: d.format_number,
            documentType: (d.document_type || 'tenida') as MinuteDocumentType,
            title: d.title,
            description: d.description,
            meetingDate: d.meeting_date,
            degree: d.degree,
            visibilityMode: (d.visibility_mode || 'degree') as MinuteVisibilityMode,
            allowedRoleIds: (d.allowed_role_ids || []) as InstitutionalRoleCode[],
            status: d.status,
            approvalEventId: d.approval_event_id || undefined,
            approvalEventTitle: d.approval_event_title || undefined,
            approvalEventDate: d.approval_event_date || undefined,
            eventId: d.event_id,
            eventTitle: d.event_title,
            segmentId: d.segment_id,
            volume: d.volume,
            folio: d.folio,
            notes: d.notes,
            pdfUrl: d.pdf_url,
            pdfFileName: d.pdf_file_name,
            pdfFileSize: d.pdf_file_size,
            corrections: d.minute_corrections?.filter((c: { deleted_at?: string | null }) => !c.deleted_at).map((c: { id: string; minute_id: string; author_id: string; author_name: string; comment: string; created_at: string; edited_at?: string | null; deleted_at?: string | null }) => ({
              id: c.id,
              minuteId: c.minute_id,
              authorId: c.author_id,
              authorName: c.author_name,
              comment: c.comment,
              createdAt: c.created_at,
              editedAt: c.edited_at || undefined,
              deletedAt: c.deleted_at || undefined,
            })),
            readBy: [],
            createdBy: d.created_by,
            createdAt: d.created_at,
            updatedAt: d.updated_at,
          }));
        }
      }
    return [];
  },

  /**
   * Verifica si un miembro tiene permiso de lectura sobre un acta
   */
  canMemberAccessMinute(
    minute: Minute,
    member: { degree: MasonicDegree; id: string; roleId: string }
  ): boolean {
    // Administrador, Secretario y Venerable Maestro siempre tienen acceso a todas las actas
    if (member.roleId === 'adm' || member.roleId === 'sec' || member.roleId === 'vm') return true;

    // Actas en borrador solo visibles para dignatarios administradores
    if (minute.status === 'borrador') {
      return ['adm', 'sec', 'vm', 'ora'].includes(member.roleId);
    }

    // La visibilidad se define por una sola modalidad: grado o roles.
    // Se conservan aliases históricos para perfiles creados con el catálogo anterior.
    const canonicalRoleId = member.roleId === 'her' ? 'apr'
      : member.roleId === 'pv' || member.roleId === 'sv' ? 'vig'
        : member.roleId === 'vmi' ? 'pm'
          : member.roleId;
    if (minute.visibilityMode === 'roles') {
      return Boolean(minute.allowedRoleIds?.length && minute.allowedRoleIds.includes(canonicalRoleId as InstitutionalRoleCode));
    }

    // El acceso individual solo aplica a documentos configurados por grado.
    // Si el documento usa roles, únicamente esos roles pueden verlo.
    if (minute.allowedMemberIds && minute.allowedMemberIds.includes(member.id)) {
      return true;
    }

    // Regla de Grados Masónicos:
    // Un Aprendiz solo puede ver actas de Grado de Aprendiz.
    // Un Compañero puede ver actas de Aprendiz y Compañero.
    // Un Maestro puede ver actas de Aprendiz, Compañero y Maestro.
    if (member.degree === 'aprendiz') {
      return minute.degree === 'aprendiz';
    }
    if (member.degree === 'companero') {
      return minute.degree === 'aprendiz' || minute.degree === 'companero';
    }
    if (member.degree === 'maestro') {
      return true;
    }

    return false;
  },

  async saveMinute(
    minute: Omit<Minute, 'id' | 'number' | 'formatNumber' | 'createdAt' | 'updatedAt' | 'createdBy'> & {
      id?: string;
      number?: number;
      formatNumber?: string;
      createdBy?: string;
    },
    user: { id?: string; email?: string; name?: string }
  ): Promise<Minute> {
    const isNew = !minute.id;
    const now = new Date().toISOString();
    const num = minute.number;
    const fmt = minute.formatNumber?.trim().replace(/[‐‑‒–—−]/g, '-');

    if (typeof num !== 'number' || !Number.isInteger(num) || num < 1 || !fmt || !/^\d+(?:-\d+)?$/.test(fmt)) {
      throw new Error('El número de acta debe ser colocado por Secretaría.');
    }

    const fullMinute: Minute = {
      ...minute,
      id: minute.id || crypto.randomUUID(),
      number: num,
      formatNumber: fmt,
      createdBy: minute.createdBy || user.id || 'sec',
      createdByName: minute.createdByName || user.name || user.email || 'Secretario',
      createdAt: now,
      updatedAt: now,
      readBy: minute.readBy || [],
      allowedMemberIds: minute.allowedMemberIds || [],
    };

    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');
    {
        const payload = {
          id: fullMinute.id,
          number: fullMinute.number,
          year: fullMinute.year,
          format_number: fullMinute.formatNumber,
          document_type: fullMinute.documentType || 'tenida',
          title: fullMinute.title,
          description: fullMinute.description,
          meeting_date: fullMinute.meetingDate,
          degree: fullMinute.degree,
          visibility_mode: fullMinute.visibilityMode || 'degree',
          allowed_role_ids: fullMinute.visibilityMode === 'roles' ? (fullMinute.allowedRoleIds || []) : [],
          status: fullMinute.status,
          event_id: fullMinute.eventId,
          event_title: fullMinute.eventTitle,
          segment_id: fullMinute.segmentId,
          volume: fullMinute.volume,
          folio: fullMinute.folio,
          notes: fullMinute.notes,
          pdf_url: fullMinute.pdfUrl,
          pdf_file_name: fullMinute.pdfFileName,
          pdf_file_size: fullMinute.pdfFileSize,
        };

        if (isNew) {
          const { error } = await supabase.from('minutes').insert(payload);
          if (error) throw error;
        } else {
          const { error } = await supabase.from('minutes').update(payload).eq('id', fullMinute.id);
          if (error) throw error;
        }
      }

    await auditService.log(
      isNew ? 'CREAR_ACTA' : 'ACTUALIZAR_ACTA',
      'minutes',
      fullMinute.id,
      user,
      { formatNumber: fullMinute.formatNumber, title: fullMinute.title, status: fullMinute.status }
    );

    return fullMinute;
  },

  async addCorrection(
    minuteId: string,
    comment: string,
    user: { id?: string; email?: string; name?: string }
  ): Promise<MinuteCorrection> {
    if (!user.id) throw new Error('No se pudo identificar al usuario que registra la observación.');

    const correction: MinuteCorrection = {
      id: '',
      minuteId,
      authorId: user.id,
      authorName: user.name || user.email || 'Hermano',
      comment,
      createdAt: new Date().toISOString(),
    };

    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');
    const { data, error } = await supabase
      .from('minute_corrections')
      .insert({
        minute_id: minuteId,
        author_id: user.id,
        author_name: correction.authorName,
        comment,
      })
      .select('id, created_at')
      .single();
    if (error) throw error;

    await auditService.log('OBSERVACION_ACTA', 'minutes', minuteId, user, { comment });
    return {
      ...correction,
      id: data.id,
      createdAt: data.created_at,
    };
  },

  async updateCorrection(
    correctionId: string,
    comment: string,
  ): Promise<void> {
    if (!comment.trim()) throw new Error('El comentario no puede estar vacío.');
    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');
    const { error } = await supabase
      .from('minute_corrections')
      .update({ comment: comment.trim(), edited_at: new Date().toISOString() })
      .eq('id', correctionId);
    if (error) throw error;
  },

  async deleteCorrection(correctionId: string): Promise<void> {
    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');
    const { error } = await supabase
      .from('minute_corrections')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', correctionId);
    if (error) throw error;
  },

  async markAsRead(minuteId: string, memberId: string): Promise<void> {
    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');
    const { error } = await supabase.from('minute_reads').upsert({
      minute_id: minuteId,
      user_id: memberId,
      read_at: new Date().toISOString(),
    }, { onConflict: 'minute_id,user_id' });
    if (error) throw error;
  },

  validatePdfFile(file: File): { valid: boolean; error?: string } {
    if (file.type !== 'application/pdf') {
      return { valid: false, error: 'El archivo debe ser un documento PDF válido.' };
    }
    const MAX_SIZE_MB = 15;
    if (file.size > MAX_SIZE_MB * 1024 * 1024) {
      return { valid: false, error: `El archivo excede el tamaño máximo permitido de ${MAX_SIZE_MB}MB.` };
    }
    return { valid: true };
  },

  async uploadPdf(minuteId: string, file: File): Promise<{ path: string; fileName: string; fileSize: number }> {
    const validation = this.validatePdfFile(file);
    if (!validation.valid) throw new Error(validation.error || 'PDF no válido.');
    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');

    const path = `${minuteId}/${crypto.randomUUID()}.pdf`;
    const { error: uploadError } = await supabase.storage
      .from('minutes-pdfs')
      .upload(path, file, { contentType: 'application/pdf', upsert: false });
    if (uploadError) throw uploadError;

    const { error: updateError } = await supabase
      .from('minutes')
      .update({ pdf_url: path, pdf_file_name: file.name, pdf_file_size: file.size })
      .eq('id', minuteId);
    if (updateError) throw updateError;
    return { path, fileName: file.name, fileSize: file.size };
  },

  async getPdfViewerUrl(pdfPath: string): Promise<string> {
    if (/^https?:\/\//i.test(pdfPath)) return pdfPath;
    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');
    const { data, error } = await supabase.storage
      .from('minutes-pdfs')
      .createSignedUrl(pdfPath, 60 * 60);
    if (error) throw error;
    return data.signedUrl;
  },

  async deleteMinute(id: string, user: { id?: string; email?: string }): Promise<void> {
    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');
    {
        const { error } = await supabase
          .from('minutes')
          .update({ deleted_at: new Date().toISOString() })
          .eq('id', id);
        if (error) throw error;
    }
    await auditService.log('ELIMINAR_ACTA', 'minutes', id, user, {});
  },
};
