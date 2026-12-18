import { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { eventService } from '@/services/eventService';
import { memberService } from '@/services/memberService';
import { attendanceService } from '@/services/attendanceService';
import { getBodyById } from '@/data/bodiesData';
import { PageHeader } from '@/components/shared/PageHeader';
import type { LodgeEvent, Member, AttendanceStatus, AttendanceResponseStatus, VisitorAttendance, PermanentVisitorAttendance, AttendancePercentage } from '@/types';
import {
  Users,
  Search,
  Check,
  X,
  Plus,
  Save,
  User,
  Building2,
  MapPin,
  Clock3,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Edit,
  Trash2,
} from 'lucide-react';
import { Modal } from '@/components/shared/Modal';
import { AppleSelect } from '@/components/shared/AppleSelect';
import { AppleInput } from '@/components/shared/AppleInput';
import { AppleEmoji } from '@/components/shared/AppleEmoji';
import { formatDateSpanish, formatTime12, formatTimeRange12, normalizeDateOnly } from '@/lib/dateUtils';
import { getLocalIsoDate } from '@/domain/dashboardStats';
import { toast } from 'sonner';
import { useRealtimeRefresh } from '@/hooks/useRealtimeRefresh';
import { ErrorState } from '@/components/shared/ErrorState';
import { cn } from '@/lib/utils';

export function AttendancePage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [meetings, setMeetings] = useState<LodgeEvent[]>([]);
  const [selectedEventId, setSelectedEventId] = useState<string>('');
  const [selectedSegmentId, setSelectedSegmentId] = useState<string>('');
  const [members, setMembers] = useState<Member[]>([]);
  const [attendanceHistory, setAttendanceHistory] = useState<Pick<import('@/types').AttendanceRecord, 'eventId' | 'memberId' | 'status'>[]>([]);
  const [attendanceMap, setAttendanceMap] = useState<Record<string, AttendanceStatus>>({});
  const [excuseReasons, setExcuseReasons] = useState<Record<string, string>>({});
  const [excuseSubmittedAt, setExcuseSubmittedAt] = useState<Record<string, string>>({});
  const [memberResponses, setMemberResponses] = useState<Record<string, AttendanceResponseStatus>>({});
  const [memberResponseReasons, setMemberResponseReasons] = useState<Record<string, string>>({});
  const [memberResponseSubmittedAt, setMemberResponseSubmittedAt] = useState<Record<string, string>>({});
  const [memberMeetingResponses, setMemberMeetingResponses] = useState<Record<string, AttendanceResponseStatus>>({});
  const [editingExcuseMemberId, setEditingExcuseMemberId] = useState<string | null>(null);
  const [viewingExcuse, setViewingExcuse] = useState<{ memberName: string; reason: string } | null>(null);
  const [excuseDraft, setExcuseDraft] = useState('');
  const [visitors, setVisitors] = useState<VisitorAttendance[]>([]);
  const [permanentVisitor, setPermanentVisitor] = useState<PermanentVisitorAttendance | null>(null);
  const [permanentVisitorName, setPermanentVisitorName] = useState('');
  const [isSavingPermanentVisitor, setIsSavingPermanentVisitor] = useState(false);
  const [searchMember, setSearchMember] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [pendingAttendanceEvents, setPendingAttendanceEvents] = useState<LodgeEvent[]>([]);
  const [savedAttendanceKeys, setSavedAttendanceKeys] = useState<Record<string, boolean>>({});
  const [attendanceCalendarDate, setAttendanceCalendarDate] = useState(() => {
    const today = new Date();
    return new Date(today.getFullYear(), today.getMonth(), 1);
  });
  const [showAttendanceCalendar, setShowAttendanceCalendar] = useState(false);
  const [showAttendancePercentagesModal, setShowAttendancePercentagesModal] = useState(false);
  const [attendancePercentageSearch, setAttendancePercentageSearch] = useState('');
  const [showOwnAttendanceDetailModal, setShowOwnAttendanceDetailModal] = useState(false);
  const [attendanceDetailMemberId, setAttendanceDetailMemberId] = useState<string | null>(null);
  const [dayEventChoices, setDayEventChoices] = useState<LodgeEvent[]>([]);
  const [copyingAttendance, setCopyingAttendance] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Modal para registrar un visitante únicamente en la actividad actual.
  const [showAddPersonModal, setShowAddPersonModal] = useState(false);
  const [personName, setPersonName] = useState('');
  const [personLodge, setPersonLodge] = useState('');
  const [personNotes, setPersonNotes] = useState('');
  const [editingVisitorId, setEditingVisitorId] = useState<string | null>(null);

  const canManageAttendance = user?.profile?.roleId === 'vm'
    || user?.profile?.roleId === 'sec'
    || user?.profile?.technicalRole === 'admin'
    || user?.profile?.technicalRole === 'secretary';
  const canViewExcuseReasons = user?.profile?.roleId === 'sec'
    || user?.profile?.roleId === 'vm'
    || user?.profile?.technicalRole === 'admin'
    || user?.profile?.technicalRole === 'secretary';

  const isOwnMember = useCallback((member: Member): boolean => (
    Boolean(user?.memberId && user.memberId === member.id) ||
    Boolean(user?.email && member.email && user.email.toLowerCase() === member.email.toLowerCase()) ||
    Boolean(
      user?.displayName &&
      `${member.firstName} ${member.lastName}`.trim().toLowerCase() === user.displayName.trim().toLowerCase()
    )
  ), [user?.displayName, user?.email, user?.memberId]);

  const loadInitial = async () => {
    try {
      const [evList, memList, history] = await Promise.all([
        eventService.getAllEvents(),
        memberService.getAllMembers(false),
        attendanceService.getAttendanceHistory(),
      ]);
      // El registro oficial de asistencia de esta sección corresponde
      // únicamente a las tenidas de Logia UF21. Las actividades de otros
      // cuerpos y reuniones de Maestros no deben aparecer aquí.
      const attendanceEvents = evList.filter((e) => (
        e.status !== 'cancelada'
        && e.bodyId === 'uf21'
        && e.eventCategory === 'tenida'
      ));
      setMeetings(attendanceEvents);
      setMembers(memList);
      setAttendanceHistory(history);
      if (canManageAttendance && attendanceEvents[0]) {
        const configuredPermanentVisitor = await attendanceService.getPermanentVisitorForEvent(attendanceEvents[0].id).catch(() => null);
        setPermanentVisitor(configuredPermanentVisitor);
        setPermanentVisitorName(configuredPermanentVisitor?.fullName || '');
      }
      setLoadError(null);
    } catch {
      toast.error('Error al cargar datos de asistencia');
      setLoadError('No se pudieron cargar los eventos o miembros. Revisa tu conexión e inténtalo nuevamente.');
    }
  };

  const loadAttendanceForSelected = useCallback(async (eventId: string, segmentId: string, currentMembers: Member[]) => {
    if (!segmentId) return;
    try {
      const ownMember = currentMembers.find((member) => isOwnMember(member));
      const [recordsResult, responsesResult, visitorsResult, historicalReasonsResult, permanentVisitorResult] = await Promise.allSettled([
        attendanceService.getAttendanceForEvent(eventId, segmentId, {
          canViewExcuseReasons,
          memberId: ownMember?.id,
        }),
        attendanceService.getResponsesForEvent(eventId, segmentId, {
          canViewAll: canManageAttendance,
          memberId: ownMember?.id,
        }),
        attendanceService.getVisitorsForEvent(eventId),
        canViewExcuseReasons
          ? attendanceService.getHistoricalExcuseReasonsForEvent(eventId, currentMembers.map((member) => member.id))
          : Promise.resolve({}),
        canManageAttendance
          ? attendanceService.getPermanentVisitorForEvent(eventId)
          : Promise.resolve(null),
      ]);
      if (recordsResult.status === 'rejected') {
        throw recordsResult.reason;
      }
      const records = recordsResult.value;
      const responses = responsesResult.status === 'fulfilled' ? responsesResult.value : [];
      const visList = visitorsResult.status === 'fulfilled' ? visitorsResult.value : [];
      const historicalReasons: Record<string, string> = historicalReasonsResult.status === 'fulfilled'
        ? historicalReasonsResult.value as Record<string, string>
        : {};
      if (responsesResult.status === 'rejected') {
        console.warn('No se pudieron cargar las respuestas personales de asistencia:', responsesResult.reason);
      }
      if (visitorsResult.status === 'rejected') {
        console.warn('No se pudieron cargar los visitantes de la actividad:', visitorsResult.reason);
      }
      const map: Record<string, AttendanceStatus> = {};
      const reasons: Record<string, string> = {};
      const submitted: Record<string, string> = {};
      const responseMap: Record<string, AttendanceResponseStatus> = {};
      const responseReasons: Record<string, string> = {};
      const responseSubmitted: Record<string, string> = {};
      currentMembers.forEach((m) => {
        const rec = records.find((r) => r.memberId === m.id);
        map[m.id] = rec ? rec.status : 'ausente';
        if (rec?.excuseReason) reasons[m.id] = rec.excuseReason;
        if (rec?.excuseSubmittedAt) submitted[m.id] = rec.excuseSubmittedAt;
      });
      responses.forEach((response) => {
        responseMap[response.memberId] = response.status;
        if (response.excuseReason) responseReasons[response.memberId] = response.excuseReason;
        if (response.submittedAt) responseSubmitted[response.memberId] = response.submittedAt;
      });
      // Si una respuesta posterior dejó vacío el motivo, conservar visible el
      // último motivo que el hermano sí escribió en el historial.
      Object.entries(historicalReasons).forEach(([memberId, reason]) => {
        if (!reasons[memberId] && !responseReasons[memberId]) responseReasons[memberId] = reason;
      });
      setAttendanceMap(map);
      setSavedAttendanceKeys((prev) => ({
        ...prev,
        [`${eventId}:${segmentId}`]: records.length > 0,
      }));
      setExcuseReasons(reasons);
      setExcuseSubmittedAt(submitted);
      setMemberResponses(responseMap);
      setMemberResponseReasons(responseReasons);
      setMemberResponseSubmittedAt(responseSubmitted);
      // No modificar aquí el modal de excusa. Al seleccionar una actividad,
      // esta carga ocurre después del clic del hermano y no debe cerrar el
      // modal que acaba de abrirse.
      setVisitors(visList);
      const configuredPermanentVisitor = permanentVisitorResult.status === 'fulfilled' ? permanentVisitorResult.value : null;
      setPermanentVisitor(configuredPermanentVisitor);
      setPermanentVisitorName(configuredPermanentVisitor?.fullName || '');
    } catch {
      console.error('Error cargando asistencia del evento');
      setLoadError('No se pudo cargar la lista de asistencia de esta actividad. Puedes reintentar.');
    }
  }, [canManageAttendance, canViewExcuseReasons, isOwnMember]);

  useEffect(() => {
    void loadInitial();
  }, []);

  useRealtimeRefresh(() => {
    void loadInitial();
    if (selectedEventId && !hasUnsavedChanges) {
      void loadAttendanceForSelected(selectedEventId, selectedSegmentId, members);
    }
  });

  // Cargar asistencia del evento seleccionado
  useEffect(() => {
    if (hasUnsavedChanges) return;
    if (!selectedEventId) {
      setAttendanceMap({});
      setVisitors([]);
      setSelectedSegmentId('');
      return;
    }

    void loadAttendanceForSelected(selectedEventId, selectedSegmentId, members);
  }, [selectedEventId, selectedSegmentId, members, hasUnsavedChanges, loadAttendanceForSelected]);

  // Reuniones culminadas que todavía no tienen asistencia oficial guardada.
  useEffect(() => {
    if (!canManageAttendance || meetings.length === 0) {
      setPendingAttendanceEvents([]);
      return;
    }

    let cancelled = false;
    const loadPendingAttendance = async () => {
      const now = Date.now();
      const candidates = meetings.filter((event) => {
        if (event.status === 'cancelada' || !event.degreeSegments?.[0]) return false;
        const eventStart = new Date(`${event.startDate}T${event.startTime || '23:59:59'}-05:00`).getTime();
        return event.status === 'celebrada' || (!Number.isNaN(eventStart) && eventStart <= now);
      });
      const results = await Promise.allSettled(candidates.map(async (event) => {
        const segmentId = event.degreeSegments?.[0]?.id;
        if (!segmentId) return null;
        const records = await attendanceService.getAttendanceForEvent(event.id, segmentId);
        return { event, hasRecords: records.length > 0 };
      }));
      if (cancelled) return;
      const evaluatedEvents = results
        .filter((result): result is PromiseFulfilledResult<{ event: LodgeEvent; hasRecords: boolean } | null> => result.status === 'fulfilled')
        .map((result) => result.value)
        .filter((result): result is { event: LodgeEvent; hasRecords: boolean } => Boolean(result));
      const sortEvents = (items: LodgeEvent[]) => items.sort((a, b) => `${a.startDate}T${a.startTime || ''}`.localeCompare(`${b.startDate}T${b.startTime || ''}`));
      setPendingAttendanceEvents(sortEvents(
        evaluatedEvents
          .filter((result) => !result.hasRecords)
          .map((result) => result.event)
      ));
    };
    void loadPendingAttendance();
    return () => { cancelled = true; };
  }, [canManageAttendance, meetings]);

  // Mantiene los contadores y estados sincronizados entre dispositivos aunque
  // el canal realtime tarde o no esté disponible en el navegador.
  useEffect(() => {
    if (!selectedEventId || !selectedSegmentId || members.length === 0 || hasUnsavedChanges) return undefined;
    const intervalId = window.setInterval(() => {
      void loadAttendanceForSelected(selectedEventId, selectedSegmentId, members);
    }, 5000);
    return () => window.clearInterval(intervalId);
  }, [selectedEventId, selectedSegmentId, members, hasUnsavedChanges, loadAttendanceForSelected]);

  const selectedEvent = useMemo(() => {
    return meetings.find((m) => m.id === selectedEventId);
  }, [meetings, selectedEventId]);

  const permanentVisitorConfigEvent = useMemo(
    () => selectedEvent || meetings[0],
    [meetings, selectedEvent],
  );

  const sameDayMeetings = useMemo(() => (
    selectedEvent
      ? meetings.filter((event) => event.id !== selectedEvent.id && event.startDate === selectedEvent.startDate)
      : []
  ), [meetings, selectedEvent]);

  const copyAttendanceToSameDay = useCallback(async () => {
    const target = sameDayMeetings[0];
    if (!selectedEvent || !selectedSegmentId || !target || copyingAttendance) return;
    const targetSegment = target.degreeSegments?.find((segment) => segment.degree === selectedEvent.degreeSegments?.find((item) => item.id === selectedSegmentId)?.degree)
      || target.degreeSegments?.[0];
    if (!targetSegment) {
      toast.error('La otra tenida no tiene un tramo de asistencia compatible.');
      return;
    }
    setCopyingAttendance(true);
    try {
      const count = await attendanceService.copyAttendanceToEvent(selectedEvent.id, selectedSegmentId, target.id, targetSegment.id, { id: user?.id, email: user?.email });
      toast.success(`Asistencia aplicada a ${target.title} (${count} registros).`);
      window.dispatchEvent(new CustomEvent('logia:data-changed', { detail: { table: 'attendance', event: 'CHANGE', eventId: target.id } }));
    } catch {
      toast.error('No se pudo aplicar la asistencia a la otra tenida.');
    } finally {
      setCopyingAttendance(false);
    }
  }, [copyingAttendance, sameDayMeetings, selectedEvent, selectedSegmentId, user?.email, user?.id]);

  const attendancePercentages = useMemo<Record<string, AttendancePercentage>>(() => {
    const completedMeetingIds = new Set(
      meetings
        .filter((event) => event.bodyId === 'uf21' && event.eventCategory === 'tenida' && event.status === 'celebrada')
        .map((event) => event.id)
    );
    const memberMeetings = new Map<string, Map<string, AttendanceStatus>>();

    attendanceHistory.forEach((record) => {
      if (!completedMeetingIds.has(record.eventId)) return;
      const meetingsForMember = memberMeetings.get(record.memberId) || new Map<string, AttendanceStatus>();
      const previousStatus = meetingsForMember.get(record.eventId);
      if (!previousStatus || record.status === 'presente') {
        meetingsForMember.set(record.eventId, record.status);
      }
      memberMeetings.set(record.memberId, meetingsForMember);
    });

    const percentages = Object.fromEntries(
      members.map((member) => [member.id, { percentage: 0, recordedMeetings: 0 }])
    );
    Object.assign(percentages, Object.fromEntries(
      [...memberMeetings.entries()].map(([memberId, records]) => {
        const present = [...records.values()].filter((status) => status === 'presente').length;
        // El denominador es el total de tenidas UF21 celebradas del período,
        // no solamente las filas que tengan un registro explícito. La ausencia
        // por defecto también cuenta como convocada; por eso, por ejemplo,
        // 2 presentes de 9 tenidas debe mostrar 22%.
        return [memberId, {
          percentage: completedMeetingIds.size > 0 ? Math.round((present / completedMeetingIds.size) * 100) : 0,
          recordedMeetings: completedMeetingIds.size,
        }];
      })
    ));
    return percentages;
  }, [attendanceHistory, meetings, members]);

  const ownMember = useMemo(
    () => members.find((member) => isOwnMember(member)),
    [isOwnMember, members]
  );
  const ownAttendancePercentage = ownMember ? attendancePercentages[ownMember.id] : undefined;
  const attendanceDetailMember = useMemo(
    () => members.find((member) => member.id === attendanceDetailMemberId) || ownMember,
    [attendanceDetailMemberId, members, ownMember]
  );
  const attendanceDetailPercentage = attendanceDetailMember
    ? attendancePercentages[attendanceDetailMember.id]
    : undefined;
  const attendanceDetailDetails = useMemo(() => {
    if (!attendanceDetailMember) return [];
    const completedMeetings = meetings
      .filter((event) => event.bodyId === 'uf21' && event.eventCategory === 'tenida' && event.status === 'celebrada')
      .sort((a, b) => `${b.startDate}T${b.startTime || ''}`.localeCompare(`${a.startDate}T${a.startTime || ''}`));
    const statusByEvent = new Map<string, AttendanceStatus>();
    attendanceHistory.forEach((record) => {
      if (record.memberId !== attendanceDetailMember.id) return;
      const previous = statusByEvent.get(record.eventId);
      if (!previous || record.status === 'presente') statusByEvent.set(record.eventId, record.status);
    });
    return completedMeetings.map((event) => ({
      event,
      status: statusByEvent.get(event.id) || 'ausente' as AttendanceStatus,
    }));
  }, [attendanceDetailMember, attendanceHistory, meetings]);

  const filteredAttendanceMembers = useMemo(() => {
    const query = attendancePercentageSearch.trim().toLowerCase();
    if (!query) return members;
    return members.filter((member) => (
      `${member.firstName} ${member.lastName}`.toLowerCase().includes(query)
    ));
  }, [attendancePercentageSearch, members]);

  const memberMeetingCards = useMemo(() => {
    const now = Date.now();
    return meetings
      .filter((event) => {
        if (event.status !== 'programada' && event.status !== 'convocada') return false;
        const eventStart = new Date(`${event.startDate}T${event.startTime || '23:59:59'}-05:00`).getTime();
        return !Number.isNaN(eventStart) && eventStart > now;
      })
      .sort((a, b) => `${a.startDate}T${a.startTime || ''}`.localeCompare(`${b.startDate}T${b.startTime || ''}`));
  }, [meetings]);

  const getMemberMeetingResponseKey = useCallback((eventId: string, segmentId: string, memberId: string) => (
    `${eventId}:${segmentId}:${memberId}`
  ), []);

  useEffect(() => {
    if (canManageAttendance) return;
    const ownMember = members.find((member) => isOwnMember(member));
    if (!ownMember || memberMeetingCards.length === 0) {
      setMemberMeetingResponses({});
      return;
    }

    let cancelled = false;
    const loadMemberResponses = async () => {
      const results = await Promise.allSettled(
        memberMeetingCards.map(async (event) => {
          const segmentId = event.degreeSegments?.[0]?.id;
          if (!segmentId) return null;
          const responses = await attendanceService.getResponsesForEvent(event.id, segmentId, { memberId: ownMember.id });
          const response = responses.find((item) => item.memberId === ownMember.id);
          return response ? { key: getMemberMeetingResponseKey(event.id, segmentId, ownMember.id), status: response.status } : null;
        })
      );
      if (cancelled) return;
      const next: Record<string, AttendanceResponseStatus> = {};
      results.forEach((result) => {
        if (result.status === 'fulfilled' && result.value) next[result.value.key] = result.value.status;
      });
      setMemberMeetingResponses(next);
    };
    void loadMemberResponses();
    return () => { cancelled = true; };
  }, [canManageAttendance, getMemberMeetingResponseKey, isOwnMember, memberMeetingCards, members]);

  const filteredMembers = useMemo(() => {
    if (!searchMember.trim()) return members;
    const q = searchMember.toLowerCase();
    return members.filter(
      (m) =>
        m.firstName.toLowerCase().includes(q) ||
        m.lastName.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q)
    );
  }, [members, searchMember]);

  const isBeforeSelectedEvent = (): boolean => {
    if (!selectedEvent) return false;
    const eventStart = new Date(`${selectedEvent.startDate}T${selectedEvent.startTime || '23:59:59'}-05:00`);
    return !Number.isNaN(eventStart.getTime()) && Date.now() < eventStart.getTime();
  };

  const handleStatusToggle = (memberId: string, status: AttendanceStatus) => {
    if (!canManageAttendance) return;
    if (status === 'excusa') {
      if (editingExcuseMemberId === memberId) return;
      setEditingExcuseMemberId(memberId);
      setExcuseDraft(excuseReasons[memberId] || memberResponseReasons[memberId] || '');
      return;
    }
    const nextMap = {
      ...attendanceMap,
      [memberId]: status,
    };
    setAttendanceMap(() => nextMap);
    setHasUnsavedChanges(true);

    setExcuseReasons((prev) => {
      const next = { ...prev };
      delete next[memberId];
      return next;
    });

    toast.info('Cambio pendiente. Pulsa “Guardar cambios” para registrarlo.');
  };

  const handleMemberResponseToggle = async (memberId: string, status: 'presente' | 'excusa') => {
    const member = members.find((candidate) => candidate.id === memberId);
    if (!member || !isOwnMember(member) || !selectedEventId || !selectedSegmentId) return;
    if (status === 'excusa' && editingExcuseMemberId === memberId) return;
    try {
      if (status === 'presente') {
        await attendanceService.saveMemberConfirmation(selectedEventId, selectedSegmentId, memberId, {
          id: user?.id,
          email: user?.email,
        });
        setMemberResponses((prev) => ({ ...prev, [memberId]: 'confirmada' }));
        setMemberResponseReasons((prev) => {
          const next = { ...prev };
          delete next[memberId];
          return next;
        });
        toast.success('Aviso de asistencia enviado. Secretaría registrará la asistencia oficial.');
      } else {
        setEditingExcuseMemberId(memberId);
        setExcuseDraft(memberResponseReasons[memberId] || '');
      }
    } catch {
      toast.error('No se pudo guardar tu respuesta.');
    }
  };

  const handleMemberMeetingResponse = async (event: LodgeEvent, status: 'presente' | 'excusa') => {
    const member = members.find((candidate) => isOwnMember(candidate));
    const segmentId = event.degreeSegments?.[0]?.id;
    if (!member || !segmentId) {
      toast.error('La reunión todavía no tiene un tramo de grado configurado.');
      return;
    }
    if (status === 'excusa' && editingExcuseMemberId === member.id) return;

    setSelectedEventId(event.id);
    setSelectedSegmentId(segmentId);
    const responseKey = getMemberMeetingResponseKey(event.id, segmentId, member.id);
    const currentResponse = memberMeetingResponses[responseKey];
    try {
      if (currentResponse === (status === 'presente' ? 'confirmada' : 'excusa')) {
        await attendanceService.clearMemberAttendance(event.id, segmentId, member.id, {
          id: user?.id,
          email: user?.email,
        });
        setMemberMeetingResponses((prev) => {
          const next = { ...prev };
          delete next[responseKey];
          return next;
        });
        setMemberResponses((prev) => {
          const next = { ...prev };
          delete next[member.id];
          return next;
        });
        if (currentResponse === 'excusa') {
          setEditingExcuseMemberId(null);
          setExcuseDraft('');
        }
        toast.success('Respuesta retirada. La asistencia oficial no fue modificada.');
        return;
      }
      if (status === 'presente') {
        await attendanceService.saveMemberConfirmation(event.id, segmentId, member.id, {
          id: user?.id,
          email: user?.email,
        });
        setMemberMeetingResponses((prev) => ({ ...prev, [responseKey]: 'confirmada' }));
        setMemberResponses((prev) => ({ ...prev, [member.id]: 'confirmada' }));
        toast.success('Aviso de asistencia enviado. Secretaría registrará la asistencia oficial.');
      } else {
        // No guardar una excusa vacía. Primero se solicita el motivo y solo
        // handleSaveExcuse crea la respuesta cuando el hermano la confirma.
        setEditingExcuseMemberId(member.id);
        setExcuseDraft(memberResponseReasons[member.id] || '');
      }
    } catch {
      toast.error('No se pudo guardar tu respuesta.');
    }
  };

  const handleMarkAllPresent = () => {
    const updated: Record<string, AttendanceStatus> = {};
    members.forEach((m) => {
      updated[m.id] = 'presente';
    });
    setAttendanceMap(updated);
    setHasUnsavedChanges(true);
    toast.info('Se han marcado todos los hermanos presentes.');
  };

  const handleSaveAttendance = async () => {
    if (!selectedEventId || !selectedSegmentId) return;
    setIsSaving(true);
    try {
      const records = Object.entries(attendanceMap).map(([memberId, status]) => ({
        memberId,
        status,
        excuseReason: excuseReasons[memberId] || memberResponseReasons[memberId],
      }));
      const missingExcuse = records.find((record) => record.status === 'excusa' && !record.excuseReason?.trim());
      if (missingExcuse) {
        setEditingExcuseMemberId(missingExcuse.memberId);
        setExcuseDraft('');
        toast.error('Toda excusa debe tener un motivo antes de guardar.');
        return;
      }

      await attendanceService.saveAttendanceBatch(selectedEventId, selectedSegmentId, records, {
        id: user?.id,
        email: user?.email,
      });

      setHasUnsavedChanges(false);
      setSavedAttendanceKeys((prev) => ({
        ...prev,
        [`${selectedEventId}:${selectedSegmentId}`]: true,
      }));
      setPendingAttendanceEvents((prev) => prev.filter((event) => event.id !== selectedEventId));
      void loadInitial();
      toast.success('Lista de asistencia guardada correctamente.');
    } catch {
      toast.error('Error al guardar la asistencia');
    } finally {
      setIsSaving(false);
    }
  };

  const handleOpenExcuseEditor = (memberId: string) => {
    const member = members.find((candidate) => candidate.id === memberId);
    const currentResponseStatus = canManageAttendance
      ? attendanceMap[memberId]
      : memberResponses[memberId] === 'excusa' ? 'excusa' : undefined;
    if (!member || !isOwnMember(member) || currentResponseStatus !== 'excusa') return;
    const submittedAt = canManageAttendance ? excuseSubmittedAt[memberId] : memberResponseSubmittedAt[memberId];
    if (submittedAt && Date.now() >= new Date(submittedAt).getTime() + 24 * 60 * 60 * 1000) {
      toast.info('El plazo de 24 horas para editar esta excusa ya venció.');
      return;
    }
    setEditingExcuseMemberId(memberId);
    setExcuseDraft(canManageAttendance ? excuseReasons[memberId] || '' : memberResponseReasons[memberId] || '');
  };

  const handleSaveExcuse = async (memberId: string) => {
    const member = members.find((candidate) => candidate.id === memberId);
    if (!selectedEventId || !selectedSegmentId || !member || !excuseDraft.trim()) return;
    if (canManageAttendance) {
      setAttendanceMap((prev) => ({ ...prev, [memberId]: 'excusa' }));
      setExcuseReasons((prev) => ({ ...prev, [memberId]: excuseDraft.trim() }));
      setHasUnsavedChanges(true);
      setEditingExcuseMemberId(null);
      setExcuseDraft('');
      toast.info('Motivo registrado. Pulsa “Guardar cambios” para confirmar la asistencia.');
      return;
    }
    if (!isOwnMember(member)) return;
    try {
      await attendanceService.saveMemberExcuse(selectedEventId, selectedSegmentId, memberId, excuseDraft, {
        id: user?.id,
        email: user?.email,
      });
      setMemberResponses((prev) => ({ ...prev, [memberId]: 'excusa' }));
      setMemberResponseReasons((prev) => ({ ...prev, [memberId]: excuseDraft.trim() }));
      setMemberResponseSubmittedAt((prev) => ({
        ...prev,
        [memberId]: prev[memberId] || new Date().toISOString(),
      }));
      setEditingExcuseMemberId(null);
      setExcuseDraft('');
      toast.success('Excusa guardada correctamente.');
    } catch {
      toast.error('No se pudo guardar la excusa.');
    }
  };

  const resetPersonModal = () => {
    setShowAddPersonModal(false);
    setEditingVisitorId(null);
    setPersonName('');
    setPersonLodge('');
    setPersonNotes('');
  };

  const openEditVisitor = (visitor: VisitorAttendance) => {
    setEditingVisitorId(visitor.id);
    setPersonName(visitor.fullName);
    setPersonLodge(visitor.lodge);
    setPersonNotes(visitor.notes || '');
    setShowAddPersonModal(true);
  };

  const handleRemoveVisitor = async (visitor: VisitorAttendance) => {
    if (!window.confirm(`¿Eliminar al visitante ${visitor.fullName} de esta tenida?`)) return;
    try {
      await attendanceService.removeVisitor(visitor.id, { id: user?.id, email: user?.email });
      setVisitors((prev) => prev.filter((candidate) => candidate.id !== visitor.id));
      toast.success('Visitante eliminado de esta tenida.');
    } catch {
      toast.error('No se pudo eliminar el visitante.');
    }
  };

  const handleSavePermanentVisitorName = async () => {
    if (!permanentVisitorConfigEvent?.id || !permanentVisitorName.trim()) {
      toast.error('Coloque el nombre del Gran Visitador Permanente.');
      return;
    }
    setIsSavingPermanentVisitor(true);
    try {
      const saved = await attendanceService.savePermanentVisitorName(permanentVisitorConfigEvent.id, permanentVisitorName, {
        id: user?.id,
        email: user?.email,
      });
      setPermanentVisitor(saved);
      setPermanentVisitorName(saved.fullName);
      toast.success('Gran Visitador Permanente configurado para el período.');
    } catch {
      toast.error('No se pudo configurar el Gran Visitador Permanente.');
    } finally {
      setIsSavingPermanentVisitor(false);
    }
  };

  const handlePermanentVisitorAttendance = async (attended: boolean) => {
    if (!permanentVisitorConfigEvent?.id || !permanentVisitor) return;
    try {
      await attendanceService.setPermanentVisitorAttendance(permanentVisitorConfigEvent.id, attended, {
        id: user?.id,
        email: user?.email,
      });
      setPermanentVisitor((current) => current ? { ...current, attended } : current);
      toast.success(attended ? 'Gran Visitador Permanente marcado como presente.' : 'Gran Visitador Permanente marcado como ausente.');
    } catch {
      toast.error('No se pudo guardar la asistencia del Gran Visitador Permanente.');
    }
  };

  const handleDeletePermanentVisitor = async () => {
    if (!permanentVisitorConfigEvent?.id || !permanentVisitor) return;
    if (!window.confirm(`¿Eliminar a ${permanentVisitor.fullName} como Gran Visitador Permanente de este período?`)) return;
    setIsSavingPermanentVisitor(true);
    try {
      await attendanceService.deletePermanentVisitor(permanentVisitorConfigEvent.id, {
        id: user?.id,
        email: user?.email,
      });
      setPermanentVisitor(null);
      setPermanentVisitorName('');
      toast.success('Gran Visitador Permanente eliminado.');
    } catch {
      toast.error('No se pudo eliminar el Gran Visitador Permanente.');
    } finally {
      setIsSavingPermanentVisitor(false);
    }
  };

  const handleAddPerson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEventId || !personName.trim()) return;

    try {
      if (editingVisitorId) {
        const updated = await attendanceService.updateVisitor(editingVisitorId, {
          fullName: personName,
          lodge: personLodge,
          degree: undefined,
          notes: personNotes,
        }, { id: user?.id, email: user?.email });
        setVisitors((prev) => prev.map((visitor) => visitor.id === updated.id ? updated : visitor));
        toast.success('Visitante actualizado correctamente.');
      } else {
        if (!personLodge.trim()) return;
        const created = await attendanceService.addVisitor(
          { eventId: selectedEventId, fullName: personName.trim(), lodge: personLodge.trim(), degree: undefined, notes: personNotes.trim() || undefined },
          { id: user?.id, email: user?.email }
        );
        setVisitors((prev) => [...prev, created]);
        toast.success(`Visitante registrado: Q.·. H.·. ${created.fullName}`);
      }
      resetPersonModal();
    } catch {
      toast.error('Error al registrar visitante');
    }
  };

  // Cálculos en vivo
  const totalActive = members.length;
  const presentCount = Object.values(attendanceMap).filter((s) => s === 'presente').length;
  const excuseCount = Object.values(attendanceMap).filter((s) => s === 'excusa').length;
  const absentCount = totalActive - presentCount - excuseCount;
  const currentPercentage = totalActive > 0 ? Math.round((presentCount / totalActive) * 100) : 0;
  const attendanceKey = `${selectedEventId}:${selectedSegmentId}`;
  const attendanceIsSaved = Boolean(savedAttendanceKeys[attendanceKey]);
  const isEditingSavedAttendance = attendanceIsSaved && hasUnsavedChanges;
  const attendanceCalendarYear = attendanceCalendarDate.getFullYear();
  const attendanceCalendarMonth = attendanceCalendarDate.getMonth();
  const attendanceDaysInMonth = new Date(attendanceCalendarYear, attendanceCalendarMonth + 1, 0).getDate();
  const attendanceFirstDayIndex = new Date(attendanceCalendarYear, attendanceCalendarMonth, 1).getDay();
  const attendanceMonthNames = [
    'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
  ];
  const selectAttendanceEvent = (event: LodgeEvent) => {
    setHasUnsavedChanges(false);
    setSelectedSegmentId(event.degreeSegments?.[0]?.id || '');
    setSelectedEventId(event.id);
    setShowAttendanceCalendar(false);
    setDayEventChoices([]);
  };
  const handleAttendanceCalendarDayClick = (events: LodgeEvent[]) => {
    if (events.length === 1) {
      selectAttendanceEvent(events[0]);
    } else if (events.length > 1) {
      setDayEventChoices(events);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-6 px-4 pt-2.5 pb-6 sm:py-6 md:px-8 max-w-7xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
        <PageHeader
          title="Control de Asistencia"
          subtitle={canManageAttendance
            ? 'Toma y registro de hermanos activos'
            : 'Confirma tu asistencia o presenta una excusa. La asistencia oficial la registra Secretaría.'}
        />

        {ownAttendancePercentage && (
          <button
            type="button"
            onClick={() => {
              setAttendanceDetailMemberId(ownMember?.id || null);
              setShowOwnAttendanceDetailModal(true);
            }}
            className="w-full rounded-2xl border border-primary/15 bg-primary/[0.04] px-4 py-3 text-left transition-colors hover:border-primary/35 hover:bg-primary/[0.08] sm:min-w-[260px] sm:max-w-[340px]"
            aria-label="Ver detalle de mi asistencia a tenidas UF21"
          >
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-semibold text-ink-secondary">Mi asistencia a tenidas UF21</span>
              <span className="text-lg font-bold text-primary">{ownAttendancePercentage.percentage}%</span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-primary/10" role="progressbar" aria-label="Porcentaje de asistencia a tenidas UF21" aria-valuemin={0} aria-valuemax={100} aria-valuenow={ownAttendancePercentage.percentage}>
              <div
                className="h-full rounded-full bg-primary transition-all"
                style={{ width: `${ownAttendancePercentage.percentage}%` }}
              />
            </div>
            <p className="mt-1.5 text-[11px] text-ink-muted">
              {ownAttendancePercentage.recordedMeetings > 0
                ? `Basado en ${ownAttendancePercentage.recordedMeetings} tenida${ownAttendancePercentage.recordedMeetings === 1 ? '' : 's'} UF21 celebrada${ownAttendancePercentage.recordedMeetings === 1 ? '' : 's'}.`
                : 'Aún no hay tenidas UF21 celebradas registradas.'}
            </p>
            <p className="mt-2 text-[11px] font-semibold text-primary">Ver tenidas presentes y ausentes →</p>
          </button>
        )}

        {canManageAttendance && selectedEventId && (
          <div className="flex w-full sm:w-auto items-center gap-2">
            <button
              onClick={handleMarkAllPresent}
              className="flex-1 sm:flex-initial min-h-[40px] flex flex-row items-center justify-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-xs font-semibold text-ink-secondary hover:bg-surface-container transition-colors active:scale-95 cursor-pointer whitespace-nowrap flex-nowrap shrink-0"
            >
              <Check className="h-4 w-4 text-success shrink-0" />
              <span className="whitespace-nowrap">Todos presentes</span>
            </button>
            {attendanceIsSaved && !hasUnsavedChanges ? (
              <button
                type="button"
                onClick={() => setHasUnsavedChanges(true)}
                className="flex-1 sm:flex-initial min-h-[40px] flex flex-row items-center justify-center gap-1.5 rounded-xl border border-primary bg-surface px-3 sm:px-4 text-xs font-semibold text-primary hover:bg-primary/5 transition-colors active:scale-95 cursor-pointer whitespace-nowrap flex-nowrap shrink-0"
              >
                <Save className="h-4 w-4 shrink-0" />
                <span className="whitespace-nowrap">Editar</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSaveAttendance}
                disabled={isSaving}
                className="flex-1 sm:flex-initial min-h-[40px] flex flex-row items-center justify-center gap-1.5 rounded-xl bg-primary px-3 sm:px-4 text-xs font-semibold text-primary-foreground shadow-sm hover:bg-primary-pressed transition-colors disabled:opacity-60 active:scale-95 cursor-pointer whitespace-nowrap flex-nowrap shrink-0"
              >
                <Save className="h-4 w-4 shrink-0" />
                <span className="whitespace-nowrap">{isSaving ? 'Guardando…' : isEditingSavedAttendance ? 'Guardar cambios' : 'Guardar lista'}</span>
              </button>
            )}
            {sameDayMeetings.length > 0 && (
              <button
                type="button"
                onClick={() => void copyAttendanceToSameDay()}
                disabled={copyingAttendance}
                className="flex-1 sm:flex-initial min-h-[40px] rounded-xl border border-primary/25 bg-primary/[0.04] px-3 text-xs font-semibold text-primary hover:bg-primary/[0.08] disabled:opacity-60"
                title={`Aplicar a ${sameDayMeetings[0].title}`}
              >
                {copyingAttendance ? 'Aplicando…' : 'Aplicar a otra tenida del día'}
              </button>
            )}
          </div>
        )}
      </div>

      {canManageAttendance && !selectedEventId && members.length > 0 && (
        <section className="rounded-2xl border border-border bg-white p-4 shadow-xs sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="font-serif text-base font-bold text-ink">Asistencia a tenidas UF21</h3>
              <p className="mt-1 text-xs text-ink-muted">Consulta el resumen individual de los hermanos en una ventana aparte.</p>
            </div>
            <button
              type="button"
              onClick={() => setShowAttendancePercentagesModal(true)}
              className="inline-flex min-h-[40px] items-center justify-center rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground shadow-sm transition-colors hover:bg-primary-pressed"
            >
              Ver porcentajes · {members.length}
            </button>
          </div>
        </section>
      )}

      {canManageAttendance && (
        <section className="rounded-lg border border-primary/20 bg-primary/[0.03] px-3 py-2 shadow-card sm:px-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="shrink-0">
              <h2 className="font-serif text-base font-bold text-ink">Gran Visitador Permanente</h2>
              <p className="mt-0.5 text-[11px] text-ink-muted">Configure el nombre del período.</p>
            </div>
            <div className="flex w-full gap-2 sm:w-auto sm:min-w-[390px] sm:items-end">
              <div className="flex-1">
                <AppleInput
                  label="Nombre"
                  value={permanentVisitorName}
                  onChange={(event) => setPermanentVisitorName(event.target.value)}
                  placeholder="Ej. Q.·. H.·. Juan Pérez"
                />
              </div>
              <button
                type="button"
                onClick={() => void handleSavePermanentVisitorName()}
                disabled={isSavingPermanentVisitor || !permanentVisitorName.trim() || !permanentVisitorConfigEvent}
                className="min-h-[38px] rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-primary-pressed disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isSavingPermanentVisitor ? 'Guardando…' : 'Guardar nombre'}
              </button>
              {permanentVisitor && (
                <button
                  type="button"
                  onClick={() => void handleDeletePermanentVisitor()}
                  disabled={isSavingPermanentVisitor}
                  aria-label="Eliminar Gran Visitador Permanente"
                  className="min-h-[38px] rounded-lg border border-destructive/30 px-2.5 text-xs font-semibold text-destructive hover:bg-destructive/5 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
          <div className="mt-1 text-[11px]">
            {permanentVisitor ? (
              <span className="font-semibold text-success">Configurado: {permanentVisitor.fullName}</span>
            ) : (
              <span className="text-amber-700">Todavía no se ha configurado para este período.</span>
            )}
          </div>
        </section>
      )}

      {loadError && <ErrorState description={loadError} onRetry={() => {
        void loadInitial();
        if (selectedEventId && selectedSegmentId) void loadAttendanceForSelected(selectedEventId, selectedSegmentId, members);
      }} />}

      {/* Selector de Tenida estilo Apple */}
      {canManageAttendance && (meetings.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-white p-6 sm:p-8 text-center space-y-3 shadow-xs">
          <div className="flex justify-center">
            <AppleEmoji name="temple" size={32} />
          </div>
          <div>
            <h4 className="font-serif text-sm font-bold text-ink">
              No hay actividades agendadas en el Calendario
            </h4>
            <p className="text-xs text-ink-muted max-w-md mx-auto mt-1">
              Para registrar la asistencia de los hermanos, primero programa una actividad en el Calendario Masónico.
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('/app/calendario')}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground shadow-sm hover:bg-primary-pressed transition-colors cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>Ir al Calendario para Agendar</span>
          </button>
        </div>
      ) : (
        <div className="rounded-2xl border border-border bg-white p-4 sm:p-5 shadow-xs space-y-2">
          <label className="text-xs font-semibold text-ink block">
            Selecciona la actividad a registrar:
          </label>
          <button
            type="button"
            onClick={() => setShowAttendanceCalendar((current) => !current)}
            className="flex min-h-[50px] w-full items-center justify-between gap-3 rounded-xl border border-border bg-surface px-4 text-left text-sm text-ink transition-colors hover:border-primary"
          >
            <span className="flex min-w-0 items-center gap-2">
              {selectedEvent ? (
                <>
                  <AppleEmoji name={getBodyById(selectedEvent.bodyId).appleEmoji} size={18} />
                  <span className="truncate">{formatDateSpanish(selectedEvent.startDate)}{selectedEvent.startTime ? ` (${formatTime12(selectedEvent.startTime)})` : ''} — {selectedEvent.title}</span>
                </>
              ) : (
                <span className="text-ink-muted">Elige una actividad para registrar asistencia...</span>
              )}
            </span>
            {showAttendanceCalendar ? <ChevronLeft className="h-4 w-4 rotate-90 text-ink-muted" /> : <ChevronRight className="h-4 w-4 rotate-90 text-ink-muted" />}
          </button>

          {showAttendanceCalendar && (
            <div className="mt-3 rounded-2xl border border-border bg-surface p-4 sm:p-5">
              <div className="flex items-center justify-between border-b border-border pb-3">
                <h3 className="flex items-center gap-2 font-serif text-lg font-bold text-ink">
                  <CalendarDays className="h-5 w-5 text-primary" />
                  {attendanceMonthNames[attendanceCalendarMonth]} {attendanceCalendarYear}
                </h3>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label="Mes anterior"
                    onClick={() => setAttendanceCalendarDate(new Date(attendanceCalendarYear, attendanceCalendarMonth - 1, 1))}
                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-border text-ink hover:bg-surface-container"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Mes siguiente"
                    onClick={() => setAttendanceCalendarDate(new Date(attendanceCalendarYear, attendanceCalendarMonth + 1, 1))}
                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-border text-ink hover:bg-surface-container"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <div className="mt-3 grid grid-cols-7 text-center text-[11px] font-semibold text-ink-muted">
                {['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'].map((day) => <span key={day}>{day}</span>)}
              </div>
              <div className="mt-2 grid grid-cols-7 gap-1 sm:gap-2">
                {Array.from({ length: attendanceFirstDayIndex }).map((_, index) => (
                  <div key={`attendance-empty-${index}`} className="min-h-[60px] rounded-lg border border-transparent bg-surface-container-low/30 sm:min-h-[74px]" />
                ))}
                {Array.from({ length: attendanceDaysInMonth }).map((_, index) => {
                  const day = index + 1;
                  const dateStr = `${attendanceCalendarYear}-${String(attendanceCalendarMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                  const dayEvents = meetings.filter((event) => {
                    const start = normalizeDateOnly(event.startDate);
                    const end = normalizeDateOnly(event.endDate || event.startDate);
                    return start === dateStr || (dateStr >= start && dateStr <= end);
                  });
                  const hasEvents = dayEvents.length > 0;
                  return (
                    <div
                      key={dateStr}
                      role={hasEvents ? 'button' : undefined}
                      tabIndex={hasEvents ? 0 : -1}
                      onClick={() => handleAttendanceCalendarDayClick(dayEvents)}
                      onKeyDown={(event) => {
                        if (hasEvents && (event.key === 'Enter' || event.key === ' ')) {
                          event.preventDefault();
                          handleAttendanceCalendarDayClick(dayEvents);
                        }
                      }}
                      className={`min-h-[60px] rounded-xl border p-1.5 sm:min-h-[74px] ${hasEvents ? 'cursor-pointer border-primary/40 bg-primary/10 hover:bg-primary/15' : 'border-border bg-white'}`}
                    >
                      <span className={`flex h-6 w-6 items-center justify-center rounded-full text-xs ${hasEvents ? 'bg-primary font-bold text-primary-foreground' : 'text-ink-secondary'}`}>{day}</span>
                      {hasEvents && (
                        <div className="mt-1 space-y-1 overflow-hidden">
                          {dayEvents.slice(0, 2).map((event) => (
                            <span
                              key={event.id}
                              title={event.title}
                              className="flex w-full items-center gap-1 truncate rounded border border-primary/20 bg-white px-1 py-0.5 text-left text-[8px] leading-tight text-primary sm:text-[9px]"
                            >
                              <AppleEmoji name={getBodyById(event.bodyId).appleEmoji} size={11} />
                              <span className="truncate">{event.title}</span>
                            </span>
                          ))}
                          {dayEvents.length > 2 && <span className="block px-1 text-[8px] font-semibold text-ink-muted">+{dayEvents.length - 2} más</span>}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          {selectedEvent && (selectedEvent.degreeSegments?.length || 0) > 0 && (
            <div className="mt-3">
              <AppleSelect
                value={selectedSegmentId}
                onChange={(val) => {
                  setHasUnsavedChanges(false);
                  setSelectedSegmentId(val);
                }}
                label="Tramo / grado de la asistencia"
                options={(selectedEvent.degreeSegments || []).map((segment) => ({
                  value: segment.id,
                  label: segment.degree === 'aprendiz' ? 'Primer grado — Aprendiz' : segment.degree === 'companero' ? 'Segundo grado — Compañero' : 'Tercer grado — Maestro',
                  description: `Tramo ${segment.sequence} de la misma tenida`,
                }))}
              />
            </div>
          )}
          {selectedEvent && (
            <div className="pt-2 flex items-center justify-between text-xs text-ink-secondary">
              <span className="flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5 text-primary" /> Lugar: <strong className="text-ink">{selectedEvent.location}</strong></span>
              <span className="capitalize font-medium">Estado: <span className="text-primary">{selectedEvent.status}</span></span>
            </div>
          )}
        </div>
      ))}

      <Modal
        isOpen={dayEventChoices.length > 1}
        onClose={() => setDayEventChoices([])}
        title="Selecciona la reunión"
        subtitle="Hay más de una actividad programada para este día."
        maxWidth="sm"
      >
        <div className="space-y-2">
          {dayEventChoices.map((event) => (
            <button
              key={event.id}
              type="button"
              onClick={() => selectAttendanceEvent(event)}
              className="flex w-full items-start gap-3 rounded-xl border border-border bg-surface px-3 py-3 text-left transition-colors hover:border-primary hover:bg-surface-container-low"
            >
              <AppleEmoji name={getBodyById(event.bodyId).appleEmoji} size={24} />
              <span className="min-w-0 flex-1">
                <span className="block font-serif text-sm font-bold text-ink">{event.title}</span>
                <span className="mt-1 block text-xs text-ink-muted">
                  {formatTimeRange12(event.startTime, event.endTime) || 'Horario por confirmar'} · {event.location || 'Ubicación por confirmar'}
                </span>
              </span>
            </button>
          ))}
        </div>
      </Modal>

      <Modal
        isOpen={showOwnAttendanceDetailModal}
        onClose={() => {
          setShowOwnAttendanceDetailModal(false);
          setAttendanceDetailMemberId(null);
        }}
        title={attendanceDetailMember ? `Asistencia de ${attendanceDetailMember.firstName} ${attendanceDetailMember.lastName}` : 'Asistencia a tenidas UF21'}
        subtitle="Detalle de las tenidas celebradas y su registro oficial."
        maxWidth="lg"
      >
        <div className="mb-3 flex items-center justify-between rounded-xl bg-primary/[0.05] px-3 py-2.5">
          <span className="text-xs text-ink-secondary">Porcentaje de asistencia</span>
          <span className="text-lg font-bold text-primary">{attendanceDetailPercentage?.percentage || 0}%</span>
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          {(['presente', 'ausente', 'excusa'] as const).map((status) => {
            const count = attendanceDetailDetails.filter((item) => item.status === status).length;
            const label = status === 'presente' ? 'Presentes' : status === 'ausente' ? 'Ausentes' : 'Excusas';
            return (
              <div key={status} className="rounded-xl border border-border bg-surface px-3 py-2 text-center">
                <p className="text-[11px] text-ink-muted">{label}</p>
                <p className="mt-0.5 text-lg font-bold text-ink">{count}</p>
              </div>
            );
          })}
        </div>
        <div className="mt-4 max-h-[55vh] space-y-2 overflow-y-auto pr-1">
          {attendanceDetailDetails.length === 0 ? (
            <p className="py-8 text-center text-xs text-ink-muted">Aún no hay tenidas UF21 celebradas registradas.</p>
          ) : attendanceDetailDetails.map(({ event, status }) => (
            <div key={event.id} className="flex items-center justify-between gap-3 rounded-xl border border-border bg-white px-3 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-ink">{event.title}</p>
                <p className="mt-0.5 text-[11px] text-ink-muted">{formatDateSpanish(event.startDate)}{event.startTime ? ` · ${formatTime12(event.startTime)}` : ''}</p>
              </div>
              <span className={cn(
                'shrink-0 rounded-full px-2 py-1 text-[10px] font-bold uppercase',
                status === 'presente' ? 'bg-success/15 text-success' : status === 'excusa' ? 'bg-amber-100 text-amber-800' : 'bg-destructive/10 text-destructive'
              )}>
                {status === 'presente' ? 'Presente' : status === 'excusa' ? 'Excusa' : 'Ausente'}
              </span>
            </div>
          ))}
        </div>
      </Modal>

      <Modal
        isOpen={showAttendancePercentagesModal}
        onClose={() => {
          setShowAttendancePercentagesModal(false);
          setAttendancePercentageSearch('');
        }}
        title="Asistencia a tenidas UF21"
        subtitle="Resumen individual de las tenidas celebradas de Logia UF21."
        maxWidth="xl"
      >
        <div className="mb-3 flex items-center justify-between text-xs text-ink-muted">
          <span>Hermanos registrados</span>
          <span className="font-semibold text-ink">{members.length}</span>
        </div>
        <div className="relative mb-3">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
          <input
            value={attendancePercentageSearch}
            onChange={(event) => setAttendancePercentageSearch(event.target.value)}
            placeholder="Buscar hermano por nombre..."
            className="min-h-10 w-full rounded-xl border border-border bg-surface pl-9 pr-3 text-xs text-ink outline-none transition-colors focus:border-primary"
            aria-label="Buscar hermano en porcentajes de asistencia"
          />
        </div>
        <div className="grid max-h-[60vh] gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
          {filteredAttendanceMembers.map((member) => {
            const percentage = attendancePercentages[member.id] || { percentage: 0, recordedMeetings: 0 };
            return (
              <button
                key={member.id}
                type="button"
                onClick={() => {
                  setAttendanceDetailMemberId(member.id);
                  setShowOwnAttendanceDetailModal(true);
                }}
                className="rounded-xl border border-border/70 bg-surface px-3 py-2.5 text-left transition-colors hover:border-primary/40 hover:bg-primary/[0.04]"
                aria-label={`Ver asistencia detallada de ${member.firstName} ${member.lastName}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="min-w-0 truncate text-xs font-semibold text-ink" title={`${member.firstName} ${member.lastName}`}>
                    {member.firstName} {member.lastName}
                  </p>
                  <span className="shrink-0 text-xs font-bold text-primary">{percentage.percentage}%</span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-container" role="progressbar" aria-label={`Asistencia a tenidas UF21 de ${member.firstName} ${member.lastName}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percentage.percentage}>
                  <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${percentage.percentage}%` }} />
                </div>
                <p className="mt-1 text-[10px] text-ink-muted">
                  {percentage.recordedMeetings} reunión{percentage.recordedMeetings === 1 ? '' : 'es'} registrada{percentage.recordedMeetings === 1 ? '' : 's'}
                </p>
              </button>
            );
          })}
          {filteredAttendanceMembers.length === 0 && (
            <p className="col-span-full py-8 text-center text-xs text-ink-muted">
              No se encontró ningún hermano con ese nombre.
            </p>
          )}
        </div>
      </Modal>

      {canManageAttendance && !selectedEventId && pendingAttendanceEvents.length > 0 && (
        <section className="rounded-2xl border border-dashed border-border bg-white p-5 shadow-xs sm:p-6">
          <div className="mb-5 text-center">
            <h4 className="font-serif text-base font-bold text-ink">Registros pendientes</h4>
            <p className="mx-auto mt-1 max-w-md text-xs text-ink-muted">Estas reuniones todavía no tienen asistencia oficial guardada.</p>
          </div>
          <div className="grid gap-3 text-left sm:grid-cols-2 lg:grid-cols-3">
            {pendingAttendanceEvents.map((event) => (
              <button
                key={event.id}
                type="button"
                onClick={() => selectAttendanceEvent(event)}
                className="rounded-2xl border border-border bg-surface px-4 py-4 text-left transition-colors hover:border-primary hover:bg-surface-container-low"
              >
                <span className="flex items-start justify-between gap-3">
                  <span className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-ink-secondary">
                    <AppleEmoji name={getBodyById(event.bodyId).appleEmoji} size={24} />
                    {getBodyById(event.bodyId).shortName}
                  </span>
                  <span className="shrink-0 rounded-full bg-surface-container px-2.5 py-1 text-[10px] font-semibold uppercase text-ink-secondary">
                    {event.status === 'convocada' ? 'Convocada' : event.status === 'celebrada' ? 'Celebrada' : 'Programada'}
                  </span>
                </span>
                <span className="mt-3 block font-serif text-base font-bold text-ink">{event.title}</span>
                <span className="mt-2 flex items-center gap-1.5 text-[11px] text-ink-muted">
                  <Clock3 className="h-3.5 w-3.5 shrink-0 text-primary" />
                  {formatTimeRange12(event.startTime, event.endTime) || 'Horario por confirmar'}
                </span>
                <span className="mt-1 flex items-center gap-1.5 text-[11px] text-ink-muted">
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-primary" />
                  {event.location || 'Ubicación por confirmar'}
                </span>
                {event.notes?.trim() && (
                  <span className="mt-2 block text-[11px] italic leading-relaxed text-ink-muted">«{event.notes.trim()}»</span>
                )}
                <span className="mt-3 block border-t border-border pt-3 text-[11px] font-semibold text-primary">Abrir registro →</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {!canManageAttendance && (
        <section className="space-y-3">
          {memberMeetingCards.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-white p-8 text-center text-sm text-ink-muted">
              No hay reuniones próximas disponibles para responder.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {memberMeetingCards.map((event) => {
                const ownMember = members.find((member) => isOwnMember(member));
                const segmentId = event.degreeSegments?.[0]?.id || '';
                const response = ownMember && segmentId
                  ? memberMeetingResponses[getMemberMeetingResponseKey(event.id, segmentId, ownMember.id)]
                  : undefined;
                const body = getBodyById(event.bodyId);
                return (
                  <article key={event.id} className="rounded-2xl border border-border bg-white p-4 shadow-card">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <AppleEmoji name={body.appleEmoji} size={24} />
                        <div>
                          <h3 className="font-serif text-base font-bold text-ink">{event.title}</h3>
                          <p className="mt-1 text-xs text-ink-secondary">
                            {formatDateSpanish(event.startDate)}{event.startTime ? ` · ${formatTime12(event.startTime)}` : ''}
                          </p>
                          <p className="flex items-center gap-1 text-xs text-ink-muted"><MapPin className="h-3 w-3 text-primary shrink-0" /> {event.location}</p>
                        </div>
                      </div>
                      <span className="rounded-full bg-primary/10 px-2 py-1 text-[10px] font-semibold uppercase text-primary">
                        {event.status === 'convocada' ? 'Convocada' : 'Programada'}
                      </span>
                    </div>
                    <p className="mt-3 text-[11px] text-ink-muted">
                      {response === 'confirmada' ? 'Has indicado que asistirás.' : response === 'excusa' ? 'Has presentado una excusa.' : 'Aún no has respondido.'}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void handleMemberMeetingResponse(event, 'presente')}
                        className={`min-h-[36px] rounded-lg px-3 text-xs font-semibold ${response === 'confirmada' ? 'bg-success text-white' : 'border border-success/30 text-success hover:bg-success/10'}`}
                      >
                        {response === 'confirmada' ? 'Asistiré' : 'Confirmar asistencia'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleMemberMeetingResponse(event, 'excusa')}
                        className={`min-h-[36px] rounded-lg px-3 text-xs font-semibold ${response === 'excusa' ? 'bg-amber-600 text-white' : 'border border-amber-300 text-amber-700 hover:bg-amber-50'}`}
                      >
                        {response === 'excusa' ? 'Excusa presentada' : 'Presentar excusa'}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Contenido de asistencia: Solo cuando hay una tenida seleccionada */}
      {canManageAttendance && selectedEventId && (
        <>

      {/* Indicadores de Resumen */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-border bg-surface p-4 shadow-card">
          <span className="text-xs text-ink-muted">Presentes</span>
          <p className="mt-1 font-serif text-2xl font-bold text-success">{presentCount}</p>
        </div>
        <div className="rounded-xl border border-border bg-surface p-4 shadow-card">
          <span className="text-xs text-ink-muted">Con Excusa</span>
          <p className="mt-1 font-serif text-2xl font-bold text-amber-600">{excuseCount}</p>
        </div>
        <div className="rounded-xl border border-border bg-surface p-4 shadow-card">
          <span className="text-xs text-ink-muted">Ausentes</span>
          <p className="mt-1 font-serif text-2xl font-bold text-destructive">{absentCount}</p>
        </div>
        <div className="rounded-xl border border-border bg-surface p-4 shadow-card">
          <span className="text-xs text-ink-muted">% de Asistencia</span>
          <p className="mt-1 font-serif text-2xl font-bold text-primary">{currentPercentage}%</p>
        </div>
      </div>

      {/* Búsqueda y Lista de Hermanos */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 rounded-xl border border-border bg-surface shadow-card p-4 sm:p-5">
          <div className="flex items-center justify-between border-b border-border pb-3 mb-4">
            <h3 className="font-serif text-base font-bold text-ink flex items-center gap-2">
              <Users className="h-4 w-4 text-primary" /> Miembros del Taller
            </h3>
            <p className="mt-1 text-[11px] text-ink-muted">
              {canManageAttendance
                ? 'Esta lista es el registro oficial. Secretaría, el Venerable Maestro o el Administrador autorizado seleccionan quién asistió.'
                : 'Puedes enviar tu confirmación o presentar una excusa. Esta respuesta no modifica el registro oficial de asistencia.'}
            </p>
            <div className="relative w-48 sm:w-64">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-ink-muted" />
              <input
                value={searchMember}
                onChange={(e) => setSearchMember(e.target.value)}
                placeholder="Buscar hermano..."
                className="w-full rounded-lg border border-border bg-surface pl-8 pr-2 py-1.5 text-xs text-ink outline-none focus:border-primary"
              />
            </div>
          </div>

          <div className="divide-y divide-border/60">
            {filteredMembers.map((m) => {
              const responseStatus = memberResponses[m.id];
              const isOwn = isOwnMember(m);
              const currentStatus = canManageAttendance
                ? (attendanceMap[m.id] || 'ausente')
                : responseStatus === 'confirmada'
                  ? 'presente'
                  : responseStatus === 'excusa'
                    ? 'excusa'
                    : 'ausente';
              const currentExcuseSubmittedAt = canManageAttendance ? excuseSubmittedAt[m.id] : memberResponseSubmittedAt[m.id];
              return (
                <div
                  key={m.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between py-3 gap-2"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-9 w-9 items-center justify-center rounded-full bg-surface-container text-xs font-semibold text-ink-secondary">
                      {m.firstName[0]}
                      {m.lastName[0]}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <p className="text-xs sm:text-sm font-semibold text-ink">
                          {m.firstName} {m.lastName}
                        </p>
                      </div>
                      <p className="text-[11px] text-ink-muted uppercase">Grado: {m.roleId === 'vm' ? 'maestro' : m.degree || 'no informado'}</p>
                      {m.hasUserAccount === false && (
                        <span className="mt-1 inline-flex rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
                          Sin usuario
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Botones de estado: Presente, Excusa, Ausente */}
                  <div className="flex flex-col items-end gap-1.5 self-end sm:self-auto">
                    <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={!canManageAttendance && !isOwn}
                      onClick={() => canManageAttendance ? void handleStatusToggle(m.id, 'presente') : void handleMemberResponseToggle(m.id, 'presente')}
                      className={`min-h-[36px] px-2.5 rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors ${
                        currentStatus === 'presente'
                          ? 'bg-success text-white shadow-xs'
                          : 'border border-border text-ink-muted hover:bg-surface-container'
                      }`}
                    >
                      <Check className="h-3.5 w-3.5" /> Presente
                    </button>

                    <button
                      type="button"
                      disabled={(!canManageAttendance && !isOwn) || editingExcuseMemberId === m.id}
                      onClick={() => canManageAttendance ? void handleStatusToggle(m.id, 'excusa') : void handleMemberResponseToggle(m.id, 'excusa')}
                      className={`min-h-[36px] px-2.5 rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors ${
                        currentStatus === 'excusa'
                          ? 'bg-amber-600 text-white shadow-xs'
                          : 'border border-border text-ink-muted hover:bg-surface-container'
                      }`}
                    >
                      Excusa
                    </button>

                    <button
                      type="button"
                      disabled={!canManageAttendance}
                      onClick={() => handleStatusToggle(m.id, 'ausente')}
                      className={`min-h-[36px] px-2.5 rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors ${
                        currentStatus === 'ausente'
                          ? 'bg-destructive text-white shadow-xs'
                          : 'border border-border text-ink-muted hover:bg-surface-container'
                      }`}
                    >
                      <X className="h-3.5 w-3.5" /> Ausente
                    </button>
                    </div>
                    {!canManageAttendance && isOwn && currentStatus === 'excusa' && (
                      currentExcuseSubmittedAt ? (
                        isBeforeSelectedEvent() ? (
                          <button
                            type="button"
                            onClick={() => handleOpenExcuseEditor(m.id)}
                            className="text-[11px] font-semibold text-primary hover:underline"
                          >
                            Editar mi excusa
                          </button>
                        ) : (
                          <span className="text-[11px] font-medium text-ink-muted">Edición de excusa cerrada al iniciar el evento</span>
                        )
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleOpenExcuseEditor(m.id)}
                          className="text-[11px] font-semibold text-primary hover:underline"
                        >
                          Escribir mi excusa
                        </button>
                      )
                    )}
                    {(!isOwn || canManageAttendance) && currentStatus === 'excusa' && (
                      canViewExcuseReasons ? (
                        (excuseReasons[m.id] || memberResponseReasons[m.id]) ? (
                          <button
                            type="button"
                            onClick={() => setViewingExcuse({
                              memberName: `${m.firstName} ${m.lastName}`,
                              reason: excuseReasons[m.id] || memberResponseReasons[m.id],
                            })}
                            className="max-w-xs text-left text-[11px] text-amber-800 hover:underline"
                          >
                            <span className="font-semibold">Excusa:</span> {excuseReasons[m.id] || memberResponseReasons[m.id]}
                          </button>
                        ) : (
                          <span className="text-[11px] font-medium text-amber-700">
                            {responseStatus === 'excusa' ? 'Excusa pendiente de explicación por el hermano' : 'Excusa pendiente de motivo'}
                          </span>
                        )
                      ) : (
                        <span className="text-[11px] font-medium text-amber-700">Excusa registrada</span>
                      )
                    )}
                    {canManageAttendance && responseStatus && (
                      <>
                        <span className={`text-[11px] font-semibold ${responseStatus === 'confirmada' ? 'text-success' : 'text-amber-700'}`}>
                          Respuesta del hermano: {responseStatus === 'confirmada' ? 'Asistencia confirmada' : 'Presentó excusa'}
                        </span>
                        {responseStatus === 'excusa' && canViewExcuseReasons && !excuseReasons[m.id] && !memberResponseReasons[m.id] && (
                          <span className="text-[11px] font-medium text-amber-700">Motivo de la excusa pendiente de explicación</span>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Gran Visitador Permanente */}
        <div className="hidden order-first lg:col-span-3 rounded-xl border border-primary/20 bg-primary/[0.03] shadow-card p-4 sm:p-5 flex flex-col justify-between">
          <div>
            <div className="border-b border-primary/15 pb-3 mb-4">
              <h3 className="font-serif text-base font-bold text-ink">Gran Visitador Permanente</h3>
              <p className="mt-1 text-xs text-ink-muted">Configure una persona por período y marque únicamente si asistió a esta tenida.</p>
            </div>
            {canManageAttendance ? (
              <div className="space-y-3">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                  <div className="flex-1">
                    <AppleInput
                      label="Nombre completo"
                      value={permanentVisitorName}
                      onChange={(event) => setPermanentVisitorName(event.target.value)}
                      placeholder="Ej. Q.·. H.·. Juan Pérez"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleSavePermanentVisitorName()}
                    disabled={isSavingPermanentVisitor || !permanentVisitorName.trim()}
                    className="min-h-[42px] rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-primary-pressed disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isSavingPermanentVisitor ? 'Guardando…' : 'Guardar nombre'}
                  </button>
                </div>
                {permanentVisitor ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface p-3">
                    <div>
                      <p className="text-xs font-bold text-ink">{permanentVisitor.fullName}</p>
                      <p className="mt-0.5 text-[11px] text-ink-muted">Asistencia en esta tenida</p>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => void handlePermanentVisitorAttendance(true)}
                        className={cn('rounded-lg border px-3 py-2 text-xs font-semibold', permanentVisitor.attended === true ? 'border-success bg-success/10 text-success' : 'border-border text-ink-secondary hover:bg-surface-container')}
                      >
                        Asistió
                      </button>
                      <button
                        type="button"
                        onClick={() => void handlePermanentVisitorAttendance(false)}
                        className={cn('rounded-lg border px-3 py-2 text-xs font-semibold', permanentVisitor.attended === false ? 'border-destructive bg-destructive/10 text-destructive' : 'border-border text-ink-secondary hover:bg-surface-container')}
                      >
                        No asistió
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-amber-700">Todavía no se ha configurado el Gran Visitador Permanente para este período.</p>
                )}
              </div>
            ) : (
              permanentVisitor ? (
                <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-surface p-3">
                  <p className="text-xs font-bold text-ink">{permanentVisitor.fullName}</p>
                  <span className={cn('rounded-full px-2.5 py-1 text-[10px] font-bold uppercase', permanentVisitor.attended === true ? 'bg-success/15 text-success' : permanentVisitor.attended === false ? 'bg-destructive/10 text-destructive' : 'bg-surface-container text-ink-muted')}>
                    {permanentVisitor.attended === true ? 'Asistió' : permanentVisitor.attended === false ? 'No asistió' : 'Sin registrar'}
                  </span>
                </div>
              ) : <p className="text-xs text-ink-muted">No hay Gran Visitador Permanente configurado para este período.</p>
            )}
          </div>
        </div>

        {/* Sección de Hermanos Visitantes */}
        <div className="hidden rounded-xl border border-border bg-surface shadow-card p-4 sm:p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between border-b border-border pb-3 mb-4">
              <h3 className="font-serif text-base font-bold text-ink">QQ.·. HH.·. Visitantes</h3>
              {canManageAttendance && (
                <button
                  onClick={() => { resetPersonModal(); setShowAddPersonModal(true); }}
                  className="flex items-center gap-1 rounded bg-primary/10 px-2 py-1 text-xs font-semibold text-primary hover:bg-primary/20 transition-colors"
                >
                  <Plus className="h-3.5 w-3.5" /> Agregar persona
                </button>
              )}
            </div>

            <div className="space-y-3">
              {visitors.length === 0 ? (
                <p className="text-xs text-ink-muted text-center py-8">
                  No hay visitantes registrados para esta tenida.
                </p>
              ) : (
                visitors.map((v) => (
                  <div key={v.id} className="rounded-lg border border-border p-3 bg-surface-container-low">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-bold text-ink">{v.fullName}</p>
                      {canManageAttendance && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditVisitor(v)}
                            title="Editar visitante"
                            className="rounded p-1 text-ink-muted hover:bg-surface hover:text-primary"
                          >
                            <Edit className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleRemoveVisitor(v)}
                            title="Eliminar visitante"
                            className="rounded p-1 text-ink-muted hover:bg-red-50 hover:text-destructive"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                    <p className="text-[11px] text-ink-secondary">Logia: {v.lodge}</p>
                    {v.degree && (
                      <span className="text-[10px] text-primary uppercase font-semibold">Grado: {v.degree}</span>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
      </>
      )}

      {/* Modal para explicar la excusa del miembro autenticado */}
      <Modal
        isOpen={Boolean(editingExcuseMemberId)}
        onClose={() => {
          setEditingExcuseMemberId(null);
          setExcuseDraft('');
        }}
        title="Explicar mi excusa"
        subtitle={editingExcuseMemberId ? selectedEvent?.title : undefined}
        maxWidth="sm"
        closeOnBackdrop={false}
        closeOnEscape={false}
      >
        <div className="space-y-4">
          {editingExcuseMemberId && (
            <div className="rounded-lg border border-border bg-surface-container/50 px-3 py-2">
              <p className="text-[11px] uppercase tracking-wide text-ink-muted">Hermano</p>
              <p className="text-sm font-semibold text-ink">
                {(() => {
                  const member = members.find((candidate) => candidate.id === editingExcuseMemberId);
                  return member ? `${member.firstName} ${member.lastName}` : 'Usuario actual';
                })()}
              </p>
            </div>
          )}
          <p className="text-sm text-ink-secondary">
            Escribe el motivo de tu ausencia. Podrás editarlo durante las primeras 24 horas desde el primer guardado.
          </p>
          <textarea
            autoFocus
            value={excuseDraft}
            onChange={(e) => setExcuseDraft(e.target.value)}
            rows={5}
            maxLength={500}
            placeholder="Escribe el motivo de tu ausencia..."
            className="w-full resize-none rounded-xl border border-border bg-surface-container-low px-3 py-2.5 text-sm text-ink outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
          />
          <div className="flex justify-end gap-2.5 border-t border-border pt-3">
            <button
              type="button"
              onClick={() => {
                setEditingExcuseMemberId(null);
                setExcuseDraft('');
              }}
              className="min-h-[40px] rounded-xl border border-border px-4 text-xs font-semibold text-ink-secondary hover:bg-surface-container"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={!excuseDraft.trim() || !editingExcuseMemberId}
              onClick={() => editingExcuseMemberId && void handleSaveExcuse(editingExcuseMemberId)}
              className="min-h-[40px] rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-primary-pressed disabled:cursor-not-allowed disabled:opacity-50"
            >
              Guardar excusa
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={Boolean(viewingExcuse)}
        onClose={() => setViewingExcuse(null)}
        title="Excusa presentada"
        subtitle={selectedEvent?.title}
        maxWidth="sm"
      >
        {viewingExcuse && (
          <div className="space-y-4">
            <div>
              <p className="text-xs text-ink-muted">Hermano</p>
              <p className="text-sm font-semibold text-ink">{viewingExcuse.memberName}</p>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-amber-800">Motivo de la excusa</p>
              <p className="whitespace-pre-wrap text-sm leading-6 text-amber-950">{viewingExcuse.reason}</p>
            </div>
            <div className="flex justify-end border-t border-border pt-3">
              <button
                type="button"
                onClick={() => setViewingExcuse(null)}
                className="min-h-[40px] rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-primary-pressed"
              >
                Cerrar
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal para registrar un visitante solo en esta actividad */}
      <Modal
        isOpen={showAddPersonModal}
        onClose={resetPersonModal}
        title={editingVisitorId ? 'Editar visitante' : 'Agregar visitante'}
        subtitle="Este registro pertenece solo a la actividad y no modifica el padrón de miembros"
        maxWidth="sm"
      >
        <form onSubmit={handleAddPerson} noValidate className="space-y-4">
          <AppleInput
            label="Nombre Completo *"
            required
            value={personName}
            onChange={(e) => setPersonName(e.target.value)}
            icon={<User className="h-4 w-4" />}
            placeholder="Ej. Juan Pérez"
          />

          <AppleInput
            label="Logia y Oriente de Origen *"
            required
            value={personLodge}
            onChange={(e) => setPersonLodge(e.target.value)}
            icon={<Building2 className="h-4 w-4" />}
            placeholder="Ej. Resp.·. Log.·. Acacia No. 10 (GLP)"
          />

          <AppleInput
            label="Notas"
            value={personNotes}
            onChange={(e) => setPersonNotes(e.target.value)}
            icon={<Building2 className="h-4 w-4" />}
            placeholder="Observaciones opcionales"
          />

          <div className="flex justify-end gap-2.5 pt-3 border-t border-border">
            <button
              type="button"
              onClick={resetPersonModal}
              className="min-h-[44px] px-5 rounded-xl border border-border text-xs font-semibold text-ink-secondary hover:bg-surface-container transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="min-h-[44px] px-6 rounded-xl bg-primary text-xs font-semibold text-primary-foreground hover:bg-primary-pressed shadow-sm transition-all"
            >
              {editingVisitorId ? 'Guardar cambios' : 'Registrar visitante'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
