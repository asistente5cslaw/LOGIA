import { useEffect, useRef, useState } from 'react';
import { Check, Download, Edit3, FileText, Image, Paperclip, Send, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/shared/PageHeader';
import { bienGeneralService } from '@/services/bienGeneralService';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';
import type { BienGeneralMessage } from '@/types';
import { pushNotificationService } from '@/services/pushNotificationService';

function formatChatTime(value: string): string {
  return new Intl.DateTimeFormat('es-PA', { hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(value));
}

function formatFileSize(size?: number): string {
  if (!size) return '';
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

export function BienGeneralPage() {
  const { user } = useAuth();
  const [messages, setMessages] = useState<BienGeneralMessage[]>([]);
  const [message, setMessage] = useState('');
  const [file, setFile] = useState<File | undefined>();
  const [isLoading, setIsLoading] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editingMessageText, setEditingMessageText] = useState('');
  const [isUpdating, setIsUpdating] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const displayName = user?.displayName || user?.profile?.displayName || 'Hermano';

  const loadMessages = async () => {
    try {
      setMessages(await bienGeneralService.getMessages());
    } catch {
      toast.error('No se pudo cargar Bien General.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => { void loadMessages(); }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  useEffect(() => {
    if (!isSupabaseConfigured()) return undefined;
    const channel = supabase.channel('bien-general-chat')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'bien_general_messages' }, () => { void loadMessages(); })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'bien_general_messages' }, () => { void loadMessages(); })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'bien_general_messages' }, () => { void loadMessages(); });
    channel.subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, []);

  const handleSend = async () => {
    if ((!message.trim() && !file) || isSending) return;
    setIsSending(true);
    try {
      const created = await bienGeneralService.sendMessage({ message, senderName: displayName, file });
      setMessages((current) => [...current, created]);
      setMessage('');
      setFile(undefined);
      if (fileInputRef.current) fileInputRef.current.value = '';
      try {
        await pushNotificationService.notifyBienGeneralMessage(displayName, message, Boolean(file));
      } catch (notificationError) {
        console.warn('El mensaje se guardó, pero no se pudo enviar la notificación push:', notificationError);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo enviar el mensaje.');
    } finally {
      setIsSending(false);
    }
  };

  const handleDelete = async (item: BienGeneralMessage) => {
    try {
      await bienGeneralService.deleteMessage(item);
      setMessages((current) => current.filter((messageItem) => messageItem.id !== item.id));
    } catch { toast.error('No se pudo eliminar el mensaje.'); }
  };

  const startEditing = (item: BienGeneralMessage) => {
    setEditingMessageId(item.id);
    setEditingMessageText(item.message);
  };

  const cancelEditing = () => {
    setEditingMessageId(null);
    setEditingMessageText('');
  };

  const handleUpdate = async (item: BienGeneralMessage) => {
    if (isUpdating) return;
    if (!editingMessageText.trim() && !item.attachmentPath) {
      toast.error('El mensaje no puede quedar vacío.');
      return;
    }
    setIsUpdating(true);
    try {
      const updated = await bienGeneralService.updateMessage(item.id, editingMessageText);
      setMessages((current) => current.map((messageItem) => messageItem.id === item.id ? updated : messageItem));
      cancelEditing();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo editar el mensaje.');
    } finally {
      setIsUpdating(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col px-4 pt-2.5 pb-4 sm:px-6 sm:py-6 md:px-8 max-w-5xl mx-auto w-full">
      <PageHeader title="Bien General" subtitle="Conversación general de la Logia Unión Fraternal No. 21" />
      <div className="mt-4 flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-border bg-[#efe7df] shadow-card">
        <div className="flex-1 overflow-y-auto p-3 sm:p-5">
          {isLoading ? <p className="py-12 text-center text-sm text-ink-muted">Cargando conversación…</p> : messages.length === 0 ? (
            <div className="flex h-full min-h-[300px] items-center justify-center text-center text-sm text-ink-muted">Aún no hay mensajes. Inicia la conversación.</div>
          ) : (
            <div className="space-y-2">
              {messages.map((item) => {
                const mine = item.senderId === user?.id;
                return (
                  <div key={item.id} className={`group flex ${mine ? 'justify-end' : 'justify-start'}`}>
                    <div className={`relative max-w-[88%] rounded-2xl px-3 py-2 shadow-sm sm:max-w-[70%] ${mine ? 'rounded-br-sm bg-[#d9fdd3]' : 'rounded-bl-sm bg-white'}`}>
                      {!mine && <p className="mb-0.5 text-xs font-bold text-primary">{item.senderName}</p>}
                      {editingMessageId === item.id ? (
                        <div className="space-y-2">
                          <textarea
                            value={editingMessageText}
                            onChange={(event) => setEditingMessageText(event.target.value)}
                            onKeyDown={(event) => {
                              if (event.key === 'Escape') cancelEditing();
                              if (event.key === 'Enter' && !event.shiftKey) {
                                event.preventDefault();
                                void handleUpdate(item);
                              }
                            }}
                            autoFocus
                            rows={2}
                            className="min-h-[44px] w-full resize-none rounded-xl border border-primary/30 bg-white px-3 py-2 text-sm text-ink outline-none focus:border-primary"
                          />
                          <div className="flex justify-end gap-1.5">
                            <button type="button" onClick={cancelEditing} disabled={isUpdating} className="rounded-lg px-2 py-1 text-[11px] font-semibold text-ink-secondary hover:bg-black/5">Cancelar</button>
                            <button type="button" onClick={() => void handleUpdate(item)} disabled={isUpdating} className="inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1 text-[11px] font-semibold text-white disabled:opacity-50"><Check className="h-3 w-3" />Guardar</button>
                          </div>
                        </div>
                      ) : item.message ? <p className="whitespace-pre-wrap break-words text-sm text-ink">{item.message}</p> : null}
                      {item.attachmentUrl && (
                        <a href={item.attachmentUrl} target="_blank" rel="noreferrer" className="mt-2 flex items-center gap-2 rounded-xl border border-black/10 bg-white/60 p-2 text-xs text-primary hover:bg-white">
                          {item.attachmentType?.startsWith('image/') ? <Image className="h-4 w-4 shrink-0" /> : <FileText className="h-4 w-4 shrink-0" />}
                          <span className="min-w-0 flex-1 truncate">{item.attachmentName}</span>
                          <Download className="h-3.5 w-3.5 shrink-0" />
                        </a>
                      )}
                      <div className="mt-1 flex items-center justify-end gap-1.5 text-[10px] text-ink-muted">
                        <span>{formatChatTime(item.createdAt)}{item.editedAt ? ' · editado' : ''}</span>
                        {mine && editingMessageId !== item.id && <div className="flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                          <button type="button" onClick={() => startEditing(item)} title="Editar mensaje" className="hover:text-primary"><Edit3 className="h-3 w-3" /></button>
                          <button type="button" onClick={() => void handleDelete(item)} title="Eliminar mensaje" className="hover:text-destructive"><Trash2 className="h-3 w-3" /></button>
                        </div>}
                      </div>
                    </div>
                  </div>
                );
              })}
              <div ref={bottomRef} />
            </div>
          )}
        </div>
        {file && (
          <div className="flex items-center gap-2 border-t border-black/10 bg-white/60 px-3 py-2 text-xs text-ink-secondary">
            <Paperclip className="h-3.5 w-3.5" /><span className="min-w-0 flex-1 truncate">{file.name} · {formatFileSize(file.size)}</span>
            <button type="button" onClick={() => { setFile(undefined); if (fileInputRef.current) fileInputRef.current.value = ''; }}><X className="h-4 w-4" /></button>
          </div>
        )}
        <div className="flex items-end gap-2 border-t border-black/10 bg-[#f0f2f5] p-2.5">
          <input ref={fileInputRef} type="file" className="hidden" onChange={(event) => setFile(event.target.files?.[0])} />
          <button type="button" onClick={() => fileInputRef.current?.click()} title="Adjuntar archivo" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-ink-muted hover:bg-black/5 hover:text-primary"><Paperclip className="h-5 w-5" /></button>
          <textarea value={message} onChange={(event) => setMessage(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void handleSend(); } }} rows={1} placeholder="Escribe un mensaje…" className="max-h-28 min-h-[40px] flex-1 resize-none rounded-2xl border border-border bg-white px-4 py-2.5 text-sm text-ink outline-none focus:border-primary" />
          <button type="button" onClick={() => void handleSend()} disabled={isSending || (!message.trim() && !file)} title="Enviar mensaje" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-white transition-colors hover:bg-primary-pressed disabled:cursor-not-allowed disabled:opacity-50"><Send className="h-4 w-4" /></button>
        </div>
      </div>
    </div>
  );
}
