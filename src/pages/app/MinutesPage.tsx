import { useState, useEffect, useMemo } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { minuteService } from '@/services/minuteService';
import { memberService } from '@/services/memberService';
import { eventService } from '@/services/eventService';
import { convocationService } from '@/services/convocationService';
import { PageHeader } from '@/components/shared/PageHeader';
import type { Minute, MinuteStatus, MasonicDegree, Member, LodgeEvent, MinuteDocumentType, MinuteVisibilityMode } from '@/types';
import { institutionalRoles } from '@/data/rolesData';
import type { InstitutionalRoleCode } from '@/types';
import {
  Plus,
  Search,
  Eye,
  MessageSquare,
  Pencil,
  Paperclip,
  Trash2,
  CalendarDays,
  Mail,
  Bell,
  ExternalLink,
  Download,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { Modal } from '@/components/shared/Modal';
import { AppleSelect, type AppleSelectOption } from '@/components/shared/AppleSelect';
import { AppleInput, AppleTextarea } from '@/components/shared/AppleInput';
import { AppleEmoji } from '@/components/shared/AppleEmoji';
import { useAppleDialog } from '@/components/shared/AppleDialog';
import { formatDateSpanish, getTodayIsoDate } from '@/lib/dateUtils';
import { toast } from 'sonner';
import { ErrorState } from '@/components/shared/ErrorState';
import { useRealtimeRefresh } from '@/hooks/useRealtimeRefresh';
import { pushNotificationService } from '@/services/pushNotificationService';
import { PdfPageViewer } from '@/components/shared/PdfPageViewer';

const documentTypeOptions: AppleSelectOption<MinuteDocumentType>[] = [
  { value: 'tenida', label: 'Acta de Tenida', description: 'Reunión o trabajos celebrados por la Logia' },
  { value: 'administrativa', label: 'Resoluciones y Decretos', description: 'Resoluciones, decretos y decisiones oficiales del Taller' },
];

const documentTypeLabels: Record<MinuteDocumentType, string> = {
  tenida: 'Acta de Tenida',
  duelo: 'Resolución de Duelo',
  suspension: 'Resolución de Suspensión',
  administrativa: 'Resolución Administrativa',
};

const degreeOptions: AppleSelectOption<MasonicDegree>[] = [
  { value: 'aprendiz', label: 'Primer grado — Aprendiz', description: 'Acceso para miembros de primer grado' },
  { value: 'companero', label: 'Segundo grado — Compañero', description: 'Acceso para miembros de segundo grado' },
  { value: 'maestro', label: 'Tercer grado — Maestro', description: 'Acceso para miembros de tercer grado' },
];

const MINUTES_PAGE_SIZE = 10;

export function MinutesPage() {
  const { user, hasPermission } = useAuth();
  const { showConfirm } = useAppleDialog();
  const [minutes, setMinutes] = useState<Minute[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [events, setEvents] = useState<LodgeEvent[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<MinuteStatus | 'all'>('all');
  const [minutesPage, setMinutesPage] = useState(1);
  const [selectedMinute, setSelectedMinute] = useState<Minute | null>(null);
  const [approvalMinute, setApprovalMinute] = useState<Minute | null>(null);
  const [approvalEventId, setApprovalEventId] = useState('');
  const [isApprovingMinute, setIsApprovingMinute] = useState(false);
  const [pdfViewerUrl, setPdfViewerUrl] = useState<string | null>(null);
  const [isLoadingPdf, setIsLoadingPdf] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Modal para redactar/editar acta
  const [showMinuteModal, setShowMinuteModal] = useState(false);
  const [editingMinute, setEditingMinute] = useState<Minute | null>(null);
  const [formEventId, setFormEventId] = useState('');
  const [formEventTitle, setFormEventTitle] = useState('');
  const [formDocumentType, setFormDocumentType] = useState<MinuteDocumentType>('tenida');
  const [formYear, setFormYear] = useState(Number(getTodayIsoDate().slice(0, 4)));
  const [formNumber, setFormNumber] = useState('');
  const [formTitle, setFormTitle] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formMeetingDate, setFormMeetingDate] = useState(getTodayIsoDate());
  const [formDegree, setFormDegree] = useState<MasonicDegree | ''>('');
  const [formVisibilityMode, setFormVisibilityMode] = useState<MinuteVisibilityMode>('degree');
  const [formAllowedRoleIds, setFormAllowedRoleIds] = useState<InstitutionalRoleCode[]>([]);
  const [showRolePicker, setShowRolePicker] = useState(false);
  const [formSegmentId, setFormSegmentId] = useState('');
  const [formStatus, setFormStatus] = useState<MinuteStatus>('borrador');
  const [formNotes, setFormNotes] = useState('');
  const [formPdfFile, setFormPdfFile] = useState<File | null>(null);

  // Correcciones
  const [newComment, setNewComment] = useState('');
  const [editingCorrectionId, setEditingCorrectionId] = useState<string | null>(null);
  const [editingCorrectionText, setEditingCorrectionText] = useState('');

  const canManageMinutes = hasPermission('manage_minutes');
  const canApproveMinutes = hasPermission('approve');

  const currentMember = useMemo(() => {
    return members.find((m) => m.email.toLowerCase() === user?.email.toLowerCase());
  }, [members, user]);

  const loadData = async () => {
    try {
      const [mList, memList, evList] = await Promise.all([
        minuteService.getAllMinutes(),
        memberService.getAllMembers(true),
        eventService.getAllEvents(),
      ]);
      setMinutes(mList);
      setMembers(memList);
      setEvents(evList);
      setLoadError(null);
    } catch {
      toast.error('Error al cargar actas y eventos');
      setLoadError('No se pudieron cargar las actas. Revisa tu conexión e inténtalo nuevamente.');
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  useRealtimeRefresh(() => {
    void loadData();
  });

  // Filtrado y permisos de visualización
  const visibleMinutes = useMemo(() => {
    return minutes.filter((m) => {
      // Regla de seguridad: Si no tiene permiso de acceso por grado/individual, excluirlo
      const memberContext = {
        id: currentMember?.id || 'guest',
        degree: currentMember?.degree || 'aprendiz',
        roleId: user?.profile?.roleId || 'apr',
      };

      const hasAccess = minuteService.canMemberAccessMinute(m, memberContext);
      if (!hasAccess) return false;

      if (statusFilter !== 'all' && m.status !== statusFilter) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          m.formatNumber.toLowerCase().includes(q) ||
          m.title.toLowerCase().includes(q) ||
          m.description.toLowerCase().includes(q) ||
          m.meetingDate.includes(q) ||
          documentTypeLabels[m.documentType || 'tenida'].toLowerCase().includes(q) ||
          String(m.year).includes(q)
        );
      }

      return true;
    });
  }, [minutes, currentMember, user, statusFilter, searchQuery]);

  const totalMinutesPages = Math.max(1, Math.ceil(visibleMinutes.length / MINUTES_PAGE_SIZE));
  const paginatedMinutes = useMemo(() => {
    const start = (minutesPage - 1) * MINUTES_PAGE_SIZE;
    return visibleMinutes.slice(start, start + MINUTES_PAGE_SIZE);
  }, [minutesPage, visibleMinutes]);

  useEffect(() => {
    setMinutesPage(1);
  }, [searchQuery, statusFilter]);

  useEffect(() => {
    if (minutesPage > totalMinutesPages) setMinutesPage(totalMinutesPages);
  }, [minutesPage, totalMinutesPages]);

  const handleOpenDetail = (min: Minute) => {
    setSelectedMinute(min);
    setPdfViewerUrl(null);
    if (min.pdfUrl) {
      setIsLoadingPdf(true);
      void minuteService.getPdfViewerUrl(min.pdfUrl)
        .then((signedUrl) => {
          setPdfViewerUrl(signedUrl);
        })
        .catch(() => toast.error('No se pudo abrir el PDF del acta.'))
        .finally(() => setIsLoadingPdf(false));
    }
    if (user?.id) {
      minuteService.markAsRead(min.id, user.id).catch((error) => {
        console.warn('No se pudo registrar la lectura del acta:', error);
      });
    }
  };

  const meetingOptions: AppleSelectOption<string>[] = useMemo(() => [
    {
      value: '',
      label: 'Acta Independiente / Sin convocatoria previa',
      description: 'Crear trazado sin vincular a evento del calendario',
      icon: <AppleEmoji name="temple" size={16} />,
    },
    ...[...events].sort((a, b) => {
      const today = getTodayIsoDate();
      const aFuture = a.startDate >= today;
      const bFuture = b.startDate >= today;
      if (aFuture !== bFuture) return aFuture ? -1 : 1;
      return aFuture
        ? a.startDate.localeCompare(b.startDate)
        : b.startDate.localeCompare(a.startDate);
    }).map((ev) => ({
      value: ev.id,
      label: `${ev.title} (${formatDateSpanish(ev.startDate)})`,
      description: ev.location || 'Gran Templo Masónico',
      icon: <AppleEmoji name="temple" size={16} />,
    })),
  ], [events]);

  const handleSelectMeeting = (eventId: string) => {
    setFormEventId(eventId);
    if (!eventId) {
      setFormEventTitle('');
      setFormSegmentId('');
      return;
    }
    const found = events.find((e) => e.id === eventId);
    if (found) {
      setFormEventTitle(found.title);
      setFormMeetingDate(found.startDate);
      // El grado es metadato del acta y no debe desaparecer al cambiar la
      // modalidad de visibilidad a roles autorizados.
      setFormDegree(found.degreeSegments?.length === 1 ? found.degreeSegments[0].degree : '');
      setFormSegmentId('');
      if (found.degreeSegments?.length === 1) {
        setFormSegmentId(found.degreeSegments[0].id);
      }
      const dateLabel = formatDateSpanish(found.startDate);
      const naturalDateLabel = dateLabel.charAt(0).toLowerCase() + dateLabel.slice(1);
      if (!formTitle || formTitle.startsWith('Trazado de')) {
        setFormTitle(`Trazado de ${found.title}`);
      }
      if (!formDescription || formDescription.startsWith('A la Gloria del Gran Arquitecto del Universo...')) {
        setFormDescription(
          `A la Gloria del Gran Arquitecto del Universo...\n\nEn el Oriente de Panamá, el día ${naturalDateLabel}, reunidos los hermanos en el ${found.location || 'Gran Templo Masónico'}, se celebraron los trabajos de ${found.title}, bajo la dirección del Venerable Maestro.\n\n`
        );
      }
    }
  };

  const handleNewMinute = () => {
    setEditingMinute(null);
    setFormEventId('');
    setFormEventTitle('');
    setFormDocumentType('tenida');
    setFormYear(Number(getTodayIsoDate().slice(0, 4)));
    setFormNumber('');
    setFormTitle('');
    setFormDescription('A la Gloria del Gran Arquitecto del Universo...\n\nEn el Oriente de Panamá, reunidos los hermanos en el Gran Templo Masónico...');
    setFormMeetingDate(getTodayIsoDate());
    setFormDegree('');
    setFormVisibilityMode('degree');
    setFormAllowedRoleIds([]);
    setShowRolePicker(false);
    setFormSegmentId('');
    setFormStatus('borrador');
    setFormNotes('');
    setFormPdfFile(null);
    setShowMinuteModal(true);
  };

  const handleEditMinute = (minute: Minute) => {
    setEditingMinute(minute);
    setSelectedMinute(null);
    setFormEventId(minute.eventId || '');
    setFormEventTitle(minute.eventTitle || '');
    setFormDocumentType(minute.documentType || 'tenida');
    setFormYear(minute.year);
    const legacyYearSuffix = `-${minute.year}`;
    setFormNumber(
      minute.formatNumber.endsWith(legacyYearSuffix)
        ? minute.formatNumber.slice(0, -legacyYearSuffix.length).replace(/^0+(?=\d)/, '')
        : minute.formatNumber
    );
    setFormTitle(minute.title);
    setFormDescription(minute.description);
    setFormMeetingDate(minute.meetingDate);
    const visibilityMode = minute.visibilityMode || (minute.allowedRoleIds?.length ? 'roles' : 'degree');
    // Aunque la visibilidad sea por roles, conservamos el grado del acta para
    // mostrarlo correctamente y para reportes/comunicaciones.
    setFormDegree(minute.degree);
    setFormVisibilityMode(visibilityMode);
    setFormAllowedRoleIds(minute.allowedRoleIds || []);
    setShowRolePicker(visibilityMode === 'roles');
    setFormSegmentId(minute.segmentId || '');
    setFormStatus(minute.status);
    setFormNotes(minute.notes || '');
    setFormPdfFile(null);
    setShowMinuteModal(true);
  };

  const handleSelectDocumentType = (documentType: MinuteDocumentType) => {
    setFormDocumentType(documentType);
    if (documentType !== 'tenida') {
      setFormEventId('');
      setFormEventTitle('');
      setFormSegmentId('');
      if (!formTitle || formTitle.startsWith('Trazado de')) {
        setFormTitle(documentTypeLabels[documentType]);
      }
      if (!formDescription || formDescription.startsWith('A la Gloria')) {
        setFormDescription('A la Gloria del Gran Arquitecto del Universo...\n\nLa Respetable Logia resuelve lo siguiente:\n\n');
      }
    }
  };

  const handleSaveMinute = async (e: React.FormEvent) => {
    e.preventDefault();
    const manualCode = formNumber.trim().replace(/[‐‑‒–—−]/g, '-');
    const manualNumber = Number(manualCode.split('-')[0]);
    if (!/^\d+(?:-\d+)?$/.test(manualCode) || !Number.isInteger(manualNumber) || manualNumber < 1) {
      toast.error('Coloca un número válido, por ejemplo 12, 12-1 o 12-2.');
      return;
    }
    if (formVisibilityMode === 'roles' && formAllowedRoleIds.length === 0) {
      toast.error('Selecciona al menos un rol autorizado o cambia la modalidad a grado.');
      return;
    }
    if (!formDegree) {
      toast.error('Selecciona un tramo o grado antes de guardar.');
      return;
    }
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const pushToAll = submitter?.value === 'push';
    const statusToSave = pushToAll && formStatus === 'borrador' ? 'aprobada' : formStatus;
    try {
      const savedMinute = await minuteService.saveMinute(
        {
          id: editingMinute ? editingMinute.id : undefined,
          number: manualNumber,
          formatNumber: manualCode,
          year: formYear,
          documentType: formDocumentType,
          title: formTitle.trim(),
          description: formDescription.trim(),
          meetingDate: formMeetingDate,
          degree: formDegree,
          visibilityMode: formVisibilityMode,
          allowedRoleIds: formVisibilityMode === 'roles' ? formAllowedRoleIds : [],
          segmentId: formSegmentId || undefined,
          status: statusToSave,
          eventId: formEventId || undefined,
          eventTitle: formEventTitle || undefined,
          notes: formNotes.trim(),
          // Mantener el PDF existente al editar si no se selecciona uno nuevo.
          pdfUrl: editingMinute?.pdfUrl,
          pdfFileName: editingMinute?.pdfFileName,
          pdfFileSize: editingMinute?.pdfFileSize,
        },
        { id: user?.id, email: user?.email, name: user?.displayName }
      );

      if (formPdfFile) {
        await minuteService.uploadPdf(savedMinute.id, formPdfFile);
      }

      const shouldNotify = pushToAll || (savedMinute.status !== 'borrador' && (!editingMinute || editingMinute.status === 'borrador'));
      let pushSent = false;
      if (shouldNotify) {
        try {
          await pushNotificationService.notifyNewMinute(savedMinute.title, savedMinute.formatNumber, savedMinute.degree);
          pushSent = true;
        } catch (notificationError) {
          console.warn('El acta se guardó, pero no se pudo enviar la notificación push:', notificationError);
        }
      }

      toast.success(
        pushToAll && pushSent
          ? 'Acta guardada y notificación push enviada'
          : editingMinute
            ? 'Acta actualizada'
            : 'Acta guardada con el número indicado por Secretaría'
      );
      setShowMinuteModal(false);
      loadData();
    } catch (error) {
      const databaseError = error as { code?: string; message?: string; details?: string; status?: number };
      const message = `${databaseError.message || ''} ${databaseError.details || ''}`.toLowerCase();
      const isDuplicateNumber = databaseError.code === '23505'
        || databaseError.status === 409
        || message.includes('duplicate')
        || message.includes('unique');

      toast.error(isDuplicateNumber
        ? 'Ese número de documento ya existe. Usa otro correlativo, por ejemplo 12-1 o 12-2.'
        : 'Error al guardar acta');
    }
  };

  const handleAddCorrection = async () => {
    if (!selectedMinute || !newComment.trim()) return;
    try {
      const corr = await minuteService.addCorrection(
        selectedMinute.id,
        newComment.trim(),
        { id: user?.id, email: user?.email, name: user?.displayName }
      );
      toast.success('Observación registrada en el acta');
      try {
        await pushNotificationService.notifyMinuteCorrection(
          selectedMinute.title,
          selectedMinute.formatNumber,
          corr.authorName,
          corr.comment,
        );
      } catch (notificationError) {
        console.warn('El comentario se guardó, pero no se pudo enviar la notificación push:', notificationError);
      }
      setNewComment('');
      // Actualizar detalle
      setSelectedMinute({
        ...selectedMinute,
        corrections: [...(selectedMinute.corrections || []), corr],
      });
      loadData();
    } catch {
      toast.error('Error al agregar observación');
    }
  };

  const handleUpdateCorrection = async (correctionId: string) => {
    if (!selectedMinute || !editingCorrectionText.trim()) return;
    try {
      await minuteService.updateCorrection(correctionId, editingCorrectionText);
      setSelectedMinute({
        ...selectedMinute,
        corrections: (selectedMinute.corrections || []).map((correction) => (
          correction.id === correctionId
            ? { ...correction, comment: editingCorrectionText.trim(), editedAt: new Date().toISOString() }
            : correction
        )),
      });
      setEditingCorrectionId(null);
      setEditingCorrectionText('');
      toast.success('Comentario actualizado.');
    } catch {
      toast.error('No se pudo actualizar el comentario.');
    }
  };

  const handleDeleteCorrection = async (correctionId: string) => {
    if (!selectedMinute) return;
    const confirmed = await showConfirm({
      title: 'Eliminar comentario',
      message: '¿Deseas eliminar tu comentario? Esta acción no se puede deshacer.',
      type: 'warning',
      confirmText: 'Eliminar',
      cancelText: 'Cancelar',
    });
    if (!confirmed) return;
    try {
      await minuteService.deleteCorrection(correctionId);
      setSelectedMinute({
        ...selectedMinute,
        corrections: (selectedMinute.corrections || []).map((correction) => (
          correction.id === correctionId ? { ...correction, deletedAt: new Date().toISOString() } : correction
        )),
      });
      toast.success('Comentario eliminado.');
    } catch {
      toast.error('No se pudo eliminar el comentario.');
    }
  };

  const handleStatusChange = async (min: Minute, newStatus: MinuteStatus) => {
    if (newStatus === 'aprobada' && min.status !== 'aprobada') {
      setApprovalMinute(min);
      setApprovalEventId('');
      return;
    }
    try {
      await minuteService.updateMinuteStatus(min.id, newStatus);
      if (min.status === 'borrador' && newStatus !== 'borrador') {
        try {
          await pushNotificationService.notifyNewMinute(min.title, min.formatNumber, min.degree);
        } catch (notificationError) {
          console.warn('El acta se actualizó, pero no se pudo enviar la notificación push:', notificationError);
        }
      }
      toast.success(`Acta actualizada a estado: ${newStatus}`);
      if (selectedMinute?.id === min.id) {
        setSelectedMinute({ ...selectedMinute, status: newStatus });
      }
      loadData();
    } catch {
      toast.error('Error al cambiar estado');
    }
  };

  const approvalTenidaOptions: AppleSelectOption<string>[] = useMemo(() => (
    [...events]
      .filter((event) => event.eventCategory === 'tenida')
      .sort((a, b) => b.startDate.localeCompare(a.startDate))
      .map((event) => ({
        value: event.id,
        label: event.title,
        description: formatDateSpanish(event.startDate),
        icon: <AppleEmoji name="temple" size={16} />,
      }))
  ), [events]);

  const handleConfirmApproval = async () => {
    if (!approvalMinute || !approvalEventId) {
      toast.error('Selecciona la tenida en la que fue aprobada el acta.');
      return;
    }
    const approvalEvent = events.find((event) => event.id === approvalEventId);
    if (!approvalEvent) {
      toast.error('No se encontró la tenida seleccionada.');
      return;
    }
    setIsApprovingMinute(true);
    try {
      await minuteService.approveMinute(approvalMinute.id, approvalEvent.id);
      const approvedMinute = {
        ...approvalMinute,
        status: 'aprobada' as const,
        approvalEventId: approvalEvent.id,
        approvalEventTitle: approvalEvent.title,
        approvalEventDate: approvalEvent.startDate,
      };
      setMinutes((current) => current.map((minute) => minute.id === approvedMinute.id ? approvedMinute : minute));
      if (selectedMinute?.id === approvedMinute.id) setSelectedMinute(approvedMinute);
      setApprovalMinute(null);
      setApprovalEventId('');
      try {
        await pushNotificationService.notifyNewMinute(approvedMinute.title, approvedMinute.formatNumber, approvedMinute.degree);
      } catch (notificationError) {
        console.warn('El acta se aprobó, pero no se pudo enviar la notificación push:', notificationError);
      }
      toast.success('Acta aprobada y asociada a la tenida indicada.');
      void loadData();
    } catch {
      toast.error('No se pudo aprobar el acta.');
    } finally {
      setIsApprovingMinute(false);
    }
  };

  const handleNotifyMinute = async (min: Minute) => {
    try {
      const result = await pushNotificationService.notifyNewMinute(min.title, min.formatNumber, min.degree);
      toast.success(result.sent > 0 ? 'Notificación push enviada' : 'No hay dispositivos push registrados para recibirla');
    } catch {
      toast.error('No se pudo enviar la notificación push');
    }
  };

  const handleDeleteMinute = async (minuteId: string, formatNumber: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const confirmed = await showConfirm({
      title: 'Eliminar Acta de Tenida',
      message: `¿Confirmas que deseas eliminar el acta No. ${formatNumber}? Esta acción retirará el acta del libro.`,
      confirmText: 'Eliminar Acta',
      cancelText: 'Cancelar',
      type: 'warning',
    });
    if (!confirmed) return;

    try {
      await minuteService.deleteMinute(minuteId, { id: user?.id, email: user?.email });
      toast.success('Acta eliminada exitosamente');
      if (selectedMinute?.id === minuteId) {
        setSelectedMinute(null);
      }
      loadData();
    } catch {
      toast.error('Error al eliminar el acta');
    }
  };

  const generateMinuteEmailBody = (minute: Minute): string => {
    const minuteText = minute.description.trim();
    const notes = minute.notes?.trim() ? `\n\nNotas de Secretaría:\n${minute.notes.trim()}` : '';

    return `Estimados Hermanos:

Por este medio les remito adjunta el acta ${minute.formatNumber} de la reunión del ${formatDateSpanish(minute.meetingDate)} en ${minute.degree} grado.

Agradecemos nos hagan llegar sus comentarios y ajustes.

El acta deberá ser sometida a aprobación en la siguiente tenida.

Se adjunta el PDF del acta.

${minuteText}${notes}`;
  };

  const generateDraftMinuteEmailBody = (): string => {
    const dateLabel = formatDateSpanish(formMeetingDate);
    const notes = formNotes.trim() ? `\n\nNotas de Secretaría:\n${formNotes.trim()}` : '';

    return `Estimados Hermanos:

Por este medio les remito adjunta el acta de la reunión del ${dateLabel} en ${formDegree} grado.

Agradecemos nos hagan llegar sus comentarios y ajustes.

El acta deberá ser sometida a aprobación en la siguiente tenida.

Se adjunta el PDF del acta.

${formDescription.trim()}${notes}`;
  };

  return (
    <div className="space-y-4 sm:space-y-6 px-4 pt-2.5 pb-6 sm:py-6 md:px-8 max-w-7xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
        <PageHeader
          title="Comunicaciones"
          subtitle="Actas, resoluciones y acuerdos oficiales de la Logia"
        />

        {canManageMinutes && (
          <button
            onClick={handleNewMinute}
            className="w-full sm:w-auto flex flex-row min-h-[40px] items-center justify-center gap-2 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground shadow-sm hover:bg-primary-pressed transition-colors cursor-pointer active:scale-95 shrink-0 whitespace-nowrap flex-nowrap"
          >
            <Plus className="h-4 w-4 shrink-0" />
            <span className="whitespace-nowrap">Redactar documento</span>
          </button>
        )}
      </div>

      {loadError && <ErrorState description={loadError} onRetry={() => void loadData()} />}

      {/* Búsqueda y Filtros de Estado */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-muted" />
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar por número (01-2026), año o asunto..."
            className="w-full min-h-[42px] rounded-xl border border-border bg-surface pl-10 pr-3 text-xs text-ink outline-none focus:border-primary shadow-xs"
          />
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 max-w-full no-scrollbar">
          {(['all', 'borrador', 'circulada', 'aprobada'] as const).map((st) => (
            <button
              key={st}
              onClick={() => setStatusFilter(st)}
              className={`rounded-xl border px-3 py-1.5 text-xs font-semibold capitalize transition-all min-h-[38px] whitespace-nowrap cursor-pointer shrink-0 ${
                statusFilter === st
                  ? 'bg-primary text-primary-foreground border-primary shadow-xs'
                  : 'border-border bg-surface text-ink-secondary hover:bg-surface-container'
              }`}
            >
              {st === 'all' ? 'Todas' : st}
            </button>
          ))}
        </div>
      </div>

      {/* Lista de Actas */}
      <div className="rounded-xl border border-border bg-surface shadow-card overflow-hidden">
        <div className="divide-y divide-border">
          {visibleMinutes.length === 0 ? (
            <div className="p-8 text-center text-xs text-ink-muted">
              No se encontraron actas autorizadas para tu grado o con los filtros seleccionados.
            </div>
          ) : (
            paginatedMinutes.map((m) => (
              <div
                key={m.id}
                onClick={() => handleOpenDetail(m)}
                className="flex flex-col sm:flex-row sm:items-center justify-between p-4 sm:p-5 hover:bg-surface-container-low/60 cursor-pointer transition-colors gap-3"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-primary bg-primary/10 px-2 py-0.5 rounded">
                      Documento No. {m.formatNumber}
                    </span>
                    <span className="text-xs text-ink-muted">• {m.documentType && m.documentType !== 'tenida' ? 'Fecha' : 'Tenida del'} {formatDateSpanish(m.meetingDate)}</span>
                    <span className="rounded bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary uppercase">
                      {documentTypeLabels[m.documentType || 'tenida']}
                    </span>
                    <span className="rounded bg-surface-container px-2 py-0.5 text-[10px] font-semibold text-ink-secondary uppercase">
                      {m.degree}
                    </span>
                    {m.eventTitle && (
                      <span className="inline-flex items-center gap-1 rounded bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                        <CalendarDays className="h-3 w-3" />
                        <span className="truncate max-w-[200px]">{m.eventTitle}</span>
                      </span>
                    )}
                  </div>
                  <h4 className="font-serif text-base font-bold text-ink">{m.title}</h4>
                  <p className="text-xs text-ink-secondary line-clamp-2">{m.description}</p>
                </div>

                <div className="flex sm:flex-col items-center sm:items-end justify-between sm:justify-center gap-2">
                  <span
                    className={`rounded-full px-2.5 py-1 text-[11px] font-semibold uppercase ${
                      m.status === 'circulada'
                        ? 'bg-amber-500/15 text-amber-700'
                        : m.status === 'aprobada'
                        ? 'bg-info/15 text-info'
                        : 'bg-surface-container text-ink-secondary'
                    }`}
                  >
                    {m.status}
                  </span>

                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleOpenDetail(m);
                      }}
                      className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-primary/20 bg-primary/5 px-2.5 text-xs font-semibold text-primary transition-colors hover:border-primary/40 hover:bg-primary/10 cursor-pointer"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>Ver documento</span>
                    </button>
                    {canManageMinutes && m.status === 'borrador' && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleEditMinute(m);
                        }}
                        className="inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-primary px-2.5 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary-pressed cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        <span>Editar</span>
                      </button>
                    )}
                    {canManageMinutes && (
                      <button
                        type="button"
                        onClick={(e) => handleDeleteMinute(m.id, m.formatNumber, e)}
                        className="p-1 rounded-lg text-ink-muted hover:text-destructive hover:bg-destructive/10 transition-colors cursor-pointer"
                        title="Eliminar acta"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {visibleMinutes.length > 0 && (
        <div className="flex flex-col gap-2 rounded-xl border border-border bg-surface px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-ink-muted">
            Mostrando {((minutesPage - 1) * MINUTES_PAGE_SIZE) + 1}–{Math.min(minutesPage * MINUTES_PAGE_SIZE, visibleMinutes.length)} de {visibleMinutes.length} documentos
          </p>
          <div className="flex items-center justify-between gap-2 sm:justify-end">
            <button
              type="button"
              onClick={() => setMinutesPage((page) => Math.max(1, page - 1))}
              disabled={minutesPage === 1}
              className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border px-3 text-xs font-semibold text-ink-secondary transition-colors hover:bg-surface-container disabled:cursor-not-allowed disabled:opacity-40"
              aria-label="Página anterior"
            >
              <ChevronLeft className="h-4 w-4" />
              Anterior
            </button>
            <span className="min-w-20 text-center text-xs font-semibold text-ink-secondary">
              Página {minutesPage} de {totalMinutesPages}
            </span>
            <button
              type="button"
              onClick={() => setMinutesPage((page) => Math.min(totalMinutesPages, page + 1))}
              disabled={minutesPage === totalMinutesPages}
              className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border px-3 text-xs font-semibold text-ink-secondary transition-colors hover:bg-surface-container disabled:cursor-not-allowed disabled:opacity-40"
              aria-label="Página siguiente"
            >
              Siguiente
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Modal Detalle de Acta */}
      <Modal
        isOpen={Boolean(selectedMinute)}
        onClose={() => setSelectedMinute(null)}
        title={selectedMinute ? `${documentTypeLabels[selectedMinute.documentType || 'tenida']} No. ${selectedMinute.formatNumber}` : ''}
        subtitle={selectedMinute ? `${selectedMinute.title} • Fecha: ${selectedMinute.meetingDate} (Grado: ${selectedMinute.degree})` : ''}
        maxWidth="xl"
      >
        {selectedMinute && (
          <div className="space-y-4">
            {selectedMinute.eventTitle && (
              <div className="rounded-xl border border-primary/20 bg-primary/5 p-3 flex items-center gap-2.5 text-xs">
                <CalendarDays className="h-4 w-4 text-primary shrink-0" />
                <div>
                  <span className="text-ink-muted text-[11px] block">Tenida / Convocatoria Asociada:</span>
                  <span className="font-semibold text-ink">{selectedMinute.eventTitle}</span>
                </div>
              </div>
            )}

            {selectedMinute.approvalEventTitle && (
              <div className="rounded-xl border border-info/20 bg-info/5 p-3 text-xs">
                <span className="text-ink-muted text-[11px] block">Aprobada en:</span>
                <span className="font-semibold text-ink">{selectedMinute.approvalEventTitle}</span>
                {selectedMinute.approvalEventDate && (
                  <span className="ml-1 text-ink-secondary">({formatDateSpanish(selectedMinute.approvalEventDate)})</span>
                )}
              </div>
            )}

            {(selectedMinute.description || selectedMinute.notes) && (
              <div className="rounded-lg bg-surface-container-low p-4 text-xs text-ink leading-relaxed space-y-3 font-serif">
                {selectedMinute.description && (
                  <p className="whitespace-pre-line">{selectedMinute.description}</p>
                )}
                {selectedMinute.notes && (
                  <div className="border-t border-border pt-2 text-[11px] text-ink-muted italic">
                    Notas de Secretaría: {selectedMinute.notes}
                  </div>
                )}
              </div>
            )}

            {/* Visor PDF */}
            <div className="rounded-lg border border-border p-3 space-y-3 text-xs">
              <div className="flex min-w-0 items-start gap-2">
                <Paperclip className="h-4 w-4 text-primary" />
                <span className="min-w-0 flex-1 font-medium leading-snug text-ink break-words [overflow-wrap:anywhere]">
                  {selectedMinute.pdfUrl ? (selectedMinute.pdfFileName || `Acta_${selectedMinute.formatNumber}.pdf`) : 'No hay PDF adjunto'}
                </span>
              </div>
              {selectedMinute.pdfUrl && (
                isLoadingPdf ? (
                  <p className="py-8 text-center text-ink-muted">Cargando visor del PDF…</p>
                ) : pdfViewerUrl ? (
                  <div className="space-y-3">
                    <div className="min-w-0 max-w-full overflow-hidden rounded-xl border border-border bg-white">
                      <PdfPageViewer
                        url={pdfViewerUrl}
                        title={`Visor del acta ${selectedMinute.formatNumber}`}
                      />
                    </div>
                    <div className="flex flex-wrap justify-center gap-2">
                      <a
                        href={pdfViewerUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-primary-pressed transition-colors"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Abrir PDF
                      </a>
                      <a
                        href={pdfViewerUrl}
                        download={selectedMinute.pdfFileName || `Acta_${selectedMinute.formatNumber}.pdf`}
                        className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-primary/30 bg-surface px-4 text-xs font-semibold text-primary hover:bg-primary/10 transition-colors"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Descargar PDF
                      </a>
                    </div>
                  </div>
                ) : pdfViewerUrl ? (
                  <p className="py-4 text-center text-destructive">No se pudo preparar el visor interno del PDF.</p>
                ) : (
                  <p className="py-4 text-center text-destructive">No se pudo cargar el visor.</p>
                )
              )}
            </div>

            {/* Observaciones y Correcciones */}
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-ink flex items-center gap-1.5">
                <MessageSquare className="h-3.5 w-3.5 text-gold" /> Observaciones y correcciones del Taller
              </h4>
              <div className="space-y-1.5 max-h-32 overflow-y-auto">
                {(!selectedMinute.corrections || selectedMinute.corrections.length === 0) ? (
                  <p className="text-[11px] text-ink-muted italic">Sin observaciones registradas.</p>
                ) : (
                  selectedMinute.corrections
                    .filter((corr) => canManageMinutes || !corr.deletedAt)
                    .map((corr) => (
                    <div key={corr.id} className="rounded bg-surface-container p-2 text-xs">
                      {editingCorrectionId === corr.id && !corr.deletedAt ? (
                        <div className="space-y-2">
                          <textarea
                            value={editingCorrectionText}
                            onChange={(event) => setEditingCorrectionText(event.target.value)}
                            rows={3}
                            className="w-full resize-y rounded-lg border border-border bg-surface px-2.5 py-2 text-xs text-ink outline-none focus:border-primary"
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingCorrectionId(null);
                                setEditingCorrectionText('');
                              }}
                              className="rounded-lg border border-border px-2.5 py-1 text-[11px] font-semibold text-ink-secondary"
                            >
                              Cancelar
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleUpdateCorrection(corr.id)}
                              disabled={!editingCorrectionText.trim()}
                              className="rounded-lg bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-foreground disabled:opacity-50"
                            >
                              Guardar
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <span className="font-semibold text-ink">{corr.authorName}: </span>
                            <span className="text-ink-secondary">{corr.comment}</span>
                          </div>
                          {corr.deletedAt ? (
                            <span className="rounded bg-destructive/10 px-2 py-1 text-[10px] font-semibold text-destructive">Comentario eliminado</span>
                          ) : (
                            <div className="flex items-center gap-2">
                              {canManageMinutes && corr.editedAt && (
                                <span className="rounded bg-amber-500/10 px-2 py-1 text-[10px] font-semibold text-amber-700">Editado</span>
                              )}
                              {user?.id === corr.authorId && (
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingCorrectionId(corr.id);
                                  setEditingCorrectionText(corr.comment);
                                }}
                                className="rounded p-1 text-ink-muted hover:bg-surface hover:text-primary"
                                title="Editar mi comentario"
                                aria-label="Editar mi comentario"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteCorrection(corr.id)}
                                className="rounded p-1 text-ink-muted hover:bg-destructive/10 hover:text-destructive"
                                title="Eliminar mi comentario"
                                aria-label="Eliminar mi comentario"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                    ))
                )}
              </div>

              {/* Agregar corrección */}
              <div className="flex gap-2 pt-1">
                <input
                  value={newComment}
                  onChange={(e) => setNewComment(e.target.value)}
                  placeholder="Escribir observación al trazado..."
                  className="flex-1 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-ink outline-none focus:border-primary"
                />
                <button
                  type="button"
                  onClick={handleAddCorrection}
                  className="rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary-pressed"
                >
                  Enviar
                </button>
              </div>
            </div>

            {/* Cambios de estado (Dignatarios / Administradores) */}
            {/* Acciones de Estado y Gestión */}
            <div className="border-t border-border pt-3 flex flex-wrap items-center justify-between gap-2">
              {canManageMinutes && (
                <button
                  type="button"
                  onClick={() => handleDeleteMinute(selectedMinute.id, selectedMinute.formatNumber)}
                  className="rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-1.5 text-xs font-semibold text-destructive hover:bg-destructive/15 transition-colors flex items-center gap-1.5 cursor-pointer active:scale-95"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Eliminar Acta</span>
                </button>
              )}

              {canManageMinutes && selectedMinute.status === 'borrador' && (
                <button
                  type="button"
                  onClick={() => handleEditMinute(selectedMinute)}
                  className="rounded-xl bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary-pressed transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Editar borrador
                </button>
              )}

              {canManageMinutes && (
                <a
                  href={convocationService.generateMailtoUrl(
                    `Acta ${selectedMinute.formatNumber} - ${selectedMinute.title}`,
                    generateMinuteEmailBody(selectedMinute),
                    members.filter((m) => m.isActive).map((m) => m.email)
                  )}
                  onClick={(event) => {
                    event.preventDefault();
                    window.location.assign(convocationService.generateMailtoUrl(
                      `Acta ${selectedMinute.formatNumber} - ${selectedMinute.title}`,
                      generateMinuteEmailBody(selectedMinute),
                      members.filter((m) => m.isActive).map((m) => m.email)
                    ));
                  }}
                  className="rounded-xl border border-info/30 bg-info/10 px-3 py-1.5 text-xs font-semibold text-info hover:bg-info/20 transition-colors flex items-center gap-1.5"
                >
                  <Mail className="h-3.5 w-3.5" />
                  Enviar por correo
                </a>
              )}

              {(canApproveMinutes || canManageMinutes) && (
                <div className="flex items-center gap-2 ml-auto">
                  <span className="text-xs text-ink-secondary">Acciones:</span>
                  <div className="flex flex-wrap justify-end gap-2">
                    {canManageMinutes && (
                      <button
                        type="button"
                        onClick={() => handleNotifyMinute(selectedMinute)}
                        className="rounded-xl border border-primary/30 bg-primary/5 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/10 transition-colors flex items-center gap-1.5"
                      >
                        <Bell className="h-3.5 w-3.5" />
                        Push a todos
                      </button>
                    )}
                    {canApproveMinutes && (
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-ink-secondary">Estado:</span>
                        <AppleSelect<MinuteStatus>
                          value={selectedMinute.status}
                          onChange={(status) => void handleStatusChange(selectedMinute, status)}
                          options={[
                            { value: 'borrador', label: 'Borrador' },
                            { value: 'circulada', label: 'Circulada' },
                            { value: 'aprobada', label: 'Aprobada' },
                          ]}
                          className="w-40"
                        />
                      </div>
                    )}
                    {canApproveMinutes && (
                      <>
                    {selectedMinute.status === 'borrador' && (
                      <button
                        type="button"
                        onClick={() => handleStatusChange(selectedMinute, 'circulada')}
                        className="rounded bg-amber-500/20 px-3 py-1 text-xs font-semibold text-amber-700 hover:bg-amber-500/30"
                      >
                        Circular comunicación
                      </button>
                    )}
                    {selectedMinute.status === 'circulada' && (
                      <button
                        type="button"
                        onClick={() => handleStatusChange(selectedMinute, 'aprobada')}
                        className="rounded bg-info/20 px-3 py-1 text-xs font-semibold text-info hover:bg-info/30"
                      >
                        Aprobar comunicación
                      </button>
                    )}
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      <Modal
        isOpen={Boolean(approvalMinute)}
        onClose={() => {
          if (!isApprovingMinute) {
            setApprovalMinute(null);
            setApprovalEventId('');
          }
        }}
        title="¿En qué tenida fue aprobada?"
        subtitle={approvalMinute ? `Acta No. ${approvalMinute.formatNumber}` : undefined}
        maxWidth="sm"
        footer={(
          <>
            <button
              type="button"
              onClick={() => {
                setApprovalMinute(null);
                setApprovalEventId('');
              }}
              disabled={isApprovingMinute}
              className="rounded-xl border border-border px-4 py-2 text-xs font-semibold text-ink-secondary hover:bg-surface-container disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => void handleConfirmApproval()}
              disabled={isApprovingMinute || !approvalEventId}
              className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-pressed disabled:opacity-50"
            >
              {isApprovingMinute ? 'Guardando…' : 'Aprobar acta'}
            </button>
          </>
        )}
      >
        <div className="space-y-3">
          <p className="text-sm text-ink-secondary">
            Selecciona la tenida en la que el Taller aprobó esta acta. Esta información quedará guardada en el registro.
          </p>
          <AppleSelect<string>
            label="Tenida de aprobación"
            value={approvalEventId}
            onChange={setApprovalEventId}
            options={approvalTenidaOptions}
            placeholder="Seleccionar tenida…"
          />
          {approvalTenidaOptions.length === 0 && (
            <p className="text-xs text-destructive">No hay tenidas registradas para seleccionar.</p>
          )}
        </div>
      </Modal>

      {/* Modal Redactar Nueva Acta o Resolución */}
      <Modal
        isOpen={showMinuteModal}
        onClose={() => setShowMinuteModal(false)}
        title="Redactar Acta o Resolución"
        maxWidth="lg"
      >
        <form onSubmit={handleSaveMinute} noValidate className="space-y-4">
          <AppleSelect<MinuteDocumentType>
            label="Tipo de documento"
            value={formDocumentType}
            onChange={handleSelectDocumentType}
            options={documentTypeOptions}
          />

          {/* Selector de reunión agendada */}
          {formDocumentType === 'tenida' && <AppleSelect<string>
            label="Reunión agendada / Convocatoria asociada"
            value={formEventId}
            onChange={handleSelectMeeting}
            options={meetingOptions}
            searchable={true}
          />}

          <AppleInput
            label="Número correlativo del documento *"
            type="text"
            inputMode="text"
            required
            value={formNumber}
            onChange={(event) => setFormNumber(event.target.value)}
            placeholder="Ej. 12 o 12-1"
          />
          <p className="-mt-2 text-[11px] text-ink-muted">
            Secretaría puede usar subnúmeros cuando una tenida tenga varios documentos: 12-1, 12-2, 12-3.
          </p>

          {formDocumentType !== 'tenida' && (
            <AppleInput
              label="Fecha de la resolución *"
              type="date"
              required
              value={formMeetingDate}
              onChange={(event) => setFormMeetingDate(event.target.value)}
            />
          )}

          {(() => {
            const selectedEvent = events.find((event) => event.id === formEventId);
            const eventSegments = selectedEvent?.degreeSegments || [];
            const degreeSelectionOptions: AppleSelectOption<MasonicDegree | ''>[] = formDocumentType === 'tenida' && eventSegments.length > 0
              ? eventSegments.map((segment) => ({
                value: segment.degree,
                label: segment.degree === 'aprendiz' ? 'Primer grado — Aprendiz' : segment.degree === 'companero' ? 'Segundo grado — Compañero' : 'Tercer grado — Maestro',
                description: `Acta correspondiente al tramo ${segment.sequence} de la misma tenida`,
              }))
              : degreeOptions;
            return (
              <AppleSelect<MasonicDegree | ''>
                label="Tramo / grado del acta"
                value={formDegree}
                placeholder="Seleccionar grado..."
                onChange={(degree) => {
                  setFormVisibilityMode('degree');
                  setFormAllowedRoleIds([]);
                  setShowRolePicker(false);
                  setFormDegree(degree);
                  const segment = eventSegments.find((item) => item.degree === degree);
                  setFormSegmentId(segment?.id || '');
                }}
                options={degreeSelectionOptions}
              />
            );
          })()}

          <div className="rounded-xl border border-border bg-surface-container-low px-3 py-2">
            <button
              type="button"
              onClick={() => {
                setFormVisibilityMode('roles');
                setShowRolePicker((open) => !open);
              }}
              className="flex w-full items-center justify-between text-left text-xs font-semibold uppercase tracking-wide text-ink-muted disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span>Roles autorizados (alternativa al grado)</span>
              <span className="normal-case tracking-normal text-primary">
                {formAllowedRoleIds.length ? `${formAllowedRoleIds.length} seleccionado(s)` : 'Seleccionar'}
              </span>
            </button>
            {showRolePicker && (
              <>
                <p className="mt-1 text-[10px] text-ink-muted">Selecciona uno o varios roles. Esta modalidad reemplaza el grado.</p>
                <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                  {institutionalRoles.filter((role) => role.id !== 'adm').map((role) => {
                    const checked = formAllowedRoleIds.includes(role.id);
                    return (
                      <label key={role.id} className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-background px-2 py-1.5 text-xs text-ink hover:border-primary/50">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            setFormVisibilityMode('roles');
                            setFormAllowedRoleIds((current) => checked ? current.filter((id) => id !== role.id) : [...current, role.id]);
                          }}
                          className="h-3.5 w-3.5 accent-primary"
                        />
                        <span className="truncate">{role.name}</span>
                      </label>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setFormVisibilityMode('degree');
                    setFormAllowedRoleIds([]);
                    setShowRolePicker(false);
                  }}
                  className="mt-2 text-[10px] font-semibold text-primary hover:underline"
                >
                  Volver a seleccionar por grado
                </button>
              </>
            )}
          </div>

          {formDocumentType === 'tenida' && (
            <div className="rounded-lg border border-border bg-surface-container-low px-3 py-2.5 text-xs text-ink-secondary">
              {formEventId ? (
                <>
                  <span className="font-semibold text-ink">Reunión y fecha tomadas del calendario:</span>{' '}
                  {formatDateSpanish(formMeetingDate)}{formDegree ? ` · ${formDegree}` : ' · selecciona el tramo o grado'}
                </>
              ) : (
                <span>Selecciona una reunión agendada para asociar esta acta. Si es un acta independiente, se utilizará la fecha actual.</span>
              )}
            </div>
          )}

          <AppleInput
            label="Asunto o Título del Documento *"
            required
            value={formTitle}
            onChange={(e) => setFormTitle(e.target.value)}
            placeholder="Ej. Resolución de duelo por el Q.·. H.·. ..."
          />

          <AppleTextarea
            label="Cuerpo del Acta o Resolución *"
            required
            rows={6}
            value={formDescription}
            onChange={(e) => setFormDescription(e.target.value)}
            placeholder="A la Gloria del Gran Arquitecto del Universo... En el Oriente de Panamá, reunidos los hermanos en el Templo..."
          />

          <div className="rounded-xl border border-dashed border-primary/30 bg-primary/5 p-3">
            <label htmlFor="minute-pdf" className="flex items-center gap-2 text-xs font-semibold text-ink">
              <Paperclip className="h-4 w-4 text-primary" /> PDF del acta
            </label>
            <p className="mt-1 text-[11px] text-ink-muted">Sube el documento PDF para que los miembros autorizados lo vean dentro del sistema. Máximo 15 MB.</p>
            <input
              id="minute-pdf"
              type="file"
              accept="application/pdf,.pdf"
              onChange={(event) => {
                const file = event.target.files?.[0] || null;
                if (file) {
                  const validation = minuteService.validatePdfFile(file);
                  if (!validation.valid) {
                    toast.error(validation.error);
                    event.currentTarget.value = '';
                    setFormPdfFile(null);
                    return;
                  }
                }
                setFormPdfFile(file);
              }}
              className="mt-2 block w-full text-xs text-ink-secondary file:mr-3 file:rounded-lg file:border-0 file:bg-primary file:px-3 file:py-2 file:text-xs file:font-semibold file:text-primary-foreground hover:file:bg-primary-pressed"
            />
            {formPdfFile && <p className="mt-2 text-[11px] font-medium text-success">PDF seleccionado: {formPdfFile.name}</p>}
          </div>

          <div className="flex flex-wrap justify-end gap-2.5 pt-3 border-t border-border">
            {canManageMinutes && (
              <a
                href={convocationService.generateMailtoUrl(
                  `Acta${editingMinute?.formatNumber ? ` ${editingMinute.formatNumber}` : ''} - ${formTitle || 'Reunión'}`,
                  generateDraftMinuteEmailBody(),
                  members.filter((m) => m.isActive).map((m) => m.email)
                )}
                onClick={(event) => {
                  event.preventDefault();
                  window.location.assign(convocationService.generateMailtoUrl(
                    `Acta${editingMinute?.formatNumber ? ` ${editingMinute.formatNumber}` : ''} - ${formTitle || 'Reunión'}`,
                    generateDraftMinuteEmailBody(),
                    members.filter((m) => m.isActive).map((m) => m.email)
                  ));
                }}
                className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-info/30 bg-info/10 px-4 text-xs font-semibold text-info hover:bg-info/20 transition-colors"
              >
                <Mail className="h-3.5 w-3.5" />
                Correo
              </a>
            )}
            {canManageMinutes && (
              <button
                type="submit"
                value="push"
                className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-primary/30 bg-primary/5 px-4 text-xs font-semibold text-primary hover:bg-primary/10 transition-colors"
              >
                <Bell className="h-3.5 w-3.5" />
                Push a todos
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowMinuteModal(false)}
              className="min-h-[44px] px-5 rounded-xl border border-border text-xs font-semibold text-ink-secondary hover:bg-surface-container transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              value="save"
              className="min-h-[44px] px-6 rounded-xl bg-primary text-xs font-semibold text-primary-foreground hover:bg-primary-pressed shadow-sm transition-all"
            >
              Guardar Trazado
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
