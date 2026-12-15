import { useEffect, useMemo, useState } from 'react';
import { DollarSign, Search, Save } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { memberService } from '@/services/memberService';
import { balanceService } from '@/services/balanceService';
import type { Member, MemberPendingBalance } from '@/types';
import { PageHeader } from '@/components/shared/PageHeader';
import { ErrorState } from '@/components/shared/ErrorState';
import { toast } from 'sonner';

export function BalancesPage() {
  const { user } = useAuth();
  const canManage = user?.profile?.roleId === 'tes' || user?.profile?.roleId === 'adm';
  const [members, setMembers] = useState<Member[]>([]);
  const [balances, setBalances] = useState<MemberPendingBalance[]>([]);
  const [search, setSearch] = useState('');
  const [drafts, setDrafts] = useState<Record<string, { amount: string; notes: string }>>({});
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!canManage) {
      setLoading(false);
      return;
    }
    const load = async () => {
      try {
        const [memberList, balanceList] = await Promise.all([
          memberService.getAllMembers(false),
          balanceService.getAllBalances(),
        ]);
        setMembers(memberList.filter((member) => member.isActive && member.personType !== 'visitante'));
        setBalances(balanceList);
        setDrafts(Object.fromEntries(balanceList.map((balance) => [balance.memberId, {
          amount: balance.amount.toFixed(2),
          notes: balance.notes || '',
        }])));
        setLoadError(null);
      } catch {
        setLoadError('No se pudieron cargar los saldos pendientes.');
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, [canManage]);

  const filteredMembers = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return members;
    return members.filter((member) => `${member.firstName} ${member.lastName} ${member.email}`.toLowerCase().includes(query));
  }, [members, search]);

  const getDraft = (memberId: string) => drafts[memberId] || { amount: '', notes: '' };
  const getBalance = (memberId: string) => balances.find((balance) => balance.memberId === memberId);

  const save = async (member: Member) => {
    const draft = getDraft(member.id);
    const amount = Number(draft.amount.replace(',', '.'));
    if (!Number.isFinite(amount) || amount < 0) {
      toast.error('Coloque un saldo válido igual o mayor que cero.');
      return;
    }
    setSavingId(member.id);
    try {
      const saved = await balanceService.saveBalance(member.id, amount, 'USD', draft.notes, { id: user?.id, email: user?.email });
      setBalances((current) => [...current.filter((balance) => balance.memberId !== member.id), saved]);
      toast.success(`Saldo de ${member.firstName} actualizado.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo guardar el saldo.');
    } finally {
      setSavingId(null);
    }
  };

  if (!canManage) {
    return <div className="mx-auto max-w-4xl p-6 text-sm text-ink-muted">No tienes permiso para consultar esta sección.</div>;
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5 px-4 py-5 md:px-8">
      <PageHeader title="Saldos pendientes" subtitle="Registro privado de cuotas y saldos pendientes de los hermanos." />
      {loadError && <ErrorState description={loadError} onRetry={() => window.location.reload()} />}
      {loading ? <p className="text-sm text-ink-muted">Cargando saldos…</p> : (
        <>
          <div className="relative max-w-md">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar hermano…" className="w-full rounded-xl border border-border bg-white py-2.5 pl-9 pr-3 text-sm outline-none focus:border-primary" />
          </div>
          <div className="overflow-hidden rounded-2xl border border-border bg-white shadow-card">
            <div className="hidden grid-cols-[1fr_150px_1fr_100px] gap-3 border-b border-border bg-surface-container/50 px-4 py-3 text-[11px] font-semibold uppercase tracking-wide text-ink-muted md:grid">
              <span>Hermano</span><span>Saldo pendiente</span><span>Nota</span><span />
            </div>
            {filteredMembers.map((member) => {
              const draft = getDraft(member.id);
              const balance = getBalance(member.id);
              return (
                <div key={member.id} className="grid gap-3 border-b border-border p-4 last:border-b-0 md:grid-cols-[1fr_150px_1fr_100px] md:items-center">
                  <div className="flex items-center gap-3">
                    <div className="flex h-9 w-9 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">{member.firstName[0]}{member.lastName[0]}</div>
                    <div><p className="text-sm font-semibold text-ink">{member.firstName} {member.lastName}</p><p className="text-[11px] text-ink-muted">{member.email || 'Sin correo'}</p></div>
                  </div>
                  <div className="relative">
                    <DollarSign className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
                    <input inputMode="decimal" value={draft.amount} onChange={(event) => setDrafts((current) => ({ ...current, [member.id]: { ...draft, amount: event.target.value } }))} placeholder="0.00" className="w-full rounded-lg border border-border py-2 pl-7 pr-2 text-sm outline-none focus:border-primary" />
                  </div>
                  <input value={draft.notes} onChange={(event) => setDrafts((current) => ({ ...current, [member.id]: { ...draft, notes: event.target.value } }))} placeholder="Nota opcional" className="w-full rounded-lg border border-border px-3 py-2 text-sm outline-none focus:border-primary" />
                  <button type="button" onClick={() => void save(member)} disabled={savingId === member.id} className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-white disabled:opacity-50"><Save className="h-3.5 w-3.5" />{savingId === member.id ? 'Guardando' : 'Guardar'}</button>
                  {balance?.updatedAt && <p className="text-[10px] text-ink-muted md:col-start-2">Actualizado {new Date(balance.updatedAt).toLocaleDateString('es-PA')}</p>}
                </div>
              );
            })}
            {filteredMembers.length === 0 && <p className="p-8 text-center text-sm text-ink-muted">No hay hermanos que coincidan con la búsqueda.</p>}
          </div>
        </>
      )}
    </div>
  );
}
