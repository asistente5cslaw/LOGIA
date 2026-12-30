import { useState, useEffect, useMemo } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { eventService } from '@/services/eventService';
import { googleCalendarService } from '@/services/googleCalendarService';
import { memberService } from '@/services/memberService';
import { convocationService } from '@/services/convocationService';
import { getBodyById, masonicBodies } from '@/data/bodiesData';
import { PageHeader } from '@/components/shared/PageHeader';
import type { LodgeEvent, MasonicBodyId, EventStatus, EventCategory, Member, InstitutionalRoleCode, MasonicDegree } from '@/types';
import { institutionalRoles } from '@/data/rolesData';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Plus,
  Clock,
  MapPin,
  AlertTriangle,
  Send,
  Copy,
  Check,
  Share2,
  Mail,
  FileText,
  FileEdit,
  Trash2,
  CalendarClock,
  CalendarPlus,
} from 'lucide-react';
import { AppleEmoji } from '@/components/shared/AppleEmoji';
import { AppleSelect, type AppleSelectOption } from '@/components/shared/AppleSelect';
import { AppleDatePicker } from '@/components/shared/AppleDatePicker';
import { AppleTimePicker } from '@/components/shared/AppleTimePicker';
import { AppleInput, AppleTextarea } from '@/components/shared/AppleInput';
import { GoogleMapsLocationPicker } from '@/components/shared/GoogleMapsLocationPicker';
import { formatPushDateTime, pushNotificationService } from '@/services/pushNotificationService';
import { officialVisitService } from '@/services/officialVisitService';
import { useAppleDialog } from '@/components/shared/AppleDialog';
import { Modal } from '@/components/shared/Modal';
import { cn } from '@/lib/utils';
import { formatDateSpanish, formatTime12, formatTimeRange12, getIsoDateInTimeZone, getTodayIsoDate, normalizeDateOnly } from '@/lib/dateUtils';
import { toast } from 'sonner';

const getConvocationDraftStorageKey = (eventId: string) => `logia:convocation-text:${eventId}`;
import { useRealtimeRefresh } from '@/hooks/useRealtimeRefresh';
import { ErrorState } from '@/components/shared/ErrorState';

const eventStatusOptions: AppleSelectOption<EventStatus>[] = [
  { value: 'programada', label: 'Programada', description: 'Actividad agendada' },
  { value: 'convocada', label: 'Convocada', description: 'Convocatoria difundida' },
  { value: 'celebrada', label: 'Culminada', description: 'Actividad finalizada' },
  { value: 'cancelada', label: 'Cancelada', description: 'Actividad suspendida' },
];

const eventCategoryOptions: AppleSelectOption<EventCategory>[] = [
  { value: 'tenida', label: 'Tenida', description: 'Trabajo ritual de la Logia', icon: <AppleEmoji name="temple" size={16} /> },
  { value: 'reunion_masonica', label: 'Reunión Masónica', description: 'Encuentro masónico no ritual', icon: <AppleEmoji name="handshake" size={16} /> },
  { value: 'reunion_fraternal', label: 'Reunión Fraternal', description: 'Actividad de convivencia fraternal', icon: <AppleEmoji name="members" size={16} /> },
  { value: 'otro', label: 'Otros', description: 'Otra actividad de la Logia', icon: <AppleEmoji name="calendar" size={16} /> },
];

function eventStatusLabel(status: EventStatus): string {
  return status === 'celebrada' ? 'Culminada' : status.charAt(0).toUpperCase() + status.slice(1);
}

function eventKindLabel(event: Pick<LodgeEvent, 'eventCategory'>): string {
  return event.eventCategory === 'tenida' ? 'Tenida' : 'Reunión';
}

function getNextTenidaTitle(events: LodgeEvent[], date: string): string {
  const year = Number(String(date || '').slice(0, 4)) || new Date().getFullYear();
  const tenidaNumbers = events
    .filter((event) => event.eventCategory === 'tenida' && event.status !== 'cancelada')
    .map((event) => {
      const match = event.title.match(/\btenida\s+no\.?\s*(\d+)\s*-\s*(\d{4})\b/i);
      if (!match || Number(match[2]) !== year) return 0;
      return Number(match[1]);
    })
    .filter((number) => Number.isInteger(number) && number > 0);

  const nextNumber = tenidaNumbers.length > 0 ? Math.max(...tenidaNumbers) + 1 : 1;
  return `Tenida No. ${nextNumber} - ${year} | `;
}

function googleCalendarUrl(event: LodgeEvent): string {
  const normalizeDate = (value: string): string => {
    const match = String(value || '').match(/^(\d{4}-\d{2}-\d{2})/);
    return match?.[1] || getTodayIsoDate();
  };
  const dateToGoogleDay = (value: string) => normalizeDate(value).replace(/-/g, '');
  const nextGoogleDay = (value: string) => {
    const next = new Date(`${normalizeDate(value)}T12:00:00-05:00`);
    next.setDate(next.getDate() + 1);
    return Number.isNaN(next.getTime()) ? dateToGoogleDay(value) : getIsoDateInTimeZone(next).replace(/-/g, '');
  };
  const normalizeTime = (value?: string): string | null => {
    const raw = String(value || '').trim().toUpperCase();
    const twelveHour = raw.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/);
    if (twelveHour) {
      let hour = Number(twelveHour[1]);
      const minute = Number(twelveHour[2]);
      if (hour < 1 || hour > 12 || minute > 59) return null;
      if (twelveHour[3] === 'AM' && hour === 12) hour = 0;
      if (twelveHour[3] === 'PM' && hour !== 12) hour += 12;
      return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
    }
    const twentyFourHour = raw.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
    if (!twentyFourHour) return null;
    const hour = Number(twentyFourHour[1]);
    const minute = Number(twentyFourHour[2]);
    return hour <= 23 && minute <= 59
      ? `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
      : null;
  };
  const dateToGoogleDateTime = (date: string, time?: string): string | null => {
    const normalizedTime = normalizeTime(time);
    if (!normalizedTime) return null;
    const parsed = new Date(`${normalizeDate(date)}T${normalizedTime}:00-05:00`);
    return Number.isNaN(parsed.getTime())
      ? null
      : parsed.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  };

  const startDateTime = dateToGoogleDateTime(event.startDate, event.startTime);
  const endDateTime = dateToGoogleDateTime(event.endDate || event.startDate, event.endTime || event.startTime);
  // Si existen horas válidas, priorizarlas aunque un registro antiguo tenga
  // isAllDay marcado incorrectamente. Solo se trata como día completo cuando
  // realmente no hay horas guardadas.
  const isTimedEvent = Boolean(startDateTime && endDateTime);
  const start = isTimedEvent ? startDateTime! : dateToGoogleDay(event.startDate);
  const end = isTimedEvent ? endDateTime! : nextGoogleDay(event.endDate || event.startDate);
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: event.title,
    dates: `${start}/${end}`,
    location: event.location || '',
    details: [
      `Actividad de ${getBodyById(event.bodyId).shortName}`,
      event.notes?.trim(),
      'Logia Unión Fraternal No. 21',
    ].filter(Boolean).join('\n\n'),
  });
  return `https://www.google.com/calendar/render?${params.toString()}`;
}

export function CalendarPage() {
  const { user, hasPermission } = useAuth();
  const { showConfirm } = useAppleDialog();
  const [events, setEvents] = useState<LodgeEvent[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [configuredTempleAddress, setConfiguredTempleAddress] = useState('');
  const [currentDate, setCurrentDate] = useState<Date>(new Date());
  const [selectedDateStr, setSelectedDateStr] = useState<string>(
    getTodayIsoDate()
  );


  // Modales
  const [showEventModal, setShowEventModal] = useState(false);
  const [editingEvent, setEditingEvent] = useState<LodgeEvent | null>(null);
  const [showMobileDayModal, setShowMobileDayModal] = useState(false);
  const [showConflictModal, setShowConflictModal] = useState(false);
  const [pendingCandidate, setPendingCandidate] = useState<LodgeEvent | null>(null);
  const [detectedClashes, setDetectedClashes] = useState<LodgeEvent[]>([]);
  const [alternativeDates, setAlternativeDates] = useState<{ startDate: string; endDate?: string; label: string }[]>([]);
  const [conflictJustification, setConflictJustification] = useState('');
  const [showCancellationModal, setShowCancellationModal] = useState(false);
  const [pendingCancellation, setPendingCancellation] = useState<LodgeEvent | null>(null);
  const [notifyCancellationPush, setNotifyCancellationPush] = useState(true);
  const [notifyCancellationWhatsApp, setNotifyCancellationWhatsApp] = useState(false);
  const [notifyCancellationEmail, setNotifyCancellationEmail] = useState(false);
  const [isSendingCancellationPush, setIsSendingCancellationPush] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Modal de Convocatoria
  const [showConvocationModal, setShowConvocationModal] = useState(false);
  const [showConvocationPdfViewer, setShowConvocationPdfViewer] = useState(false);
  const [convocationEvent, setConvocationEvent] = useState<LodgeEvent | null>(null);
  const [convocationText, setConvocationText] = useState('');
  const [copied, setCopied] = useState(false);
  const [isSendingPush, setIsSendingPush] = useState(false);
  const [convocationPdfFiles, setConvocationPdfFiles] = useState<File[]>([]);
  const [convocationPdfViewerUrl, setConvocationPdfViewerUrl] = useState<string | null>(null);
  const [isLoadingConvocationPdf, setIsLoadingConvocationPdf] = useState(false);
  const [isUploadingConvocationPdf, setIsUploadingConvocationPdf] = useState(false);
  const [isDeletingConvocationPdf, setIsDeletingConvocationPdf] = useState(false);
  const [confirmingConvocationPdfDeletion, setConfirmingConvocationPdfDeletion] = useState(false);
  const [pendingConvocationPdfDeletion, setPendingConvocationPdfDeletion] = useState<{ id: string; path: string } | null>(null);

  // Formulario nuevo evento
  const [formTitle, setFormTitle] = useState('');
  const [formBodyId, setFormBodyId] = useState<MasonicBodyId>('uf21');
  const [formRole, setFormRole] = useState<InstitutionalRoleCode>('apr');
  const [formDegrees, setFormDegrees] = useState<MasonicDegree[]>(['aprendiz']);
  const [formStartDate, setFormStartDate] = useState(selectedDateStr);
  const [formEndDate, setFormEndDate] = useState('');
  const [formStartTime, setFormStartTime] = useState('19:30');
  const [formEndTime, setFormEndTime] = useState('21:30');
  const [formIsAllDay, setFormIsAllDay] = useState(false);
  const [formEventCategory, setFormEventCategory] = useState<EventCategory>('tenida');
  const [formLocation, setFormLocation] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [formStatus, setFormStatus] = useState<EventStatus>('programada');

  const canManageEvents = hasPermission('manage_events');

  const loadData = async () => {
    try {
      try {
        await eventService.syncPastEvents();
      } catch (syncError) {
        // Una migración pendiente no debe impedir abrir el calendario.
        console.warn('No se pudieron actualizar automáticamente las actividades culminadas:', syncError);
      }
      const [evList, memList] = await Promise.all([
        eventService.getAllEvents(),
        memberService.getAllMembers(true),
      ]);
      setEvents(evList);
      setMembers(memList);

      const settings = await officialVisitService.getLodgeSettings();
      const configuredAddress = settings.templeAddress?.trim() || '';
      const isDemoAddress = /gran templo mas[oó]nico,? calle 43 bella vista/i.test(configuredAddress);
      setConfiguredTempleAddress(isDemoAddress ? '' : configuredAddress);
      setLoadError(null);
    } catch (e) {
      console.error(e);
      toast.error('Error al cargar calendario');
      setLoadError('No se pudo cargar el calendario. Revisa tu conexión e inténtalo nuevamente.');
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  useRealtimeRefresh(() => {
    void loadData();
  });

  // El calendario siempre muestra todas las actividades. Los accesos desde
  // las tarjetas del inicio son atajos de navegación, no filtros de datos.
  const filteredEvents = events;

  // Navegación mensual
  const nextMonth = () => {
    setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1));
  };

  const prevMonth = () => {
    setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, 1));
  };

  // Construcción de la matriz mensual
  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();

  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const firstDayIndex = new Date(year, month, 1).getDay(); // 0 = Domingo

  const monthNames = [
    'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
  ];

  // Eventos del día seleccionado
  const selectedDayEvents = useMemo(() => {
    return filteredEvents.filter((ev) => {
      const startDate = normalizeDateOnly(ev.startDate);
      const endDate = normalizeDateOnly(ev.endDate || ev.startDate);
      if (startDate === selectedDateStr) return true;
      if (ev.endDate && selectedDateStr >= startDate && selectedDateStr <= endDate) return true;
      return false;
    });
  }, [filteredEvents, selectedDateStr]);

  // Cuando no hay trabajos en el día seleccionado, mostrar las siguientes
  // reuniones futuras para que el panel siga siendo útil.
  const upcomingActivities = useMemo(() => {
    const today = getTodayIsoDate();
    return filteredEvents
      .filter((ev) => ev.status !== 'cancelada' && normalizeDateOnly(ev.startDate) >= today)
      .sort((a, b) => {
        const dateCompare = a.startDate.localeCompare(b.startDate);
        if (dateCompare !== 0) return dateCompare;
        return (a.startTime || '').localeCompare(b.startTime || '');
      })
      .slice(0, 3);
  }, [filteredEvents]);

  const openNewEventModal = () => {
    setEditingEvent(null);
    setFormTitle(getNextTenidaTitle(events, selectedDateStr));
    setFormBodyId('uf21');
    setFormRole('apr');
    setFormDegrees(['aprendiz']);
    setFormStartDate(selectedDateStr);
    setFormEndDate('');
    setFormStartTime('19:30');
    setFormEndTime('21:30');
    setFormIsAllDay(false);
    setFormEventCategory('tenida');
    setFormLocation(configuredTempleAddress);
    setFormNotes('');
    setFormStatus('programada');
    setShowEventModal(true);
  };

  const openEditEventModal = (ev: LodgeEvent) => {
    setEditingEvent(ev);
    setFormTitle(ev.title);
    setFormBodyId(ev.bodyId);
    setFormRole(ev.roleRequired || (ev.degreeRequired === 'maestro' ? 'mae' : ev.degreeRequired === 'companero' ? 'comp' : 'apr'));
    setFormDegrees(ev.degreeSegments?.length ? ev.degreeSegments.map((segment) => segment.degree) : [ev.degreeRequired]);
    setFormStartDate(ev.startDate);
    setFormEndDate(ev.endDate || '');
    setFormStartTime(ev.startTime || '19:30');
    setFormEndTime(ev.endTime || '21:30');
    setFormIsAllDay(ev.isAllDay);
    setFormEventCategory(ev.eventCategory);
    setFormLocation(ev.location);
    setFormNotes(ev.notes || '');
    setFormStatus(ev.status);
    setShowEventModal(true);
  };

  const handleSaveEvent = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!formLocation.trim()) {
      toast.error('Selecciona o escribe el lugar real de la tenida antes de guardar.');
      return;
    }

    const primaryDegree: MasonicDegree = formDegrees.includes('aprendiz')
      ? 'aprendiz'
      : formDegrees.includes('companero')
        ? 'companero'
        : 'maestro';
    const candidate: LodgeEvent = {
      id: editingEvent ? editingEvent.id : `ev-${Date.now()}`,
      title: formTitle.trim(),
      bodyId: formBodyId,
      degreeRequired: primaryDegree,
      degreeSegments: formDegrees.map((degree, index) => ({
        id: `draft-${degree}`,
        eventId: editingEvent?.id || '',
        degree,
        sequence: index + 1,
        createdAt: new Date().toISOString(),
      })),
      roleRequired: formRole,
      startDate: formStartDate,
      endDate: formEndDate ? formEndDate : undefined,
      startTime: formIsAllDay ? undefined : formStartTime,
      endTime: formIsAllDay ? undefined : formEndTime,
      isAllDay: formIsAllDay,
      eventCategory: formEventCategory,
      location: formLocation.trim(),
      notes: formNotes.trim(),
      status: formStatus,
      createdBy: editingEvent ? editingEvent.createdBy : (user?.id || 'admin'),
      createdAt: editingEvent ? editingEvent.createdAt : new Date().toISOString(),
    };

    if (candidate.status === 'cancelada' && editingEvent?.status !== 'cancelada') {
      setPendingCancellation(candidate);
      setShowEventModal(false);
      setShowCancellationModal(true);
      return;
    }

    // Validar conflictos de horario
    const clashes = eventService.detectConflicts(candidate, events);

    if (clashes.length > 0) {
      setPendingCandidate(candidate);
      setDetectedClashes(clashes);
      const suggestions = eventService.suggestAlternativeDates(candidate, events);
      setAlternativeDates(suggestions);
      setConflictJustification('');
      setShowEventModal(false);
      setShowConflictModal(true);
      return;
    }

    try {
      const { savedEvent } = await eventService.saveEvent(candidate, { id: user?.id, email: user?.email, name: user?.displayName });
      await eventService.replaceDegreeSegments(savedEvent.id, formDegrees);
      try {
        await googleCalendarService.syncEvent(savedEvent, editingEvent ? 'update' : 'create');
      } catch (syncError) {
        console.warn('La actividad se guardó, pero no se sincronizó con Google Calendar:', syncError);
        toast.warning('Actividad guardada. No se pudo sincronizar Google Calendar.');
      }
      toast.success(editingEvent ? 'Actividad actualizada exitosamente' : 'Actividad agendada exitosamente');
      setShowEventModal(false);
      loadData();
    } catch {
      toast.error('Error al guardar el evento');
    }
  };

  const handleConfirmCancellation = async () => {
    if (!pendingCancellation) return;
    try {
      const { savedEvent } = await eventService.saveEvent(
        pendingCancellation,
        { id: user?.id, email: user?.email, name: user?.displayName }
      );
      try {
        await googleCalendarService.syncEvent(savedEvent, 'cancel');
      } catch (syncError) {
        console.warn('La cancelación se guardó, pero no se sincronizó con Google Calendar:', syncError);
      }

      if (notifyCancellationPush) {
        setIsSendingCancellationPush(true);
        try {
          const kind = eventKindLabel(pendingCancellation);
          await pushNotificationService.sendPushToAll({
            title: `${kind} cancelada: ${pendingCancellation.title}`,
            body: `La ${kind.toLowerCase()} del ${formatPushDateTime(pendingCancellation.startDate, pendingCancellation.startTime || '19:30')} ha sido cancelada.`,
            url: '/app/calendario',
            tag: `cancelacion-${pendingCancellation.id}`,
            type: 'aviso',
          });
        } finally {
          setIsSendingCancellationPush(false);
        }
      }

      const activeEmails = members.filter((m) => m.isActive).map((m) => m.email);
      if (notifyCancellationWhatsApp) {
        const kind = eventKindLabel(pendingCancellation).toLowerCase();
        window.open(
          convocationService.generateWhatsAppUrl(undefined, `Aviso: la ${kind} “${pendingCancellation.title}” ha sido cancelada.`),
          '_blank',
          'noopener,noreferrer'
        );
      }
      if (notifyCancellationEmail) {
        const kind = eventKindLabel(pendingCancellation).toLowerCase();
        window.location.href = convocationService.generateMailtoUrl(
          `Cancelación: ${pendingCancellation.title}`,
          `Se informa que la ${kind} “${pendingCancellation.title}” ha sido cancelada.`,
          activeEmails
        );
      }

      toast.success('Tenida cancelada y avisos procesados');
      setShowCancellationModal(false);
      setPendingCancellation(null);
      loadData();
    } catch {
      toast.error('No se pudo cancelar la tenida');
    }
  };

  const handleRescheduleEvent = (ev: LodgeEvent) => {
    openEditEventModal(ev);
    setFormStatus('programada');
  };

  const handleForceSaveConflict = async () => {
    if (!pendingCandidate) return;
    if (!conflictJustification.trim()) {
      toast.error('Ingresa una justificación protocolar para guardar con conflicto.');
      return;
    }

    try {
      const { savedEvent } = await eventService.saveEvent(
        pendingCandidate,
        { id: user?.id, email: user?.email, name: user?.displayName },
        conflictJustification.trim()
      );
      await eventService.replaceDegreeSegments(savedEvent.id, pendingCandidate.degreeSegments?.map((segment) => segment.degree) || [pendingCandidate.degreeRequired]);
      try {
        await googleCalendarService.syncEvent(savedEvent, pendingCandidate.status === 'cancelada' ? 'cancel' : 'create');
      } catch (syncError) {
        console.warn('El evento se guardó, pero no se sincronizó con Google Calendar:', syncError);
      }
      toast.warning('Evento guardado con conflicto registrado en auditoría.');
      setShowConflictModal(false);
      setPendingCandidate(null);
      loadData();
    } catch {
      toast.error('Error al procesar el conflicto');
    }
  };

  const handleApplyAlternativeDate = (alt: { startDate: string; endDate?: string }) => {
    if (!pendingCandidate) return;
    setFormStartDate(alt.startDate);
    setFormEndDate(alt.endDate || '');
    setShowConflictModal(false);
    setShowEventModal(true);
    toast.info(`Fecha alternativa seleccionada: ${alt.startDate}`);
  };

  const handleDeleteEvent = async (eventId: string, title: string) => {
    const confirmed = await showConfirm({
      title: 'Eliminar Tenida / Actividad',
      message: `¿Confirmas que deseas eliminar la tenida "${title}"? Esta acción cancelará la actividad en el calendario.`,
      confirmText: 'Eliminar Tenida',
      cancelText: 'Cancelar',
      type: 'warning',
    });
    if (!confirmed) return;

    try {
      const eventToDelete = events.find((event) => event.id === eventId);
      await eventService.deleteEvent(eventId, { id: user?.id, email: user?.email });
      if (eventToDelete) {
        try {
          await googleCalendarService.syncEvent(eventToDelete, 'delete');
        } catch (syncError) {
          console.warn('La actividad se eliminó, pero no se eliminó de Google Calendar:', syncError);
        }
      }
      toast.success('Tenida eliminada exitosamente');
      setShowEventModal(false);
      setShowMobileDayModal(false);
      loadData();
    } catch {
      toast.error('Error al eliminar la tenida');
    }
  };

  const openConvocation = (ev: LodgeEvent) => {
    setConvocationEvent(ev);
    setConvocationPdfFiles([]);
    setConvocationPdfViewerUrl(null);
    const localDraft = localStorage.getItem(getConvocationDraftStorageKey(ev.id))?.trim();
    const text = ev.convocationText?.trim() || localDraft || convocationService.generateOfficialText(ev);
    setConvocationText(text);
    setCopied(false);
    setShowConvocationModal(true);
    const firstPdfPath = ev.convocationPdfs?.[0]?.path || ev.convocationPdfUrl;
    if (firstPdfPath) {
      setIsLoadingConvocationPdf(true);
      void eventService.getConvocationPdfViewerUrl(firstPdfPath)
        .then(setConvocationPdfViewerUrl)
        .catch(() => toast.error('No se pudo abrir el PDF de la convocatoria.'))
        .finally(() => setIsLoadingConvocationPdf(false));
    }
  };

  const handleCloseConvocation = async () => {
    if (!convocationEvent) {
      setShowConvocationModal(false);
      return;
    }

    const text = convocationText.trim();
    if (text !== (convocationEvent.convocationText || '').trim()) {
      localStorage.setItem(getConvocationDraftStorageKey(convocationEvent.id), text);
      try {
        await eventService.updateConvocationText(convocationEvent.id, text, {
          id: user?.id,
          email: user?.email,
        });
        localStorage.removeItem(getConvocationDraftStorageKey(convocationEvent.id));
        const updatedEvent = { ...convocationEvent, convocationText: text || undefined };
        setConvocationEvent(updatedEvent);
        setEvents((currentEvents) => currentEvents.map((event) => (
          event.id === updatedEvent.id ? updatedEvent : event
        )));
      } catch (error) {
        if (error instanceof Error && /convocation_text.*does not exist/i.test(error.message)) {
          setShowConvocationModal(false);
          toast.info('Texto guardado en este dispositivo. Se sincronizará con la base de datos al aplicar la migración.');
          return;
        }
        toast.error(error instanceof Error ? error.message : 'No se pudo guardar el texto de la convocatoria.');
        return;
      }
    }

    setShowConvocationModal(false);
  };

  const handleUploadConvocationPdf = async () => {
    if (!convocationEvent || convocationPdfFiles.length === 0) return;
    for (const file of convocationPdfFiles) {
      const validation = eventService.validateConvocationPdfFile(file);
      if (!validation.valid) {
        toast.error(`${file.name}: ${validation.error}`);
        return;
      }
    }
    setIsUploadingConvocationPdf(true);
    try {
      const uploadedPdfs = [];
      for (const file of convocationPdfFiles) {
        const metadata = await eventService.uploadConvocationPdf(convocationEvent.id, file);
        uploadedPdfs.push({
          id: metadata.id,
          eventId: metadata.eventId,
          path: metadata.path,
          fileName: metadata.fileName,
          fileSize: metadata.fileSize,
          createdAt: metadata.createdAt,
        });
      }
      const updatedEvent = {
        ...convocationEvent,
        convocationPdfs: [...(convocationEvent.convocationPdfs || []), ...uploadedPdfs],
      };
      setConvocationEvent(updatedEvent);
      setConvocationPdfFiles([]);
      const lastUploadedPdf = uploadedPdfs[uploadedPdfs.length - 1];
      if (lastUploadedPdf) {
        setConvocationPdfViewerUrl(await eventService.getConvocationPdfViewerUrl(lastUploadedPdf.path));
      }
      toast.success(`${uploadedPdfs.length} PDF${uploadedPdfs.length === 1 ? '' : 's'} de la convocatoria cargado${uploadedPdfs.length === 1 ? '' : 's'} correctamente.`);
      void loadData();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo cargar el PDF de la convocatoria.');
    } finally {
      setIsUploadingConvocationPdf(false);
    }
  };

  const handleDeleteConvocationPdf = async (pdf: { id: string; path: string }) => {
    if (!convocationEvent) return;
    setIsDeletingConvocationPdf(true);
    try {
      await eventService.deleteConvocationPdf(convocationEvent.id, pdf.path, pdf.id);
      setConvocationEvent({ ...convocationEvent, convocationPdfs: (convocationEvent.convocationPdfs || []).filter((item) => item.id !== pdf.id) });
      setConvocationPdfViewerUrl(null);
      setConfirmingConvocationPdfDeletion(false);
      setPendingConvocationPdfDeletion(null);
      toast.success('PDF de la convocatoria eliminado.');
      void loadData();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo eliminar el PDF.');
    } finally {
      setIsDeletingConvocationPdf(false);
    }
  };

  const handleOpenConvocationPdf = async (ev: LodgeEvent) => {
    const pdfPath = ev.convocationPdfs?.[0]?.path || ev.convocationPdfUrl;
    if (!pdfPath) return;
    setConvocationEvent(ev);
    setConvocationPdfViewerUrl(null);
    setIsLoadingConvocationPdf(true);
    setShowConvocationModal(false);
    try {
      setConvocationPdfViewerUrl(await eventService.getConvocationPdfViewerUrl(pdfPath));
    } catch {
      toast.error('No se pudo abrir el PDF de la convocatoria.');
      return;
    } finally {
      setIsLoadingConvocationPdf(false);
    }
    setShowConvocationPdfViewer(true);
  };

  const handleConvocationStatusChange = async (status: EventStatus) => {
    if (!convocationEvent || status === convocationEvent.status) return;

    if (status === 'cancelada') {
      setPendingCancellation({ ...convocationEvent, status: 'cancelada', updatedAt: new Date().toISOString() });
      setShowConvocationModal(false);
      setShowCancellationModal(true);
      return;
    }

    try {
      await eventService.updateEventStatus(convocationEvent.id, status, {
        id: user?.id,
        email: user?.email,
      });
      setConvocationEvent({ ...convocationEvent, status });
      toast.success(`Estado actualizado a “${eventStatusLabel(status)}”`);
      loadData();
    } catch {
      toast.error('No se pudo actualizar el estado de la tenida');
    }
  };

  const handleCopyConvocation = () => {
    navigator.clipboard.writeText(convocationText);
    setCopied(true);
    toast.success('Texto protocolar copiado al portapapeles');
    setTimeout(() => setCopied(false), 2500);
  };

  const handleSendConvocation = async () => {
    if (!convocationEvent || convocationEvent.status === 'celebrada') return;
    try {
      await eventService.updateEventStatus(convocationEvent.id, 'convocada', {
        id: user?.id,
        email: user?.email,
      });

      toast.success("Estado de la tenida actualizado a 'Convocada'");
      setShowConvocationModal(false);
      loadData();
    } catch {
      toast.error('Error al actualizar estado');
    }
  };

  const handleSendPushToAll = async () => {
    if (!convocationEvent) return;
    setIsSendingPush(true);
    try {
      const kind = eventKindLabel(convocationEvent);
      const result = await pushNotificationService.sendPushToAll({
        title: `Convocatoria: ${convocationEvent.title}`,
        body: `${kind} programada para el ${formatPushDateTime(convocationEvent.startDate, convocationEvent.startTime || '19:30')} en ${convocationEvent.location}.`,
        url: '/app/calendario',
        tag: `convocatoria-${convocationEvent.id}`,
        type: 'convocatoria',
      });
      if (result.sent === 0) {
        toast.warning('No hay dispositivos push registrados. Cada usuario debe activar las notificaciones desde su dispositivo.');
      } else {
        toast.success(`Push enviado a ${result.sent} dispositivo${result.sent === 1 ? '' : 's'}.`);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Error desconocido';
      toast.error(`No se pudo enviar el push global: ${message}`);
    } finally {
      setIsSendingPush(false);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-6 px-4 pt-2.5 pb-6 sm:py-6 md:px-8 max-w-7xl mx-auto">
      {/* Cabecera y Barra de Control Simplificada (Estilo Apple) */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-4">
        <PageHeader
          title="Calendario Masónico"
          subtitle="Tenidas y actividades de los cuerpos fraternales"
        />

        <div className="flex w-full sm:w-auto items-center gap-2">
          {canManageEvents && (
            <button
              onClick={openNewEventModal}
              className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-primary px-3 sm:px-4 text-xs font-semibold text-primary-foreground shadow-sm hover:bg-primary-pressed transition-colors shrink-0 whitespace-nowrap cursor-pointer active:scale-95"
            >
              <Plus className="h-4 w-4" />
              <span>Agendar</span>
              <span className="hidden xs:inline">Tenida</span>
            </button>
          )}
        </div>
      </div>

      {loadError && <ErrorState description={loadError} onRetry={() => void loadData()} />}

      {/* Contenedor Cuadrícula de Calendario y Detalle Diario */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Vista Mensual Responsive */}
        <div className="rounded-xl border border-border bg-surface p-4 sm:p-6 shadow-card lg:col-span-2">
          {/* Cabecera del mes y controles */}
          <div className="flex items-center justify-between border-b border-border pb-4">
            <h2 className="font-serif text-xl sm:text-2xl font-bold text-ink flex items-center gap-2">
              <CalendarIcon className="h-5 w-5 text-primary" />
              {monthNames[month]} {year}
            </h2>

            <div className="flex items-center gap-1">
              <button
                onClick={prevMonth}
                aria-label="Mes anterior"
                className="flex h-10 w-10 items-center justify-center rounded-lg border border-border hover:bg-surface-container text-ink transition-colors"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
              <button
                onClick={nextMonth}
                aria-label="Mes siguiente"
                className="flex h-10 w-10 items-center justify-center rounded-lg border border-border hover:bg-surface-container text-ink transition-colors"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            </div>
          </div>

          {/* Días de la semana */}
          <div className="mt-4 grid grid-cols-7 text-center text-xs font-semibold text-ink-muted">
            <span>Dom</span>
            <span>Lun</span>
            <span>Mar</span>
            <span>Mié</span>
            <span>Jue</span>
            <span>Vie</span>
            <span>Sáb</span>
          </div>

          {/* Celdas del mes */}
          <div className="mt-2 grid grid-cols-7 gap-1 sm:gap-2">
            {/* Espacios vacíos antes del primer día */}
            {Array.from({ length: firstDayIndex }).map((_, i) => (
              <div key={`empty-${i}`} className="min-h-[64px] sm:min-h-[88px] rounded-lg bg-surface-container-low/40 border border-transparent" />
            ))}

            {/* Días del mes */}
            {Array.from({ length: daysInMonth }).map((_, i) => {
              const dayNum = i + 1;
              const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
              const isSelected = dateStr === selectedDateStr;
              const dayEvents = filteredEvents.filter((ev) => {
                const startDate = normalizeDateOnly(ev.startDate);
                const endDate = normalizeDateOnly(ev.endDate || ev.startDate);
                if (startDate === dateStr) return true;
                if (ev.endDate && dateStr >= startDate && dateStr <= endDate) return true;
                return false;
              });
              const dayEventsForLabels = [...dayEvents].sort((a, b) => {
                const dateCompare = a.startDate.localeCompare(b.startDate);
                if (dateCompare !== 0) return dateCompare;
                return (a.startTime || '').localeCompare(b.startTime || '');
              });
              const visibleDayEvents = dayEventsForLabels.slice(0, 2);
              const remainingDayEvents = Math.max(0, dayEventsForLabels.length - visibleDayEvents.length);
              const hasEvents = dayEvents.length > 0;

              return (
                <div
                  key={dateStr}
                  onClick={() => {
                    setSelectedDateStr(dateStr);
                    if (window.innerWidth < 1024) {
                      setShowMobileDayModal(true);
                    }
                  }}
                  className={cn(
                    'min-h-[58px] sm:min-h-[84px] rounded-xl p-1.5 sm:p-2 cursor-pointer border transition-all flex flex-col justify-between select-none active:scale-[0.98]',
                    hasEvents
                      ? 'bg-primary/10 border-primary/40 shadow-2xs hover:bg-primary/15'
                      : 'border-border/70 bg-white hover:bg-surface-container-low',
                    isSelected && (hasEvents ? 'ring-2 ring-primary ring-offset-2 border-primary' : 'ring-2 ring-border ring-offset-1')
                  )}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={cn(
                        'text-xs rounded-full h-6 w-6 sm:h-7 sm:w-7 flex items-center justify-center transition-colors',
                        hasEvents
                          ? 'bg-primary text-primary-foreground font-bold shadow-xs'
                          : isSelected
                          ? 'bg-surface-container-high text-ink font-semibold'
                          : 'text-ink-secondary'
                      )}
                    >
                      {dayNum}
                    </span>
                  </div>

                  {/* Etiquetas compactas con el título de las actividades */}
                  {hasEvents && (
                    <div className="mt-1 space-y-0.5 overflow-hidden">
                      {visibleDayEvents.map((event) => {
                        const category = event.eventCategory;
                        const labelClass = event.status === 'cancelada'
                          ? 'border-destructive/20 bg-destructive/5 text-destructive line-through'
                          : category === 'tenida'
                          ? 'border-amber-200 bg-amber-50 text-amber-800'
                          : category === 'reunion_masonica'
                          ? 'border-primary/20 bg-primary/10 text-primary'
                          : category === 'reunion_fraternal'
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          : 'border-border bg-surface-container-low text-ink-secondary';

                        return (
                          <div
                            key={event.id}
                            title={event.title}
                            className={cn(
                              'truncate rounded border px-1 py-0.5 text-left text-[8px] leading-tight sm:px-1.5 sm:text-[9px]',
                              labelClass,
                            )}
                          >
                            {event.title}
                          </div>
                        );
                      })}
                      {remainingDayEvents > 0 && (
                        <div className="truncate px-1 text-[8px] font-semibold leading-tight text-ink-muted sm:px-1.5 sm:text-[9px]">
                          +{remainingDayEvents} más
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Próximas actividades en móvil */}
        <div className="lg:hidden rounded-xl border border-border bg-surface p-4 shadow-card">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <div>
              <h3 className="font-serif text-lg font-bold text-ink">Próximas actividades</h3>
              <p className="text-xs text-ink-secondary">Las siguientes actividades programadas</p>
            </div>
            <span className="rounded-full bg-surface-container px-2.5 py-0.5 text-xs font-semibold text-primary">
              {upcomingActivities.length} próxima{upcomingActivities.length === 1 ? '' : 's'}
            </span>
          </div>

          <div className="mt-4 space-y-3">
            {upcomingActivities.length > 0 ? (
              upcomingActivities.map((ev) => {
                const body = getBodyById(ev.bodyId);
                return (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => {
                      setSelectedDateStr(ev.startDate);
                      setShowMobileDayModal(true);
                    }}
                    className="w-full rounded-lg border border-border bg-surface-container/30 p-3 text-left transition-colors hover:bg-surface-container"
                  >
                    <div className="flex items-center gap-2">
                      <AppleEmoji name={body?.appleEmoji ?? 'calendar'} size={18} />
                      <span className="text-xs font-semibold uppercase tracking-wide text-ink-secondary">
                        {body?.shortName ?? 'Actividad'}
                      </span>
                      <span className="ml-auto text-xs font-medium text-primary">
                        {formatDateSpanish(ev.startDate)}
                      </span>
                    </div>
                    <h4 className="mt-2 line-clamp-2 font-serif text-base font-bold text-ink">
                      {ev.title}
                    </h4>
                    <p className="mt-1 flex items-center gap-1 text-xs text-ink-secondary">
                      <Clock size={13} />
                      {formatTimeRange12(ev.startTime, ev.endTime)}
                    </p>
                  </button>
                );
              })
            ) : (
              <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-sm text-ink-secondary">
                No hay actividades próximas agendadas.
              </p>
            )}
          </div>

          {canManageEvents && (
            <button
              type="button"
              onClick={openNewEventModal}
              className="mt-4 w-full text-center text-sm font-semibold text-primary hover:underline"
            >
              + Agendar una actividad aquí
            </button>
          )}
        </div>

        {/* Detalle Diario en escritorio */}
        <div className="hidden lg:flex rounded-xl border border-border bg-surface p-5 shadow-card flex-col justify-between">
          <div>
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h3 className="font-serif text-lg font-bold text-ink">
                  {selectedDayEvents.length > 0 ? 'Trabajos del Día' : 'Próximas actividades'}
                </h3>
                <p className="text-xs text-ink-secondary">
                  {selectedDayEvents.length > 0 ? formatDateSpanish(selectedDateStr) : 'Las siguientes actividades programadas'}
                </p>
              </div>
              <span className="rounded-full bg-surface-container px-2.5 py-0.5 text-xs font-semibold text-primary">
                {selectedDayEvents.length > 0 ? selectedDayEvents.length : upcomingActivities.length} actividad(es)
              </span>
            </div>

            <div className="mt-4 space-y-3">
                {selectedDayEvents.length === 0 ? (
                <div className="space-y-3">
                  {upcomingActivities.length > 0 ? upcomingActivities.map((ev) => {
                    const body = getBodyById(ev.bodyId);
                    return (
                      <button
                        key={ev.id}
                        type="button"
                        onClick={() => setSelectedDateStr(ev.startDate)}
                        className="w-full rounded-lg border border-border p-3 text-left bg-surface-container-low/50 hover:border-primary/40 transition-colors"
                      >
                        <div className="flex items-center gap-2">
                          <AppleEmoji name={body.appleEmoji} size={20} className="shrink-0" />
                          <span className="text-[10px] font-bold text-ink-secondary uppercase tracking-wider">{body.shortName}</span>
                          <span className="ml-auto text-[10px] font-semibold text-primary">{formatDateSpanish(ev.startDate)}</span>
                        </div>
                        <h4 className="mt-2 font-serif text-sm font-bold text-ink leading-snug">{ev.title}</h4>
                        <p className="mt-1 flex items-center gap-1.5 text-xs text-ink-secondary">
                          <Clock className="h-3.5 w-3.5 text-gold" />
                          {ev.isAllDay ? 'Día completo' : formatTimeRange12(ev.startTime, ev.endTime)}
                        </p>
                      </button>
                    );
                  }) : (
                    <div className="py-8 text-center text-ink-muted text-xs">No hay próximas reuniones agendadas.</div>
                  )}
                  {canManageEvents && (
                    <button
                      onClick={openNewEventModal}
                      className="mt-1 block mx-auto text-xs text-primary font-medium hover:underline"
                    >
                      + Agendar una actividad aquí
                    </button>
                  )}
                </div>
              ) : (
                selectedDayEvents.map((ev) => {
                  const body = getBodyById(ev.bodyId);
                  return (
                    <div
                      key={ev.id}
                      className="rounded-lg border border-border p-4 bg-surface-container-low/50 space-y-2 hover:border-primary/40 transition-colors"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <AppleEmoji name={body.appleEmoji} size={22} className="shrink-0" />
                          <span className="text-xs font-bold text-ink-secondary uppercase tracking-wider">
                            {body.shortName}
                          </span>
                        </div>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                            ev.status === 'convocada'
                              ? 'bg-primary text-primary-foreground'
                              : ev.status === 'celebrada'
                              ? 'bg-success text-white'
                              : ev.status === 'cancelada'
                              ? 'bg-destructive/15 text-destructive'
                              : 'bg-surface-container text-ink'
                          }`}
                        >
                          {eventStatusLabel(ev.status)}
                        </span>
                      </div>

                      <h4 className="font-serif text-sm font-bold text-ink leading-snug">{ev.title}</h4>

                      <div className="text-xs text-ink-secondary space-y-1">
                        <p className="flex items-center gap-1.5">
                          <Clock className="h-3.5 w-3.5 text-gold" />
                          {ev.isAllDay ? 'Día completo' : formatTimeRange12(ev.startTime, ev.endTime)}
                        </p>
                        <p className="flex items-center gap-1.5">
                          <MapPin className="h-3.5 w-3.5 text-primary" />
                          {ev.location}
                        </p>
                        {ev.notes && <p className="italic text-ink-muted text-[11px]">«{ev.notes}»</p>}
                      </div>

                      {/* Botones de acción del evento */}
                      <div className="mt-3 pt-2 border-t border-border flex flex-wrap gap-2">
                        {ev.status !== 'cancelada' && (
                          <a
                            href={googleCalendarUrl(ev)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center gap-1 rounded bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary hover:bg-primary/20 transition-colors"
                          >
                            <CalendarPlus className="h-3.5 w-3.5" /> Google Calendar
                          </a>
                        )}
                        {canManageEvents && (
                          <button
                            onClick={() => openConvocation(ev)}
                            className="flex items-center gap-1 rounded bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary hover:bg-primary/20 transition-colors"
                          >
                            <Send className="h-3.5 w-3.5" /> {ev.status === 'celebrada' ? 'Cargar PDF' : 'Convocatoria'}
                          </button>
                        )}
                        {(ev.convocationPdfUrl || ev.convocationPdfs?.length) && (
                          <button
                            type="button"
                            onClick={() => void handleOpenConvocationPdf(ev)}
                            className="flex items-center gap-1 rounded border border-primary/30 bg-primary/5 px-2.5 py-1 text-xs font-medium text-primary hover:bg-primary/10 transition-colors"
                          >
                            <FileText className="h-3.5 w-3.5" /> Ver convocatoria PDF
                          </button>
                        )}
                        {canManageEvents && ev.status === 'cancelada' && (
                          <button
                            onClick={() => handleRescheduleEvent(ev)}
                            className="flex items-center gap-1 rounded border border-primary/30 bg-primary/5 px-2.5 py-1 text-xs font-medium text-primary hover:bg-primary/10 transition-colors"
                          >
                            <CalendarClock className="h-3.5 w-3.5" /> Reprogramar
                          </button>
                        )}
                        {canManageEvents && (
                          <button
                            onClick={() => openEditEventModal(ev)}
                            className="flex items-center gap-1 rounded border border-border px-2.5 py-1 text-xs font-medium text-ink-secondary hover:bg-surface-container transition-colors"
                          >
                            <FileEdit className="h-3.5 w-3.5" /> Editar
                          </button>
                        )}
                        {canManageEvents && (
                          <button
                            onClick={() => handleDeleteEvent(ev.id, ev.title)}
                            className="flex items-center gap-1 rounded border border-border px-2.5 py-1 text-xs font-medium text-ink-muted hover:text-destructive hover:bg-destructive/10 transition-colors"
                            title="Eliminar tenida"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Modal Móvil de Trabajos del Día */}
      <Modal
        isOpen={showMobileDayModal}
        onClose={() => setShowMobileDayModal(false)}
        title={selectedDayEvents.length > 0 ? 'Trabajos del Día' : 'Próximas actividades'}
        subtitle={selectedDayEvents.length > 0 ? formatDateSpanish(selectedDateStr) : 'Tenidas y reuniones programadas'}
        maxWidth="md"
      >
        <div className="space-y-3 py-1">
          {selectedDayEvents.length === 0 ? (
            <div className="space-y-3">
              {upcomingActivities.length > 0 ? upcomingActivities.map((ev) => {
                const body = getBodyById(ev.bodyId);
                return (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => {
                      setSelectedDateStr(ev.startDate);
                      setShowMobileDayModal(false);
                    }}
                    className="w-full rounded-2xl border border-border p-4 text-left bg-surface-container-low/40 shadow-2xs"
                  >
                    <div className="flex items-center gap-2">
                      <AppleEmoji name={body.appleEmoji} size={22} className="shrink-0" />
                      <span className="text-xs font-bold text-ink-secondary uppercase tracking-wider">{body.shortName}</span>
                      <span className="ml-auto text-[10px] font-semibold text-primary">{formatDateSpanish(ev.startDate)}</span>
                    </div>
                    <h4 className="mt-2 font-serif text-base font-bold text-ink leading-snug">{ev.title}</h4>
                    <p className="mt-1 flex items-center gap-2 text-xs text-ink-secondary">
                      <Clock className="h-3.5 w-3.5 text-primary shrink-0" />
                      {ev.isAllDay ? 'Día completo' : formatTimeRange12(ev.startTime, ev.endTime)}
                    </p>
                  </button>
                );
              }) : (
                <div className="py-8 text-center text-ink-muted text-xs">
                  <AppleEmoji name="temple" size={32} className="mx-auto mb-3" />
                  No hay próximas reuniones agendadas.
                </div>
              )}
              {canManageEvents && (
                <button
                  type="button"
                  onClick={() => {
                    setShowMobileDayModal(false);
                    openNewEventModal();
                  }}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground shadow-sm hover:bg-primary-pressed transition-colors cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  <span>Agendar actividad</span>
                </button>
              )}
            </div>
          ) : (
            selectedDayEvents.map((ev) => {
              const body = getBodyById(ev.bodyId);
              return (
                <div
                  key={ev.id}
                  className="rounded-2xl border border-border p-4 bg-surface-container-low/40 space-y-2.5 shadow-2xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <AppleEmoji name={body.appleEmoji} size={22} className="shrink-0" />
                      <span className="text-xs font-bold text-ink-secondary uppercase tracking-wider">
                        {body.shortName}
                      </span>
                    </div>
                    <span
                      className={cn(
                        'rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase',
                        ev.status === 'convocada'
                          ? 'bg-primary text-primary-foreground'
                          : ev.status === 'celebrada'
                          ? 'bg-success text-white'
                          : ev.status === 'cancelada'
                          ? 'bg-destructive/15 text-destructive'
                          : 'bg-surface-container text-ink'
                      )}
                    >
                      {eventStatusLabel(ev.status)}
                    </span>
                  </div>

                  <h4 className="font-serif text-base font-bold text-ink leading-snug">{ev.title}</h4>

                  <div className="text-xs text-ink-secondary space-y-1.5 pt-1">
                    <p className="flex items-center gap-2">
                      <Clock className="h-3.5 w-3.5 text-primary shrink-0" />
                      <span>{ev.isAllDay ? 'Día completo' : formatTimeRange12(ev.startTime, ev.endTime)}</span>
                    </p>
                    <p className="flex items-center gap-2">
                      <MapPin className="h-3.5 w-3.5 text-primary shrink-0" />
                      <span className="truncate">{ev.location}</span>
                    </p>
                    {ev.notes && <p className="italic text-ink-muted text-xs pl-5">«{ev.notes}»</p>}
                  </div>

                  {/* Botones de acción del evento */}
                  <div className="mt-3 pt-2.5 border-t border-border flex flex-wrap gap-2">
                    {ev.status !== 'cancelada' && (
                      <a
                        href={googleCalendarUrl(ev)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex flex-row items-center gap-1.5 rounded-xl bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/20 transition-colors cursor-pointer"
                      >
                        <CalendarPlus className="h-3.5 w-3.5 shrink-0" />
                        <span>Google Calendar</span>
                      </a>
                    )}
                    {canManageEvents && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowMobileDayModal(false);
                          openConvocation(ev);
                        }}
                        className="flex flex-row items-center gap-1.5 rounded-xl bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/20 transition-colors cursor-pointer"
                      >
                        <Send className="h-3.5 w-3.5 shrink-0" />
                        <span>{ev.status === 'celebrada' ? 'Cargar PDF' : 'Convocatoria'}</span>
                      </button>
                    )}
                    {(ev.convocationPdfUrl || ev.convocationPdfs?.length) && (
                      <button
                        type="button"
                        onClick={() => void handleOpenConvocationPdf(ev)}
                        className="flex flex-row items-center gap-1.5 rounded-xl border border-primary/30 bg-primary/5 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/10 transition-colors cursor-pointer"
                      >
                        <FileText className="h-3.5 w-3.5 shrink-0" />
                        <span>Ver convocatoria PDF</span>
                      </button>
                    )}
                    {canManageEvents && ev.status === 'cancelada' && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowMobileDayModal(false);
                          handleRescheduleEvent(ev);
                        }}
                        className="flex flex-row items-center gap-1.5 rounded-xl border border-primary/30 bg-primary/5 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/10 transition-colors cursor-pointer"
                      >
                        <CalendarClock className="h-3.5 w-3.5 shrink-0" />
                        <span>Reprogramar</span>
                      </button>
                    )}
                    {canManageEvents && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowMobileDayModal(false);
                          openEditEventModal(ev);
                        }}
                        className="flex flex-row items-center gap-1.5 rounded-xl border border-border px-3 py-1.5 text-xs font-semibold text-ink-secondary hover:bg-surface-container transition-colors cursor-pointer"
                      >
                        <FileEdit className="h-3.5 w-3.5 shrink-0" />
                        <span>Editar</span>
                      </button>
                    )}
                    {canManageEvents && (
                      <button
                        type="button"
                        onClick={() => handleDeleteEvent(ev.id, ev.title)}
                        className="flex flex-row items-center gap-1.5 rounded-xl border border-border px-3 py-1.5 text-xs font-semibold text-ink-muted hover:text-destructive hover:bg-destructive/10 transition-colors cursor-pointer"
                        title="Eliminar tenida"
                      >
                        <Trash2 className="h-3.5 w-3.5 shrink-0" />
                        <span>Eliminar</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}

          <div className="pt-2 flex justify-end">
            <button
              type="button"
              onClick={() => setShowMobileDayModal(false)}
              className="min-h-[38px] px-4 rounded-xl border border-border bg-white text-xs font-semibold text-ink hover:bg-surface-container transition-colors cursor-pointer"
            >
              Cerrar
            </button>
          </div>
        </div>
      </Modal>

      {/* Modal Nuevo / Editar Evento */}
      <Modal
        isOpen={showEventModal}
        onClose={() => setShowEventModal(false)}
        title={editingEvent ? 'Modificar actividad' : 'Agendar nueva actividad'}
        subtitle="Completa los datos de la actividad masónica en el templo"
        maxWidth="2xl"
      >
        <form onSubmit={handleSaveEvent} noValidate className="space-y-4">
          <AppleInput
            label="Título de la Actividad Masónica *"
            required
            value={formTitle}
            onChange={(e) => setFormTitle(e.target.value)}
            placeholder="Tenida No. 23 - 2026 | Tenida Solemne de Instalación"
          />
          {!editingEvent && formEventCategory === 'tenida' && (
            <p className="-mt-2 text-[11px] text-ink-muted">
              Se sugirió el próximo número de tenida del año. Puedes completar o modificar el título libremente.
            </p>
          )}

          <AppleSelect<MasonicBodyId>
            label="Cuerpo masónico *"
            value={formBodyId}
            onChange={setFormBodyId}
            options={masonicBodies.map((body) => ({
              value: body.id,
              label: body.shortName,
              description: body.description,
              icon: <AppleEmoji name={body.appleEmoji} size={16} />,
            }))}
          />

          <div className="grid grid-cols-1 gap-3.5">
            <AppleSelect<InstitutionalRoleCode>
              label="Rol requerido *"
              value={formRole}
              onChange={setFormRole}
              options={institutionalRoles.map((role) => ({
                value: role.id,
                label: role.name,
                description: role.category === 'dignatario' ? 'Dignatario' : role.category === 'oficial' ? 'Oficial' : 'Miembro',
                icon: <AppleEmoji name="members" size={16} />,
              }))}
            />
          </div>

          {formEventCategory === 'tenida' && (
            <div className="rounded-xl border border-border bg-surface-container/40 p-3.5">
              <p className="text-xs font-semibold text-ink">Grados que tendrá la misma tenida</p>
              <p className="mt-1 text-[11px] text-ink-secondary">
                Se mantendrá una sola convocatoria y podrán redactarse actas separadas para cada tramo.
              </p>
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                {([
                  ['aprendiz', 'Primer grado'],
                  ['companero', 'Segundo grado'],
                  ['maestro', 'Tercer grado'],
                ] as const).map(([degree, label]) => (
                  <label key={degree} className="flex items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-xs font-medium text-ink cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formDegrees.includes(degree)}
                      onChange={(event) => {
                        setFormDegrees((current) => {
                          if (event.target.checked) return [...current, degree];
                          if (current.length === 1) return current;
                          return current.filter((item) => item !== degree);
                        });
                      }}
                      className="h-4 w-4 rounded border-border text-primary focus:ring-primary/20"
                    />
                    {label}
                  </label>
                ))}
              </div>
            </div>
          )}

          <AppleSelect<EventStatus>
            label="Estado de la actividad *"
            value={formStatus}
            onChange={setFormStatus}
            options={eventStatusOptions}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <AppleDatePicker
              label="Fecha de Inicio"
              required
              value={formStartDate}
              onChange={(val) => setFormStartDate(val)}
            />

            <AppleDatePicker
              label="Fecha de Finalización (opcional)"
              value={formEndDate}
              onChange={(val) => setFormEndDate(val)}
            />
          </div>

          <AppleSelect<EventCategory>
            label="Tipo de actividad *"
            value={formEventCategory}
            onChange={setFormEventCategory}
            options={eventCategoryOptions}
          />

          <div className="flex items-center gap-6 py-1">
            <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-ink select-none">
              <input
                type="checkbox"
                checked={formIsAllDay}
                onChange={(e) => setFormIsAllDay(e.target.checked)}
                className="h-4 w-4 rounded-md border-border text-primary focus:ring-primary/20 cursor-pointer"
              />
              Día completo
            </label>
          </div>

          {!formIsAllDay && (
            <div className="grid grid-cols-2 gap-3.5">
              <AppleTimePicker
                label="Hora de Inicio"
                value={formStartTime}
                onChange={setFormStartTime}
              />
              <AppleTimePicker
                label="Hora de Finalización"
                value={formEndTime}
                onChange={setFormEndTime}
              />
            </div>
          )}

          <GoogleMapsLocationPicker
            label="Lugar del Templo / Encuentro"
            required
            value={formLocation}
            onChange={(val) => setFormLocation(val)}
            placeholder="Buscar templo masónico, dirección o lugar en Panamá..."
          />

          <AppleTextarea
            label="Notas o Instrucciones Protocolares"
            rows={2}
            value={formNotes}
            onChange={(e) => setFormNotes(e.target.value)}
            placeholder="Traje formal reglamentario oscuro, arreos completos..."
          />

          <div className="flex flex-col sm:flex-row items-center justify-between gap-2.5 pt-3 border-t border-border">
            {editingEvent && canManageEvents ? (
              <button
                type="button"
                onClick={() => handleDeleteEvent(editingEvent.id, editingEvent.title)}
                className="w-full sm:w-auto min-h-[44px] px-4 rounded-xl border border-destructive/30 bg-destructive/5 text-xs font-semibold text-destructive hover:bg-destructive/15 transition-colors flex items-center justify-center gap-1.5 cursor-pointer active:scale-95"
              >
                <Trash2 className="h-4 w-4" />
                <span>Eliminar Tenida</span>
              </button>
            ) : (
              <div />
            )}

            <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
              <button
                type="button"
                onClick={() => setShowEventModal(false)}
                className="flex-1 sm:flex-initial min-h-[44px] px-5 rounded-xl border border-border text-xs font-semibold text-ink-secondary hover:bg-surface-container transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="flex-1 sm:flex-initial min-h-[44px] px-6 rounded-xl bg-primary text-xs font-semibold text-primary-foreground hover:bg-primary-pressed shadow-sm transition-all cursor-pointer"
              >
                Guardar Tenida
              </button>
            </div>
          </div>
        </form>
      </Modal>

      {/* Confirmación y canales de aviso al cancelar */}
      <Modal
        isOpen={showCancellationModal}
        onClose={() => {
          setShowCancellationModal(false);
          setPendingCancellation(null);
        }}
        title="Cancelar tenida"
        subtitle={pendingCancellation ? `“${pendingCancellation.title}” dejará de estar disponible en el calendario.` : ''}
        maxWidth="md"
      >
        <div className="space-y-4">
          <p className="text-sm text-ink-secondary">¿Deseas avisar a los miembros sobre la cancelación?</p>
          <div className="space-y-2 rounded-xl border border-border bg-surface-container-low p-3">
            {[
              { label: 'Notificación push', checked: notifyCancellationPush, setChecked: setNotifyCancellationPush },
              { label: 'WhatsApp', checked: notifyCancellationWhatsApp, setChecked: setNotifyCancellationWhatsApp },
              { label: 'Correo electrónico', checked: notifyCancellationEmail, setChecked: setNotifyCancellationEmail },
            ].map((channel) => (
              <label key={channel.label} className="flex cursor-pointer items-center gap-2 text-sm text-ink">
                <input
                  type="checkbox"
                  checked={channel.checked}
                  onChange={(e) => channel.setChecked(e.target.checked)}
                  className="h-4 w-4 rounded border-border text-primary focus:ring-primary/20"
                />
                {channel.label}
              </label>
            ))}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setShowCancellationModal(false);
                setPendingCancellation(null);
              }}
              className="min-h-[42px] rounded-xl border border-border px-4 text-xs font-semibold text-ink-secondary hover:bg-surface-container"
            >
              Volver
            </button>
            <button
              type="button"
              onClick={handleConfirmCancellation}
              disabled={isSendingCancellationPush}
              className="min-h-[42px] rounded-xl bg-destructive px-4 text-xs font-semibold text-white hover:bg-destructive/90 disabled:opacity-60"
            >
              {isSendingCancellationPush ? 'Enviando aviso…' : 'Confirmar cancelación'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Modal de Resolución de Conflictos */}
      <Modal
        isOpen={Boolean(showConflictModal && pendingCandidate)}
        onClose={() => setShowConflictModal(false)}
        title="Conflicto de Horario Detectado"
        subtitle="La tenida colisiona con otros eventos en la misma fecha y hora"
        maxWidth="lg"
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-lg bg-destructive/10 p-3 border border-destructive/20">
            <AlertTriangle className="h-5 w-5 text-destructive shrink-0 mt-0.5" />
            <p className="text-xs text-ink-secondary">
              Se detectaron coincidencias en el templo. Revisa los eventos que chocan o selecciona una fecha alternativa sin conflicto.
            </p>
          </div>

          {/* Eventos en conflicto */}
          <div className="rounded-lg bg-surface-container-low border border-border p-3 space-y-2">
            <p className="text-xs font-semibold text-destructive">Eventos en colisión:</p>
            {detectedClashes.map((c) => {
              const b = getBodyById(c.bodyId);
              return (
                <div key={c.id} className="text-xs text-ink flex items-center gap-1.5">
                  <AppleEmoji name={b.appleEmoji} size={14} className="shrink-0" />
                  <span>
                    <strong>{c.title}</strong> ({formatDateSpanish(c.startDate)} a las {formatTime12(c.startTime)}) en {c.location}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Fechas alternativas sugeridas en los próximos 60 días */}
          {alternativeDates.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-ink">Fechas alternativas disponibles:</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {alternativeDates.map((alt) => (
                  <button
                    key={alt.startDate}
                    type="button"
                    onClick={() => handleApplyAlternativeDate(alt)}
                    className="rounded-lg border border-border bg-surface p-2.5 text-left text-xs font-medium hover:border-primary hover:bg-primary/5 transition-all flex items-center justify-between"
                  >
                    <span>{alt.label}</span>
                    <span className="text-primary text-[10px] font-semibold">Elegir →</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Justificación obligatoria para forzar guardado */}
          <div className="border-t border-border pt-3">
            <label className="text-xs font-semibold text-ink block mb-1">
              ¿Guardar de todos modos? Justificación protocolar obligatoria:
            </label>
            <textarea
              rows={2}
              value={conflictJustification}
              onChange={(e) => setConflictJustification(e.target.value)}
              placeholder="Indica el motivo o acuerdo de taller que autoriza la coincidencia horaria..."
              className="w-full rounded-lg border border-border bg-surface p-2.5 text-xs text-ink outline-none focus:border-destructive"
            />
          </div>

          <div className="flex flex-col sm:flex-row justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setShowConflictModal(false);
                setShowEventModal(true);
              }}
              className="min-h-[44px] px-4 rounded-lg border border-border text-xs font-medium text-ink-secondary hover:bg-surface-container"
            >
              Volver y reprogramar
            </button>
            <button
              type="button"
              onClick={handleForceSaveConflict}
              className="min-h-[44px] px-4 rounded-lg bg-destructive text-xs font-medium text-white hover:bg-destructive/90 shadow-sm"
            >
              Guardar con Conflicto
            </button>
          </div>
        </div>
      </Modal>

      {/* Modal de Convocatoria Oficial */}
      <Modal
        isOpen={Boolean(showConvocationModal && convocationEvent)}
        onClose={() => void handleCloseConvocation()}
        title="Convocatoria Protocolar"
        subtitle="Edita el texto solemne antes de la difusión fraternal"
        maxWidth="xl"
      >
        {convocationEvent && (
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-ink">Destinatarios por rol:</span>
              <span className="rounded-full bg-gold/15 px-2.5 py-0.5 text-gold-dark text-amber-800 font-semibold uppercase">
                {institutionalRoles.find((role) => role.id === convocationEvent.roleRequired)?.name || 'Todos los miembros'}
              </span>
            </div>

            <AppleSelect<EventStatus>
              label="Estado de la tenida"
              value={convocationEvent.status}
              onChange={handleConvocationStatusChange}
              options={eventStatusOptions}
            />

            {canManageEvents && (
              <div className="rounded-xl border border-dashed border-primary/35 bg-primary/5 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-ink">PDF de la convocatoria</p>
                    <p className="text-[11px] text-ink-muted">Carga la convocatoria oficial para que los miembros la vean en el sistema.</p>
                  </div>
                  <FileText className="h-5 w-5 text-primary shrink-0" />
                </div>
                <input
                  id="convocation-pdf-upload"
                  type="file"
                  accept="application/pdf,.pdf"
                  multiple
                  onClick={(event) => { event.currentTarget.value = ''; }}
                  onChange={(event) => {
                    const files = Array.from(event.target.files || []);
                    if (files.length === 0) return;
                    for (const file of files) {
                      const validation = eventService.validateConvocationPdfFile(file);
                      if (!validation.valid) {
                        toast.error(`${file.name}: ${validation.error}`);
                        event.target.value = '';
                        return;
                      }
                    }
                    setConvocationPdfFiles((currentFiles) => {
                      const existingKeys = new Set(currentFiles.map((file) => `${file.name}-${file.size}-${file.lastModified}`));
                      return [
                        ...currentFiles,
                        ...files.filter((file) => !existingKeys.has(`${file.name}-${file.size}-${file.lastModified}`)),
                      ];
                    });
                  }}
                  className="block w-full text-xs text-ink-secondary file:mr-3 file:rounded-lg file:border-0 file:bg-primary file:px-3 file:py-2 file:text-xs file:font-semibold file:text-primary-foreground hover:file:bg-primary-pressed"
                />
                {convocationPdfFiles.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="min-w-0 space-y-1 text-ink-secondary">
                      <p className="font-semibold">Seleccionados: {convocationPdfFiles.length} PDF{convocationPdfFiles.length === 1 ? '' : 's'}</p>
                      {convocationPdfFiles.map((file) => {
                        const fileKey = `${file.name}-${file.size}-${file.lastModified}`;
                        return (
                          <div key={fileKey} className="flex min-w-0 items-center gap-2">
                            <p className="min-w-0 truncate">• {file.name}</p>
                            <button
                              type="button"
                              onClick={() => setConvocationPdfFiles((currentFiles) => currentFiles.filter((item) => item !== file))}
                              disabled={isUploadingConvocationPdf}
                              className="shrink-0 font-semibold text-destructive hover:underline disabled:opacity-60"
                              aria-label={`Quitar ${file.name}`}
                            >
                              Quitar
                            </button>
                          </div>
                        );
                      })}
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleUploadConvocationPdf()}
                      disabled={isUploadingConvocationPdf}
                      className="rounded-lg bg-primary px-3 py-2 font-semibold text-primary-foreground disabled:opacity-60"
                    >
                      {isUploadingConvocationPdf ? 'Cargando…' : `Guardar ${convocationPdfFiles.length} PDF${convocationPdfFiles.length === 1 ? '' : 's'}`}
                    </button>
                  </div>
                )}
                {(convocationEvent.convocationPdfs?.length || convocationEvent.convocationPdfUrl) && (
                  <div className="space-y-2">
                    {(convocationEvent.convocationPdfs?.length ? convocationEvent.convocationPdfs : convocationEvent.convocationPdfUrl ? [{ id: 'legacy', path: convocationEvent.convocationPdfUrl, fileName: convocationEvent.convocationPdfFileName || 'convocatoria.pdf' }] : []).map((pdf) => (
                      <div key={pdf.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-success/20 bg-success/5 px-2.5 py-2">
                        <p className="min-w-0 truncate text-[11px] font-medium text-success">PDF cargado: {pdf.fileName}</p>
                        <div className="flex items-center gap-2">
                          <button type="button" onClick={() => void eventService.getConvocationPdfViewerUrl(pdf.path).then(setConvocationPdfViewerUrl)} className="text-[11px] font-semibold text-primary hover:underline">Ver</button>
                          <button
                            type="button"
                            onClick={() => { setPendingConvocationPdfDeletion({ id: pdf.id, path: pdf.path }); setConfirmingConvocationPdfDeletion(true); }}
                            disabled={isDeletingConvocationPdf}
                            className="inline-flex items-center gap-1 rounded-lg border border-destructive/30 bg-destructive/5 px-2.5 py-1.5 text-[11px] font-semibold text-destructive disabled:opacity-60"
                          >
                            <Trash2 className="h-3.5 w-3.5" /> Eliminar
                          </button>
                        </div>
                      </div>
                    ))}
                    {confirmingConvocationPdfDeletion && (
                      <div className="basis-full rounded-lg border border-destructive/25 bg-destructive/5 p-2.5">
                        <p className="text-[11px] font-semibold text-destructive">
                          ¿Eliminar este PDF? También dejará de estar disponible como adjunto en los correos.
                        </p>
                        <div className="mt-2 flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => { setConfirmingConvocationPdfDeletion(false); setPendingConvocationPdfDeletion(null); }}
                            className="rounded-lg border border-border bg-white px-2.5 py-1.5 text-[11px] font-semibold text-ink-secondary"
                          >
                            Cancelar
                          </button>
                          <button
                            type="button"
                            onClick={() => pendingConvocationPdfDeletion && void handleDeleteConvocationPdf(pendingConvocationPdfDeletion)}
                            disabled={isDeletingConvocationPdf}
                            className="rounded-lg bg-destructive px-2.5 py-1.5 text-[11px] font-semibold text-white disabled:opacity-60"
                          >
                            {isDeletingConvocationPdf ? 'Eliminando…' : 'Confirmar eliminación'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            <textarea
              rows={9}
              value={convocationText}
              onChange={(e) => setConvocationText(e.target.value)}
              className="w-full rounded-lg border border-border bg-surface-container-low p-3 font-mono text-xs text-ink outline-none focus:border-primary leading-relaxed"
            />

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyConvocation}
                  className="flex min-h-[40px] items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-medium text-ink hover:bg-surface-container transition-colors"
                >
                  {copied ? <Check className="h-4 w-4 text-success" /> : <Copy className="h-4 w-4" />}
                  {copied ? 'Copiado' : 'Copiar texto'}
                </button>

                <a
                  href={convocationService.generateWhatsAppUrl(undefined, convocationText)}
                  target="_blank"
                  rel="noreferrer"
                  className="flex min-h-[40px] items-center gap-1.5 rounded-lg border border-emerald-600/30 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 transition-colors"
                >
                  <Share2 className="h-4 w-4" />
                  WhatsApp
                </a>

                <a
                  href={convocationService.generateMailtoUrl(
                    `Convocatoria: ${convocationEvent.title}`,
                    convocationService.generateEmailBody(convocationEvent, convocationText || convocationService.generateOfficialText(convocationEvent)),
                    members.filter((member) => member.isActive).map((member) => member.email)
                  )}
                  onClick={(event) => {
                    event.preventDefault();
                    const body = convocationService.generateEmailBody(
                      convocationEvent,
                      convocationText || convocationService.generateOfficialText(convocationEvent)
                    );
                    window.location.assign(convocationService.generateMailtoUrl(
                      `Convocatoria: ${convocationEvent.title}`,
                      body,
                      members.filter((member) => member.isActive).map((member) => member.email)
                    ));
                  }}
                  className="flex min-h-[40px] items-center gap-1.5 rounded-lg border border-info/30 bg-info/10 px-3 text-xs font-semibold text-info hover:bg-info/20 transition-colors"
                >
                  <Mail className="h-4 w-4" />
                  Correo
                </a>

                <button
                  type="button"
                  onClick={handleSendPushToAll}
                  disabled={isSendingPush}
                  title="Enviar notificación push a todos los dispositivos registrados"
                  className="flex min-h-[40px] items-center gap-1.5 rounded-lg border border-primary/30 bg-primary/5 px-3 text-xs font-semibold text-primary hover:bg-primary/10 transition-colors disabled:cursor-wait disabled:opacity-60"
                >
                  <Send className="h-4 w-4" />
                  {isSendingPush ? 'Enviando…' : 'Push a todos'}
                </button>
              </div>

              {convocationEvent.status !== 'convocada' && (
                <button
                  type="button"
                  onClick={handleSendConvocation}
                  className="flex min-h-[40px] items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-primary-pressed shadow-sm"
                >
                  <Send className="h-4 w-4" />
                  Marcar Convocada
                </button>
              )}
            </div>
          </div>
        )}
      </Modal>

      <Modal
        isOpen={showConvocationPdfViewer && Boolean(convocationEvent)}
        onClose={() => setShowConvocationPdfViewer(false)}
        title="Convocatoria PDF"
        subtitle={convocationEvent?.convocationPdfFileName || convocationEvent?.title}
        maxWidth="xl"
      >
        {isLoadingConvocationPdf ? (
          <div className="flex min-h-[55vh] items-center justify-center text-sm text-ink-muted">Cargando PDF…</div>
        ) : convocationPdfViewerUrl ? (
          <iframe
            src={convocationPdfViewerUrl}
            title="Visor de convocatoria PDF"
            className="h-[70vh] min-h-[420px] w-full rounded-lg border border-border bg-white"
          />
        ) : (
          <div className="py-12 text-center text-sm text-ink-muted">No se pudo cargar el PDF.</div>
        )}
      </Modal>
    </div>
  );
}
