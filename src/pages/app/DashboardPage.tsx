import { useState, useEffect, useCallback, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { useAppleDialog } from '@/components/shared/AppleDialog';
import { memberService } from '@/services/memberService';
import { eventService } from '@/services/eventService';
import { attendanceService } from '@/services/attendanceService';
import { balanceService } from '@/services/balanceService';
import { getBodyById } from '@/data/bodiesData';
import type { LodgeEvent, EventConflict, Member, AttendanceStatus } from '@/types';
import {
  Users,
  CalendarDays,
  MapPin,
  AlertTriangle,
  ArrowRight,
  CheckSquare,
  WalletCards,
} from 'lucide-react';
import { AppleEmoji } from '@/components/shared/AppleEmoji';
import { formatDateSpanish, formatDateTimeSpanish, formatTime12 } from '@/lib/dateUtils';
import { useRealtimeRefresh } from '@/hooks/useRealtimeRefresh';
import { toast } from 'sonner';
import { ErrorState } from '@/components/shared/ErrorState';
import { Modal } from '@/components/shared/Modal';
import {
  calculateDashboardStats,
  getEventCategory,
  getLocalIsoDate,
  isUpcomingEvent,
} from '@/domain/dashboardStats';

export function DashboardPage() {
  const { user, userRoleName, hasPermission } = useAuth();
  const { showConfirm } = useAppleDialog();
  const [events, setEvents] = useState<LodgeEvent[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [conflicts, setConflicts] = useState<EventConflict[]>([]);
  const [ownMemberId, setOwnMemberId] = useState<string | null>(null);
  const [homeAttendanceStatus, setHomeAttendanceStatus] = useState<'presente' | 'excusa' | 'ausente' | null>(null);
  const [homeExcuseDraft, setHomeExcuseDraft] = useState('');
  const [homeExcuseSaved, setHomeExcuseSaved] = useState(false);
  const [savingHomeAttendance, setSavingHomeAttendance] = useState(false);
  const [ownPendingBalance, setOwnPendingBalance] = useState<{ amount: number; currency: 'PAB' | 'USD'; notes?: string } | null>(null);
  const [ownAttendancePercentage, setOwnAttendancePercentage] = useState(0);
  const [ownAttendanceHistory, setOwnAttendanceHistory] = useState<Pick<import('@/types').AttendanceRecord, 'eventId' | 'memberId' | 'status'>[]>([]);
  const [showOwnAttendanceModal, setShowOwnAttendanceModal] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const canResolveConflicts = hasPermission('manage_events');
  const canViewOperationalSummary = user?.profile?.roleId === 'sec' || user?.profile?.roleId === 'adm';
  const loadDashboardData = useCallback(async () => {
    try {
      const [membersResult, eventsResult, conflictsResult] = await Promise.allSettled([
        memberService.getAllMembers(true),
        eventService.getAllEvents(),
        eventService.getUnresolvedConflicts(),
      ]);
      const memList = membersResult.status === 'fulfilled' ? membersResult.value : [];
      const evList = eventsResult.status === 'fulfilled' ? eventsResult.value : [];
      const conflictList = conflictsResult.status === 'fulfilled' ? conflictsResult.value : [];

      for (const result of [membersResult, eventsResult, conflictsResult]) {
        if (result.status === 'rejected') console.error('Error cargando datos del dashboard:', result.reason);
      }
      const failedCount = [membersResult, eventsResult, conflictsResult]
        .filter((result) => result.status === 'rejected').length;
      if (failedCount === 3) {
        setLoadError('No se pudo cargar el dashboard. Revisa tu conexión e inténtalo nuevamente.');
      } else {
        setLoadError(failedCount > 0
          ? 'Algunos datos no pudieron actualizarse. Puedes reintentar sin perder lo que ya se cargó.'
          : null);
      }

      setEvents(evList);
      setMembers(memList);
      setConflicts(conflictList);

      const today = getLocalIsoDate();
      const upcomingNext = evList
        .filter((event) => getEventCategory(event) === 'tenida' && isUpcomingEvent(event, today))
        .sort((a, b) => `${a.startDate}T${a.startTime || ''}`.localeCompare(`${b.startDate}T${b.startTime || ''}`))
        .find((event) => event.status === 'programada' || event.status === 'convocada');

      const ownMemberId = user?.memberId || memList.find(
        (member) => member.email.toLowerCase() === user?.email?.toLowerCase()
      )?.id;
      setOwnMemberId(ownMemberId || null);
      if (ownMemberId) {
        try {
          const [ownBalanceResult, attendanceHistoryResult] = await Promise.allSettled([
            balanceService.getOwnBalance(ownMemberId),
            attendanceService.getAttendanceHistory(),
          ]);
          if (ownBalanceResult.status === 'fulfilled') {
            const balance = ownBalanceResult.value;
            setOwnPendingBalance(balance ? { amount: balance.amount, currency: balance.currency, notes: balance.notes } : null);
          }
          if (attendanceHistoryResult.status === 'fulfilled') {
            setOwnAttendanceHistory(attendanceHistoryResult.value);
            const completed = evList.filter((event) => event.bodyId === 'uf21' && event.eventCategory === 'tenida' && event.status === 'celebrada');
            const completedIds = new Set(completed.map((event) => event.id));
            const present = attendanceHistoryResult.value.filter((record) => record.memberId === ownMemberId && record.status === 'presente' && completedIds.has(record.eventId)).length;
            setOwnAttendancePercentage(completed.length ? Math.round((present / completed.length) * 100) : 0);
          }
          if (upcomingNext && (upcomingNext.status === 'programada' || upcomingNext.status === 'convocada')) {
            const segmentId = upcomingNext.degreeSegments?.[0]?.id;
            const records = segmentId
              ? await attendanceService.getResponsesForEvent(upcomingNext.id, segmentId, { memberId: ownMemberId })
              : [];
            const savedResponse = records.find((record) => record.memberId === ownMemberId);
            const savedStatus = savedResponse?.status;
            setHomeAttendanceStatus(savedStatus === 'confirmada' ? 'presente' : savedStatus === 'excusa' ? 'excusa' : null);
            const savedExcuse = savedStatus === 'excusa' ? savedResponse?.excuseReason || '' : '';
            setHomeExcuseDraft(savedExcuse);
            setHomeExcuseSaved(Boolean(savedExcuse.trim()));
          } else {
            setHomeAttendanceStatus(null);
            setHomeExcuseDraft('');
            setHomeExcuseSaved(false);
          }
        } catch (attendanceError) {
          // La asistencia es opcional para el dashboard: no debe ocultar
          // calendario, miembros ni actividades si su consulta falla.
          console.error('Error cargando datos opcionales de asistencia:', attendanceError);
          setHomeAttendanceStatus(null);
          setHomeExcuseDraft('');
          setHomeExcuseSaved(false);
        }
      } else {
        setHomeAttendanceStatus(null);
        setHomeExcuseDraft('');
        setHomeExcuseSaved(false);
        setOwnPendingBalance(null);
        setOwnAttendancePercentage(0);
        setOwnAttendanceHistory([]);
      }

    } catch (e) {
      console.error('Error cargando dashboard:', e);
      setLoadError('No se pudo cargar el dashboard. Revisa tu conexión e inténtalo nuevamente.');
    }
  }, [user?.email, user?.memberId]);

  useEffect(() => {
    void loadDashboardData();
  }, [loadDashboardData]);

  useRealtimeRefresh(() => {
    void loadDashboardData();
  });

  const handleResolveConflict = async (conflict: EventConflict) => {
    const confirmed = await showConfirm({
      title: 'Descartar alerta de conflicto',
      message: '¿Confirmas que estas actividades no representan un conflicto? La alerta se ocultará y quedará registrada.',
      confirmText: 'Descartar alerta',
      cancelText: 'Cancelar',
      type: 'warning',
    });
    if (!confirmed) return;
    try {
      await eventService.resolveConflict(
        conflict.id,
        { id: user?.id, email: user?.email, name: user?.displayName },
        'Descartado por Secretaría: las actividades pertenecen a cuerpos o grupos distintos.'
      );
      toast.success('Alerta de conflicto descartada.');
      await loadDashboardData();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo descartar la alerta.');
    }
  };

  const today = getLocalIsoDate();
  const dashboardStats = calculateDashboardStats(members, events, today);
  const upcomingActivities = events
    .filter((event) => isUpcomingEvent(event, today))
    .sort((a, b) => `${a.startDate}T${a.startTime || ''}`.localeCompare(`${b.startDate}T${b.startTime || ''}`));
  // La tarjeta principal debe mostrar la actividad más cercana, sin filtrar
  // por categoría ni priorizar un estado sobre la fecha.
  const nextMeeting = upcomingActivities[0];
  const nextMeetingBody = nextMeeting ? getBodyById(nextMeeting.bodyId) : null;
  const upcomingActivitiesList = upcomingActivities
    .filter((event) => event.id !== nextMeeting?.id)
    .slice(0, 3);
  const ownAttendanceDetails = useMemo(() => {
    if (!ownMemberId) return [] as { event: LodgeEvent; status: AttendanceStatus }[];
    const completedMeetings = events
      .filter((event) => event.bodyId === 'uf21' && event.eventCategory === 'tenida' && event.status === 'celebrada')
      .sort((a, b) => `${b.startDate}T${b.startTime || ''}`.localeCompare(`${a.startDate}T${a.startTime || ''}`));
    const statusByEvent = new Map<string, AttendanceStatus>();
    ownAttendanceHistory.forEach((record) => {
      if (record.memberId !== ownMemberId) return;
      const previous = statusByEvent.get(record.eventId);
      if (!previous || record.status === 'presente') statusByEvent.set(record.eventId, record.status);
    });
    return completedMeetings.map((event) => ({ event, status: statusByEvent.get(event.id) || 'ausente' as AttendanceStatus }));
  }, [ownAttendanceHistory, events, ownMemberId]);
  const ownAttendanceCounts = useMemo(() => ({
    presente: ownAttendanceDetails.filter((item) => item.status === 'presente').length,
    ausente: ownAttendanceDetails.filter((item) => item.status === 'ausente').length,
    excusa: ownAttendanceDetails.filter((item) => item.status === 'excusa').length,
  }), [ownAttendanceDetails]);

  const handleHomeAttendance = async (status: 'presente' | 'excusa') => {
    if (
      !ownMemberId
      || !nextMeeting
      || getEventCategory(nextMeeting) !== 'tenida'
      || (nextMeeting.status !== 'programada' && nextMeeting.status !== 'convocada')
    ) return;

    // La excusa nunca se guarda como respuesta provisional. Primero se muestra
    // el campo del motivo y solo el botón "Guardar excusa" crea el registro.
    if (status === 'excusa' && homeAttendanceStatus !== 'excusa') {
      setHomeAttendanceStatus('excusa');
      setHomeExcuseSaved(false);
      toast.info('Escribe el motivo de tu excusa y pulsa “Guardar excusa”.');
      return;
    }

    const nextStatus = homeAttendanceStatus === status ? 'ausente' : status;
    setSavingHomeAttendance(true);
    try {
      const segmentId = nextMeeting.degreeSegments?.[0]?.id;
      if (!segmentId) throw new Error('La tenida todavía no tiene un tramo de grado configurado.');
      if (nextStatus === 'ausente') {
        await attendanceService.clearMemberAttendance(nextMeeting.id, segmentId, ownMemberId, {
          id: user?.id,
          email: user?.email,
        });
      } else if (nextStatus === 'presente') {
        await attendanceService.saveMemberConfirmation(
          nextMeeting.id,
          segmentId,
          ownMemberId,
          { id: user?.id, email: user?.email }
        );
      }
      setHomeAttendanceStatus(nextStatus === 'ausente' ? null : nextStatus);
      // Retener el motivo localmente permite quitar y volver a seleccionar
      // la excusa sin obligar al hermano a escribirlo nuevamente.
      if (nextStatus !== 'excusa') setHomeExcuseSaved(false);
      toast.success(
        nextStatus === 'presente'
          ? 'Aviso de asistencia enviado. Secretaría registrará la asistencia oficial.'
          : 'Respuesta retirada. Quedaste pendiente de responder.'
      );
    } catch {
      toast.error('No se pudo registrar tu respuesta.');
    } finally {
      setSavingHomeAttendance(false);
    }
  };

  const handleSaveHomeExcuse = async () => {
    if (!ownMemberId || !nextMeeting || getEventCategory(nextMeeting) !== 'tenida' || !homeExcuseDraft.trim()) return;
    setSavingHomeAttendance(true);
    try {
      const segmentId = nextMeeting.degreeSegments?.[0]?.id;
      if (!segmentId) throw new Error('La tenida todavía no tiene un tramo de grado configurado.');
      await attendanceService.saveMemberExcuse(nextMeeting.id, segmentId, ownMemberId, homeExcuseDraft, {
        id: user?.id,
        email: user?.email,
      });
      setHomeExcuseSaved(true);
      toast.success('Tu explicación de la excusa fue guardada.');
      void loadDashboardData();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo guardar la explicación.');
    } finally {
      setSavingHomeAttendance(false);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-6 px-4 pt-2.5 pb-6 sm:py-6 md:px-8 max-w-6xl mx-auto">
      {/* Cabecera Fraternal */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-border/70">
        <div>
          <h1 className="font-serif text-2xl sm:text-3xl font-bold text-ink tracking-tight">
            Bienvenido, {user?.displayName || 'Hermano'}
          </h1>
          <p className="text-xs sm:text-sm text-ink-muted mt-1 flex items-center gap-2">
            <span>R.·. L.·. L.·. S.·. Unión Fraternal No. 21</span>
            <span>•</span>
            <span className="text-amber-700 font-semibold">{userRoleName}</span>
          </p>
        </div>
      </div>

      {loadError && <ErrorState description={loadError} onRetry={() => void loadDashboardData()} />}

      {/* Alerta de Conflictos de Horario si existen */}
      {conflicts.length > 0 && (
        <div className="rounded-2xl border border-destructive/20 bg-destructive/10 p-4 shadow-xs">
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-destructive shrink-0 mt-0.5" />
            <div className="flex-1">
              <h3 className="text-sm font-semibold text-destructive">
                Alerta de Calendario: {conflicts.length} conflicto(s) de tenidas detectado(s)
              </h3>
              <p className="mt-1 text-xs text-ink-secondary">
                Hay eventos que coinciden en fecha y hora. Secretaría puede descartar la alerta cuando pertenecen a cuerpos o grupos distintos.
              </p>
              {canResolveConflicts && (
                <div className="mt-3 space-y-2">
                  {conflicts.map((conflict) => (
                    <div key={conflict.id} className="flex flex-col gap-2 rounded-xl border border-destructive/15 bg-white/60 p-2.5 sm:flex-row sm:items-center sm:justify-between">
                      <p className="text-xs text-ink-secondary">Coincidencia detectada en el calendario</p>
                      <button
                        type="button"
                        onClick={() => void handleResolveConflict(conflict)}
                        className="self-start rounded-lg border border-destructive/25 px-2.5 py-1.5 text-[11px] font-semibold text-destructive hover:bg-destructive/10 sm:self-auto"
                      >
                        No es conflicto
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <div className="mt-2">
                <Link
                  to="/app/calendario"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-destructive hover:underline"
                >
                  Revisar en calendario <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tarjeta Principal Hero: Próxima Tenida Convocada */}
      {nextMeeting ? (
        <div className="rounded-3xl border border-border/80 bg-white p-5 sm:p-7 shadow-sm relative overflow-hidden">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div className="space-y-3 flex-1">
              <div className="flex items-center gap-2">
                <span className="rounded-full bg-primary/10 text-primary border border-primary/20 px-3 py-0.5 text-[11px] font-bold uppercase tracking-wider">
                  Próxima Convocatoria
                </span>
                <span className="text-xs text-ink-muted capitalize">
                  {nextMeeting.status}
                </span>
              </div>

              <div>
                <h2 className="font-serif text-xl sm:text-2xl font-bold text-ink">
                  {nextMeeting.title}
                </h2>
                {nextMeetingBody && (
                  <p className="text-xs text-ink-muted mt-0.5">
                    {nextMeetingBody.name}
                  </p>
                )}
              </div>

              {/* Detalles del Encuentro */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 text-xs text-ink-secondary">
                <div className="flex items-center gap-2">
                  <CalendarDays className="h-4 w-4 text-primary shrink-0" />
                  <span className="font-medium text-ink">
                    {formatDateTimeSpanish(nextMeeting.startDate, nextMeeting.startTime)}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <MapPin className="h-4 w-4 text-primary shrink-0" />
                  <span className="truncate">{nextMeeting.location}</span>
                </div>
              </div>

              {getEventCategory(nextMeeting) === 'tenida'
                && (nextMeeting.status === 'programada' || nextMeeting.status === 'convocada')
                && ownMemberId && (
                <div className="mt-3 rounded-xl border border-primary/15 bg-primary/5 p-3">
                  <p className="text-xs font-semibold text-ink">¿Confirmas que asistirás?</p>
                    <p className={`mt-1 text-[11px] font-semibold ${homeAttendanceStatus === 'excusa' ? 'text-amber-700' : homeAttendanceStatus === 'presente' ? 'text-success' : 'text-ink-muted'}`}>
                    Esta respuesta sirve como aviso previo y no reemplaza el registro oficial de Secretaría.
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void handleHomeAttendance('presente')}
                      disabled={savingHomeAttendance}
                      className={`min-h-[36px] rounded-lg px-3 text-xs font-semibold transition-colors disabled:opacity-60 ${homeAttendanceStatus === 'presente' ? 'bg-success text-white' : 'border border-success/30 bg-white text-success hover:bg-success/10'}`}
                    >
                      {homeAttendanceStatus === 'presente' ? 'Aviso enviado' : 'Confirmar que asistiré'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleHomeAttendance('excusa')}
                      disabled={savingHomeAttendance}
                      className={`min-h-[36px] rounded-lg px-3 text-xs font-semibold transition-colors disabled:opacity-60 ${homeAttendanceStatus === 'excusa' ? 'bg-amber-600 text-white' : 'border border-amber-300 bg-white text-amber-700 hover:bg-amber-50'}`}
                    >
                      {homeAttendanceStatus === 'excusa' ? 'Excusa seleccionada' : 'Presentar excusa'}
                    </button>
                  </div>
                  {homeAttendanceStatus === 'excusa' && (
                    <div className="mt-2">
                      {homeExcuseSaved ? (
                        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5">
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-800">Motivo guardado</p>
                          <p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-amber-950">{homeExcuseDraft}</p>
                        </div>
                      ) : (
                        <>
                          <textarea
                            value={homeExcuseDraft}
                            onChange={(event) => setHomeExcuseDraft(event.target.value)}
                            placeholder="Escribe el motivo de tu excusa..."
                            rows={2}
                            className="w-full resize-y rounded-lg border border-amber-200 bg-white px-3 py-2 text-xs text-ink outline-none placeholder:text-ink-muted focus:border-amber-500 focus:ring-2 focus:ring-amber-200"
                          />
                          <div className="mt-2 flex justify-end">
                            <button
                              type="button"
                              onClick={() => void handleSaveHomeExcuse()}
                              disabled={!homeExcuseDraft.trim() || savingHomeAttendance}
                              className="min-h-[34px] rounded-lg bg-amber-700 px-3 text-xs font-semibold text-white hover:bg-amber-800 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              Guardar excusa
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="self-start sm:self-center shrink-0">
              <Link
                to="/app/calendario"
                className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground shadow-sm hover:bg-primary-pressed transition-colors active:scale-95 whitespace-nowrap"
              >
                <span>Ver en Calendario</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-3xl border border-dashed border-border bg-white p-6 sm:p-8 text-center space-y-3 shadow-2xs">
          <div className="flex justify-center">
            <AppleEmoji name="temple" size={32} />
          </div>
          <div>
            <h3 className="font-serif text-base font-bold text-ink">
              El Taller se encuentra a Cubierto
            </h3>
            <p className="text-xs text-ink-muted max-w-md mx-auto mt-1">
              No hay tenidas agendadas para los próximos días. Las actividades se encuentran en paz y descanso.
            </p>
          </div>
          <Link
            to="/app/calendario"
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground shadow-sm hover:bg-primary-pressed transition-colors"
          >
            <span>Consultar Calendario</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <button type="button" onClick={() => setShowOwnAttendanceModal(true)} className="group rounded-2xl border border-border/80 bg-white p-4 text-left shadow-2xs transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-ink-muted group-hover:text-primary">Mi asistencia a tenidas UF21</span>
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-primary/10 text-primary"><CheckSquare className="h-4 w-4" /></div>
          </div>
          <p className="mt-2 font-serif text-2xl font-bold text-primary">{ownAttendancePercentage}%</p>
          <span className="mt-0.5 block text-[11px] text-ink-muted">Ver detalle de presentes y ausentes</span>
        </button>
        <div className="rounded-2xl border border-border/80 bg-white p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-ink-muted">Saldo pendiente</span>
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-500/10 text-amber-700"><WalletCards className="h-4 w-4" /></div>
          </div>
          <p className="mt-2 font-serif text-2xl font-bold text-ink">{ownPendingBalance ? `US$ ${ownPendingBalance.amount.toFixed(2)}` : 'Sin saldo registrado'}</p>
          {ownPendingBalance?.notes ? (
            <p className="mt-1 text-xs text-ink-secondary">{ownPendingBalance.notes}</p>
          ) : (
            <span className="mt-0.5 block text-[11px] text-ink-muted">Sin nota registrada</span>
          )}
          <span className="mt-1 block text-[11px] text-ink-muted">Información visible únicamente para ti</span>
        </div>
      </div>

      {/* Próximas tenidas y reuniones */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-serif text-lg font-bold text-ink">Próximas actividades</h2>
            <p className="text-xs text-ink-muted">Tenidas y reuniones programadas</p>
          </div>
          <Link to="/app/calendario" className="text-xs font-semibold text-primary hover:underline">
            Ver todas
          </Link>
        </div>
        {upcomingActivitiesList.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {upcomingActivitiesList.map((event) => {
              const body = getBodyById(event.bodyId);
              return (
                <Link
                  key={event.id}
                  to="/app/calendario"
                  className="group rounded-2xl border border-border/80 bg-white p-4 shadow-2xs transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md"
                >
                  <div className="flex items-center gap-2">
                    <AppleEmoji name={body.appleEmoji} size={20} className="shrink-0" />
                    <span className="text-[10px] font-bold uppercase tracking-wider text-ink-secondary">{body.shortName}</span>
                  </div>
                  <h3 className="mt-2 font-serif text-sm font-bold leading-snug text-ink group-hover:text-primary">{event.title}</h3>
                  <p className="mt-2 text-xs font-medium text-primary">
                    {formatDateTimeSpanish(event.startDate, event.startTime)}
                  </p>
                  <p className="mt-1 truncate text-[11px] text-ink-muted">
                    {event.eventCategory === 'tenida'
                      ? 'Tenida'
                      : event.eventCategory === 'reunion_masonica' ? 'Reunión Masónica' : 'Reunión Fraternal'}
                  </p>
                </Link>
              );
            })}
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-border bg-white p-5 text-center text-xs text-ink-muted">
            No hay tenidas ni reuniones próximas agendadas.
          </div>
        )}
      </section>

      <Modal
        isOpen={showOwnAttendanceModal}
        onClose={() => setShowOwnAttendanceModal(false)}
        title={`Asistencia de ${user?.displayName || 'usuario'}`}
        subtitle="Detalle de las tenidas celebradas y su registro oficial."
        maxWidth="lg"
      >
        <div className="mb-3 flex items-center justify-between rounded-xl bg-primary/[0.05] px-3 py-2.5">
          <span className="text-xs text-ink-secondary">Porcentaje de asistencia</span>
          <span className="text-lg font-bold text-primary">{ownAttendancePercentage}%</span>
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          {([
            ['presente', 'Presentes'],
            ['ausente', 'Ausentes'],
            ['excusa', 'Excusas'],
          ] as const).map(([status, label]) => (
            <div key={status} className="rounded-xl border border-border bg-surface px-3 py-2 text-center">
              <p className="text-[11px] text-ink-muted">{label}</p>
              <p className="mt-0.5 text-lg font-bold text-ink">{ownAttendanceCounts[status]}</p>
            </div>
          ))}
        </div>
        <div className="mt-4 max-h-[55vh] space-y-2 overflow-y-auto pr-1">
          {ownAttendanceDetails.length === 0 ? (
            <p className="py-8 text-center text-xs text-ink-muted">Aún no hay tenidas UF21 celebradas registradas.</p>
          ) : ownAttendanceDetails.map(({ event, status }) => (
            <div key={event.id} className="flex items-center justify-between gap-3 rounded-xl border border-border bg-white px-3 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-ink">{event.title}</p>
                <p className="mt-0.5 text-[11px] text-ink-muted">{formatDateSpanish(event.startDate)}{event.startTime ? ` · ${formatTime12(event.startTime)}` : ''}</p>
              </div>
              <span className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-bold uppercase ${status === 'presente' ? 'bg-success/15 text-success' : status === 'excusa' ? 'bg-amber-100 text-amber-800' : 'bg-destructive/10 text-destructive'}`}>
                {status === 'presente' ? 'Presente' : status === 'excusa' ? 'Excusa' : 'Ausente'}
              </span>
            </div>
          ))}
        </div>
      </Modal>

      {/* Resumen Operativo y Cuadro Institucional: solo Secretaría y Administración */}
      {canViewOperationalSummary && <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Miembros Activos */}
        <Link
          to="/app/miembros"
          aria-label="Ver miembros del taller"
          className="group rounded-2xl border border-border/80 bg-white p-4 sm:p-5 shadow-2xs transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-primary/40"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs text-ink-muted font-medium group-hover:text-primary transition-colors">Membresía Activa</span>
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Users className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-2 font-serif text-2xl font-bold text-ink">{dashboardStats.activeCount}</p>
          <span className="text-[11px] text-ink-muted mt-0.5 block">Hermanos en el taller</span>
        </Link>

        {/* Tenidas Programadas */}
        <Link
          to="/app/calendario"
          aria-label="Ver calendario de tenidas"
          className="group rounded-2xl border border-border/80 bg-white p-4 sm:p-5 shadow-2xs transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-primary/40"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs text-ink-muted font-medium group-hover:text-primary transition-colors">Tenidas Convocadas</span>
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-500/10 text-amber-700">
              <CalendarDays className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-2 font-serif text-2xl font-bold text-ink">{dashboardStats.upcomingTenidasCount}</p>
          <span className="text-[11px] text-ink-muted mt-0.5 block">Próximos trabajos litúrgicos</span>
        </Link>

        {/* Reuniones Programadas */}
        <Link
          to="/app/calendario"
          aria-label="Ver calendario de reuniones"
          className="group rounded-2xl border border-border/80 bg-white p-4 sm:p-5 shadow-2xs transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-primary/40"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs text-ink-muted font-medium group-hover:text-primary transition-colors">Reuniones Próximas</span>
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <CalendarDays className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-2 font-serif text-2xl font-bold text-ink">{dashboardStats.upcomingReunionsCount}</p>
          <span className="text-[11px] text-ink-muted mt-0.5 block">Masónicas y fraternales</span>
        </Link>

      </div>}
    </div>
  );
}
