import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import type { BienGeneralMessage } from '@/types';

const BUCKET = 'bien-general-attachments';
const MAX_ATTACHMENT_SIZE = 10 * 1024 * 1024;
const LAST_READ_KEY_PREFIX = 'bien_general_last_read:';

export function getBienGeneralLastReadAt(userId: string): string | null {
  return localStorage.getItem(`${LAST_READ_KEY_PREFIX}${userId}`);
}

export async function markBienGeneralAsRead(userId: string): Promise<void> {
  const lastReadAt = new Date().toISOString();
  localStorage.setItem(`${LAST_READ_KEY_PREFIX}${userId}`, lastReadAt);
  if (!isSupabaseConfigured()) return;
  const { error } = await supabase.from('bien_general_reads').upsert({
    user_id: userId,
    last_read_at: lastReadAt,
    updated_at: lastReadAt,
  }, { onConflict: 'user_id' });
  if (error) throw error;
}

function mapMessage(row: Record<string, unknown>, attachmentUrl?: string): BienGeneralMessage {
  return {
    id: String(row.id),
    senderId: String(row.sender_id),
    senderName: String(row.sender_name || 'Hermano'),
    message: String(row.message || ''),
    attachmentPath: row.attachment_path as string | undefined,
    attachmentName: row.attachment_name as string | undefined,
    attachmentType: row.attachment_type as string | undefined,
    attachmentSize: row.attachment_size as number | undefined,
    attachmentUrl,
    createdAt: String(row.created_at),
    editedAt: row.edited_at ? String(row.edited_at) : undefined,
    deletedAt: row.deleted_at ? String(row.deleted_at) : undefined,
    deletedBy: row.deleted_by ? String(row.deleted_by) : undefined,
    deletedMessage: row.deleted_message ? String(row.deleted_message) : undefined,
  };
}

export const bienGeneralService = {
  async getUnreadCount(userId: string): Promise<number> {
    if (!isSupabaseConfigured()) return 0;
    let query = supabase
      .from('bien_general_messages')
      .select('id', { count: 'exact', head: true })
      .neq('sender_id', userId);
    const { data: readState } = await supabase
      .from('bien_general_reads')
      .select('last_read_at')
      .eq('user_id', userId)
      .maybeSingle();
    const lastReadAt = readState?.last_read_at || getBienGeneralLastReadAt(userId);
    if (lastReadAt) query = query.gt('created_at', lastReadAt);
    const { count, error } = await query;
    if (error) throw error;
    return count || 0;
  },

  async getMessages(includeDeletedContent = false): Promise<BienGeneralMessage[]> {
    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');
    const { data, error } = await supabase
      .from('bien_general_messages')
      .select('*')
      .order('created_at', { ascending: true })
      .limit(300);
    if (error) throw error;

    const rows = data || [];
    const paths = rows.map((row) => row.attachment_path).filter(Boolean) as string[];
    const urls = new Map<string, string>();
    if (paths.length > 0) {
      const { data: signed, error: signedError } = await supabase.storage
        .from(BUCKET)
        .createSignedUrls(paths, 60 * 60);
      if (signedError) throw signedError;
      (signed || []).forEach((item, index) => {
        if (item.signedUrl) urls.set(paths[index], item.signedUrl);
      });
    }
    const deletedIds = rows.filter((row) => row.deleted_at).map((row) => String(row.id));
    const { data: deletedRows } = includeDeletedContent && deletedIds.length > 0
      ? await supabase.from('bien_general_deleted_messages').select('message_id, original_message, deleted_at, deleted_by').in('message_id', deletedIds)
      : { data: [] };
    const auditByMessageId = new Map((deletedRows || []).map((row) => [String(row.message_id), row]));
    return rows.map((row) => {
      const audit = auditByMessageId.get(String(row.id));
      return mapMessage({
        ...row,
        deleted_message: audit?.original_message,
        deleted_at: audit?.deleted_at || row.deleted_at,
        deleted_by: audit?.deleted_by || row.deleted_by,
      }, row.attachment_path ? urls.get(row.attachment_path) : undefined);
    });
  },

  async sendMessage(input: { message: string; senderName: string; file?: File }): Promise<BienGeneralMessage> {
    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');
    const cleanMessage = input.message.trim();
    if (!cleanMessage && !input.file) throw new Error('Escribe un mensaje o adjunta un archivo.');
    if (input.file && input.file.size > MAX_ATTACHMENT_SIZE) throw new Error('El adjunto no puede superar 10 MB.');

    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('Debes iniciar sesión para enviar mensajes.');

    let attachmentPath: string | undefined;
    if (input.file) {
      const safeName = input.file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      attachmentPath = `${user.id}/${crypto.randomUUID()}-${safeName}`;
      const { error: uploadError } = await supabase.storage.from(BUCKET).upload(attachmentPath, input.file, {
        contentType: input.file.type || 'application/octet-stream',
        upsert: false,
      });
      if (uploadError) throw uploadError;
    }

    const { data, error } = await supabase.from('bien_general_messages').insert({
      sender_id: user.id,
      sender_name: input.senderName.trim() || 'Hermano',
      message: cleanMessage,
      attachment_path: attachmentPath || null,
      attachment_name: input.file?.name || null,
      attachment_type: input.file?.type || null,
      attachment_size: input.file?.size || null,
    }).select('*').single();
    if (error) {
      if (attachmentPath) await supabase.storage.from(BUCKET).remove([attachmentPath]);
      if (error.message?.includes('ANTI_SPAM_RATE_LIMIT')) {
        throw new Error('Anti-spam: espera un momento antes de enviar más mensajes.');
      }
      if (error.message?.includes('ANTI_SPAM_DUPLICATE')) {
        throw new Error('Ese mensaje ya fue enviado recientemente.');
      }
      throw error;
    }

    let attachmentUrl: string | undefined;
    if (attachmentPath) {
      const { data: signed } = await supabase.storage.from(BUCKET).createSignedUrl(attachmentPath, 60 * 60);
      attachmentUrl = signed?.signedUrl;
    }
    return mapMessage(data, attachmentUrl);
  },

  async deleteMessage(message: BienGeneralMessage): Promise<void> {
    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');
    const { error } = await supabase.rpc('delete_bien_general_message', { target_message_id: message.id });
    if (error) throw error;
  },

  async updateMessage(messageId: string, message: string): Promise<BienGeneralMessage> {
    if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado.');
    const { data, error } = await supabase
      .from('bien_general_messages')
      .update({ message: message.trim(), edited_at: new Date().toISOString() })
      .eq('id', messageId)
      .select('*')
      .single();
    if (error) throw error;

    let attachmentUrl: string | undefined;
    if (data.attachment_path) {
      const { data: signed } = await supabase.storage.from(BUCKET).createSignedUrl(data.attachment_path, 60 * 60);
      attachmentUrl = signed?.signedUrl;
    }
    return mapMessage(data, attachmentUrl);
  },
};
