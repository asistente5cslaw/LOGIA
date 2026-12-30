import { useEffect, useMemo, useState } from 'react';
import { CalendarDays, Clock3, Download, ExternalLink, FileText, MapPin, Search } from 'lucide-react';
import { PageHeader } from '@/components/shared/PageHeader';
import { Modal } from '@/components/shared/Modal';
import { ErrorState } from '@/components/shared/ErrorState';
import { eventService } from '@/services/eventService';
import { useRealtimeRefresh } from '@/hooks/useRealtimeRefresh';
import type { LodgeEvent } from '@/types';
import { formatDateSpanish, formatTime12, getTodayIsoDate } from '@/lib/dateUtils';
import { toast } from 'sonner';

type ConvocationFilter = 'todas' | 'proximas' | 'celebradas';

function statusLabel(event: LodgeEvent): string {
  if (event.status === 'celebrada') return 'Celebrada';
  if (event.status === 'cancelada') return 'Cancelada';
  if (event.status === 'convocada') return 'Convocada';
  return 'Programada';
}

export function ConvocationsPage() {
  const [events, setEvents] = useState<LodgeEvent[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<ConvocationFilter>('todas');
  const [selectedEvent, setSelectedEvent] = useState<LodgeEvent | null>(null);
  const [selectedPdfName, setSelectedPdfName] = useState<string | null>(null);
  const [viewerUrl, setViewerUrl] = useState<string | null>(null);
  const [isLoadingViewer, setIsLoadingViewer] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadData = async () => {
    try {
      const eventList = await eventService.getAllEvents();
      setEvents(eventList);
      setLoadError(null);
    } catch {
      setLoadError('No se pudieron cargar las convocatorias. Revisa tu conexión e inténtalo nuevamente.');
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  useRealtimeRefresh(() => {
    void loadData();
  });

  const convocations = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const today = getTodayIsoDate();

    return events
      .filter((event) => Boolean(event.convocationPdfUrl || event.convocationPdfs?.length))
      .filter((event) => {
        if (filter === 'proximas') return event.startDate >= today && event.status !== 'cancelada';
        if (filter === 'celebradas') return event.status === 'celebrada';
        return true;
      })
      .filter((event) => {
        if (!query) return true;
        return [event.title, event.location, event.convocationPdfFileName || '', ...(event.convocationPdfs || []).map((pdf) => pdf.fileName), event.eventCategory]
          .some((value) => value.toLowerCase().includes(query));
      })
      .sort((a, b) => {
        const aFuture = a.startDate >= today;
        const bFuture = b.startDate >= today;
        if (aFuture !== bFuture) return aFuture ? -1 : 1;
        return aFuture
          ? a.startDate.localeCompare(b.startDate)
          : b.startDate.localeCompare(a.startDate);
      });
  }, [events, filter, searchQuery]);

  const openConvocation = async (event: LodgeEvent) => {
    setSelectedEvent(event);
    setViewerUrl(null);
    setSelectedPdfName(null);
    const pdfs = event.convocationPdfs?.length
      ? event.convocationPdfs
      : event.convocationPdfUrl
        ? [{ path: event.convocationPdfUrl, fileName: event.convocationPdfFileName || 'convocatoria.pdf' }]
        : [];
    if (pdfs.length === 1) {
      await openPdf(event, pdfs[0].path, pdfs[0].fileName);
    }
  };

  const openPdf = async (_event: LodgeEvent, pdfPath: string, fileName: string) => {
    setSelectedPdfName(fileName);
    setViewerUrl(null);
    setIsLoadingViewer(true);
    try {
      setViewerUrl(await eventService.getConvocationPdfViewerUrl(pdfPath));
    } catch {
      toast.error('No se pudo abrir el PDF de la convocatoria.');
    } finally {
      setIsLoadingViewer(false);
    }
  };

  const closeViewer = () => {
    setSelectedEvent(null);
    setViewerUrl(null);
    setSelectedPdfName(null);
  };

  return (
    <div className="mx-auto max-w-7xl space-y-4 px-4 pb-6 pt-2.5 sm:space-y-6 sm:py-6 md:px-8">
      <PageHeader
        title="Convocatorias"
        subtitle="Encuentra rápidamente las convocatorias PDF de las reuniones del calendario"
      />

      {loadError && <ErrorState description={loadError} onRetry={() => void loadData()} />}

      <div className="flex flex-col items-stretch justify-between gap-3 sm:flex-row sm:items-center">
        <div className="relative max-w-md flex-1">
          <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
          <input
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Buscar por reunión, lugar o archivo..."
            className="min-h-[42px] w-full rounded-xl border border-border bg-surface pl-10 pr-3 text-xs text-ink outline-none shadow-xs focus:border-primary"
          />
        </div>

        <div className="flex max-w-full items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
          {(['todas', 'proximas', 'celebradas'] as const).map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => setFilter(option)}
              className={`min-h-[38px] shrink-0 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-all ${
                filter === option
                  ? 'border-primary bg-primary text-primary-foreground shadow-xs'
                  : 'border-border bg-surface text-ink-secondary hover:bg-surface-container'
              }`}
            >
              {option === 'todas' ? 'Todas' : option === 'proximas' ? 'Próximas' : 'Celebradas'}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-xl border border-border bg-surface shadow-card">
        <div className="divide-y divide-border">
          {convocations.length === 0 ? (
            <div className="p-10 text-center text-xs text-ink-muted">
              {events.some((event) => event.convocationPdfUrl)
                ? 'No se encontraron convocatorias con los filtros seleccionados.'
                : 'Todavía no hay convocatorias PDF disponibles.'}
            </div>
          ) : (
            convocations.map((event) => (
              <button
                key={event.id}
                type="button"
                onClick={() => void openConvocation(event)}
                className="group flex w-full flex-col gap-4 p-4 text-left transition-colors hover:bg-surface-container-low/60 sm:flex-row sm:items-center sm:justify-between sm:p-5"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <FileText className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-primary/10 px-2 py-0.5 text-[10px] font-semibold uppercase text-primary">
                        Convocatoria
                      </span>
                      <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase ${
                        event.status === 'cancelada'
                          ? 'bg-destructive/10 text-destructive'
                          : event.status === 'celebrada'
                            ? 'bg-surface-container text-ink-secondary'
                            : 'bg-emerald-500/10 text-emerald-700'
                      }`}>
                        {statusLabel(event)}
                      </span>
                    </div>
                    <h2 className="font-serif text-base font-bold text-ink group-hover:text-primary">{event.title}</h2>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-secondary">
                      <span className="inline-flex items-center gap-1"><CalendarDays className="h-3.5 w-3.5" />{formatDateSpanish(event.startDate)}</span>
                      {event.startTime && <span className="inline-flex items-center gap-1"><Clock3 className="h-3.5 w-3.5" />{formatTime12(event.startTime)}</span>}
                      <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{event.location}</span>
                    </div>
                    <p className="truncate text-[11px] text-ink-muted">{event.convocationPdfs?.length || 1} PDF{(event.convocationPdfs?.length || 1) === 1 ? '' : 's'} adjunto{(event.convocationPdfs?.length || 1) === 1 ? '' : 's'}</p>
                  </div>
                </div>
                <span className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-primary/30 bg-primary/5 px-3 py-2 text-xs font-semibold text-primary group-hover:bg-primary/10">
                  <ExternalLink className="h-3.5 w-3.5" /> Ver PDF
                </span>
              </button>
            ))
          )}
        </div>
      </div>

      <Modal
        isOpen={Boolean(selectedEvent)}
        onClose={closeViewer}
        title="Convocatoria PDF"
        subtitle={selectedPdfName || selectedEvent?.convocationPdfFileName || selectedEvent?.title}
        maxWidth="xl"
        footer={viewerUrl ? (
          <div className="flex flex-wrap items-center justify-end gap-2">
            {selectedEvent && (selectedEvent.convocationPdfs?.length || 0) > 1 && (
              <button
                type="button"
                onClick={() => { setViewerUrl(null); setSelectedPdfName(null); }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3 py-2 text-xs font-semibold text-ink-secondary hover:bg-surface-container"
              >
                Volver a seleccionar PDF
              </button>
            )}
            <a
              href={viewerUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-primary/30 bg-primary/5 px-3 py-2 text-xs font-semibold text-primary hover:bg-primary/10"
            >
              <Download className="h-3.5 w-3.5" /> Abrir / descargar PDF
            </a>
          </div>
        ) : undefined}
      >
        {selectedEvent && !viewerUrl && !isLoadingViewer && (selectedEvent.convocationPdfs?.length || selectedEvent.convocationPdfUrl) && (selectedEvent.convocationPdfs?.length || 0) > 1 ? (
          <div className="space-y-2 py-2">
            <p className="text-sm font-semibold text-ink">Selecciona el PDF que deseas ver:</p>
            {selectedEvent.convocationPdfs?.map((pdf) => (
              <button
                key={pdf.id}
                type="button"
                onClick={() => void openPdf(selectedEvent, pdf.path, pdf.fileName)}
                className="flex w-full items-center justify-between gap-3 rounded-xl border border-border bg-surface-container-low px-3 py-3 text-left text-xs text-ink hover:border-primary/40 hover:bg-primary/5"
              >
                <span className="min-w-0 truncate font-semibold">{pdf.fileName}</span>
                <ExternalLink className="h-4 w-4 shrink-0 text-primary" />
              </button>
            ))}
          </div>
        ) : isLoadingViewer ? (
          <div className="flex min-h-[55vh] items-center justify-center text-sm text-ink-muted">Cargando PDF…</div>
        ) : viewerUrl ? (
          <iframe src={viewerUrl} title="Visor de convocatoria PDF" className="h-[70vh] min-h-[420px] w-full rounded-lg border border-border bg-white" />
        ) : (
          <div className="py-12 text-center text-sm text-ink-muted">No se pudo cargar el PDF.</div>
        )}
      </Modal>
    </div>
  );
}
