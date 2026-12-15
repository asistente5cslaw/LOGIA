import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import type { MemberPendingBalance } from '@/types';
import { auditService } from './auditService';

type BalanceRow = {
  id: string;
  member_id: string;
  amount: number | string | null;
  currency: string | null;
  notes: string | null;
  updated_by: string | null;
  updated_at: string | null;
};

const mapBalance = (row: BalanceRow): MemberPendingBalance => ({
  id: row.id,
  memberId: row.member_id,
  amount: Number(row.amount || 0),
  currency: row.currency === 'USD' ? 'USD' : 'PAB',
  notes: row.notes || undefined,
  updatedBy: row.updated_by || undefined,
  updatedAt: row.updated_at || undefined,
});

export const balanceService = {
  async getOwnBalance(memberId: string): Promise<MemberPendingBalance | null> {
    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');
    const { data, error } = await supabase
      .from('member_pending_balances')
      .select('*')
      .eq('member_id', memberId)
      .maybeSingle();
    if (error) throw error;
    return data ? mapBalance(data) : null;
  },

  async getAllBalances(): Promise<MemberPendingBalance[]> {
    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');
    const { data, error } = await supabase
      .from('member_pending_balances')
      .select('*')
      .order('updated_at', { ascending: false });
    if (error) throw error;
    return (data || []).map(mapBalance);
  },

  async saveBalance(
    memberId: string,
    amount: number,
    currency: 'PAB' | 'USD',
    notes: string,
    user: { id?: string; email?: string },
  ): Promise<MemberPendingBalance> {
    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');
    if (!Number.isFinite(amount) || amount < 0) throw new Error('El saldo debe ser un número igual o mayor que cero.');
    const { data, error } = await supabase
      .from('member_pending_balances')
      .upsert({
        member_id: memberId,
        amount: Math.round(amount * 100) / 100,
        currency,
        notes: notes.trim() || null,
        updated_by: user.id || null,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'member_id' })
      .select('*')
      .single();
    if (error) throw error;
    await auditService.log('ACTUALIZAR_SALDO_PENDIENTE', 'member_pending_balances', data.id, user, { memberId, amount, currency });
    return mapBalance(data);
  },
};
