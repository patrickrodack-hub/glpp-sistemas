import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  CheckSquare,
  Download,
  FileText,
  Forward,
  Globe,
  Inbox,
  Mail,
  MailOpen,
  MessageCircle,
  Paperclip,
  PenSquare,
  Plus,
  RefreshCw,
  Reply,
  RotateCcw,
  Search,
  Send,
  Square,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { Company, InboxAttachment, InboxMessage } from '../../types';

interface OutlookInboxModuleProps {
  company: Company | null;
  onUnreadCountChange?: (count: number) => void;
}

type FolderKey = 'inbox' | 'starred' | 'sent' | 'drafts' | 'archived' | 'trash';
type FilterMode = 'all' | 'unread' | 'attachments' | 'whatsapp' | 'email';

interface FolderCounts {
  inbox: number;
  inboxUnread: number;
  starred: number;
  sent: number;
  drafts: number;
  archived: number;
  trash: number;
}

const MAX_FILE_BYTES = 2.5 * 1024 * 1024;
const ALLOWED_EXT_HINT =
  'PNG, JPG, WEBP, GIF, PDF, ZIP, TXT (até 2,5 MB) ou imagem pela Web (URL https://...)';

function parseAttachments(json?: string): InboxAttachment[] {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function parseLabels(json?: string): string[] {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatMessageDate(dateStr?: string): string {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const sameDay =
    d.getDate() === now.getDate() &&
    d.getMonth() === now.getMonth() &&
    d.getFullYear() === now.getFullYear();
  if (sameDay) {
    return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
}

function formatFullDateTime(dateStr?: string): string {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function digitsOnly(val: string): string {
  const digits = val.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits;
}

function readFilesAsAttachments(files: FileList): Promise<InboxAttachment[]> {
  const arr = Array.from(files).slice(0, 5);
  return Promise.all(
    arr.map(
      (file) =>
        new Promise<InboxAttachment>((resolve, reject) => {
          if (file.size > MAX_FILE_BYTES) {
            reject(new Error(`O arquivo "${file.name}" ultrapassa 2,5 MB.`));
            return;
          }
          const reader = new FileReader();
          reader.onload = () => {
            resolve({
              name: file.name,
              type: file.type || 'application/octet-stream',
              size: file.size,
              dataUrl: String(reader.result || ''),
            });
          };
          reader.onerror = () => reject(new Error(`Falha ao ler "${file.name}".`));
          reader.readAsDataURL(file);
        }),
    ),
  );
}

export const OutlookInboxModule: React.FC<OutlookInboxModuleProps> = ({
  company,
  onUnreadCountChange,
}) => {
  const [messages, setMessages] = useState<InboxMessage[]>([]);
  const [counts, setCounts] = useState<FolderCounts>({
    inbox: 0,
    inboxUnread: 0,
    starred: 0,
    sent: 0,
    drafts: 0,
    archived: 0,
    trash: 0,
  });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [activeFolder, setActiveFolder] = useState<FolderKey>('inbox');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [checkedIds, setCheckedIds] = useState<number[]>([]);

  // Inline reply / forward state
  const [replyMode, setReplyMode] = useState<'reply' | 'forward' | null>(null);
  const [replyTo, setReplyTo] = useState('');
  const [replySubject, setReplySubject] = useState('');
  const [replyBody, setReplyBody] = useState('');
  const [replyChannel, setReplyChannel] = useState<'email' | 'whatsapp' | 'portal'>('email');
  const [replyAttachments, setReplyAttachments] = useState<InboxAttachment[]>([]);
  const [replyWebUrlOpen, setReplyWebUrlOpen] = useState(false);
  const [replyWebUrl, setReplyWebUrl] = useState('');
  const replyFileRef = useRef<HTMLInputElement>(null);

  // Compose modal state
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeDraftId, setComposeDraftId] = useState<number | null>(null);
  const [composeTo, setComposeTo] = useState('');
  const [composeSubject, setComposeSubject] = useState('');
  const [composeBody, setComposeBody] = useState('');
  const [composeChannel, setComposeChannel] = useState<'email' | 'whatsapp' | 'portal'>('email');
  const [composeOrderNumber, setComposeOrderNumber] = useState('');
  const [composeAttachments, setComposeAttachments] = useState<InboxAttachment[]>([]);
  const [composeWebUrlOpen, setComposeWebUrlOpen] = useState(false);
  const [composeWebUrl, setComposeWebUrl] = useState('');
  const composeFileRef = useRef<HTMLInputElement>(null);

  // Image lightbox preview
  const [previewImg, setPreviewImg] = useState<{ name: string; dataUrl: string } | null>(null);

  const loadMessages = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<{ messages: InboxMessage[]; counts: FolderCounts }>('/messages');
      setMessages(data.messages || []);
      if (data.counts) {
        setCounts(data.counts);
        onUnreadCountChange?.(data.counts.inboxUnread);
      }
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message || 'Erro ao carregar mensagens.' });
    } finally {
      setLoading(false);
    }
  }, [onUnreadCountChange]);

  useEffect(() => {
    loadMessages();
  }, [loadMessages]);

  const filteredMessages = useMemo(() => {
    const q = search.trim().toLowerCase();
    return messages.filter((m) => {
      if (activeFolder === 'starred') {
        if (!m.isStarred || m.folder === 'trash') return false;
      } else if (m.folder !== activeFolder) {
        return false;
      }

      if (filterMode === 'unread' && m.isRead) return false;
      if (filterMode === 'attachments' && parseAttachments(m.attachmentsJson).length === 0) return false;
      if (filterMode === 'whatsapp' && m.channel !== 'whatsapp') return false;
      if (filterMode === 'email' && m.channel !== 'email') return false;

      if (q) {
        const hay = `${m.fromName} ${m.fromContact} ${m.toContact} ${m.subject} ${m.body} ${m.orderNumber}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [messages, activeFolder, filterMode, search]);

  const selectedMessage = useMemo(
    () => messages.find((m) => m.id === selectedId) ?? null,
    [messages, selectedId],
  );

  // Keep selection valid when changing folder
  useEffect(() => {
    if (selectedId && !filteredMessages.some((m) => m.id === selectedId)) {
      setSelectedId(filteredMessages[0]?.id ?? null);
      setReplyMode(null);
    } else if (!selectedId && filteredMessages.length > 0) {
      setSelectedId(filteredMessages[0].id);
    }
  }, [activeFolder, filteredMessages, selectedId]);

  const handleSelectMessage = async (msg: InboxMessage) => {
    setSelectedId(msg.id);
    setReplyMode(null);
    if (msg.folder === 'drafts') {
      // Allow quick opening draft in composer
      return;
    }
    if (!msg.isRead) {
      try {
        await apiFetch(`/messages/${msg.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ isRead: true }),
        });
        setMessages((prev) => prev.map((x) => (x.id === msg.id ? { ...x, isRead: true } : x)));
        setCounts((prev) => {
          const nextUnread = Math.max(0, prev.inboxUnread - (msg.folder === 'inbox' ? 1 : 0));
          onUnreadCountChange?.(nextUnread);
          return { ...prev, inboxUnread: nextUnread };
        });
      } catch {
        // silent
      }
    }
  };

  const patchMessage = async (id: number, patch: Record<string, unknown>, successText?: string) => {
    setBusy(true);
    try {
      await apiFetch(`/messages/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      await loadMessages();
      if (successText) setFeedback({ type: 'ok', text: successText });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message || 'Erro ao atualizar mensagem.' });
    } finally {
      setBusy(false);
    }
  };

  const deleteMessage = async (id: number, permanent = false) => {
    setBusy(true);
    try {
      await apiFetch(`/messages/${id}${permanent ? '?permanent=true' : ''}`, {
        method: 'DELETE',
      });
      setCheckedIds((prev) => prev.filter((x) => x !== id));
      if (selectedId === id) setSelectedId(null);
      await loadMessages();
      setFeedback({
        type: 'ok',
        text: permanent ? 'Mensagem excluída permanentemente.' : 'Mensagem movida para a Lixeira.',
      });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message || 'Erro ao remover mensagem.' });
    } finally {
      setBusy(false);
    }
  };

  const handleBulkAction = async (
    action: 'markRead' | 'markUnread' | 'archive' | 'trash' | 'restore' | 'deletePermanent',
  ) => {
    if (checkedIds.length === 0) return;
    setBusy(true);
    try {
      await apiFetch('/messages/bulk', {
        method: 'POST',
        body: JSON.stringify({ ids: checkedIds, action }),
      });
      setCheckedIds([]);
      await loadMessages();
      setFeedback({ type: 'ok', text: 'Ação aplicada às mensagens selecionadas.' });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message || 'Erro na ação em lote.' });
    } finally {
      setBusy(false);
    }
  };

  const openInlineReply = (mode: 'reply' | 'forward') => {
    if (!selectedMessage) return;
    setReplyMode(mode);
    setReplyChannel(
      selectedMessage.channel === 'whatsapp'
        ? 'whatsapp'
        : selectedMessage.channel === 'email'
          ? 'email'
          : 'portal',
    );
    setReplyTo(mode === 'reply' ? selectedMessage.fromContact : '');
    setReplySubject(
      mode === 'reply'
        ? selectedMessage.subject.startsWith('Re:')
          ? selectedMessage.subject
          : `Re: ${selectedMessage.subject}`
        : `Enc: ${selectedMessage.subject}`,
    );
    setReplyBody(
      mode === 'forward'
        ? `\n\n--- Mensagem encaminhada ---\nDe: ${selectedMessage.fromName} (${selectedMessage.fromContact})\nAssunto: ${selectedMessage.subject}\n\n${selectedMessage.body}`
        : '',
    );
    setReplyAttachments([]);
  };

  const handleSendInlineReply = async (saveAsDraft = false) => {
    if (!selectedMessage) return;
    setBusy(true);
    setFeedback(null);
    try {
      await apiFetch('/messages', {
        method: 'POST',
        body: JSON.stringify({
          folder: saveAsDraft ? 'drafts' : 'sent',
          channel: replyChannel,
          toContact: replyTo,
          subject: replySubject,
          body: replyBody,
          orderId: selectedMessage.orderId,
          orderNumber: selectedMessage.orderNumber,
          parentMessageId: selectedMessage.id,
          attachments: replyAttachments,
        }),
      });
      setReplyMode(null);
      setReplyBody('');
      setReplyAttachments([]);
      await loadMessages();
      setFeedback({
        type: 'ok',
        text: saveAsDraft
          ? 'Rascunho salvo em Rascunhos.'
          : 'Resposta registrada em Enviados com sucesso!',
      });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message || 'Erro ao enviar resposta.' });
    } finally {
      setBusy(false);
    }
  };

  const openNewCompose = (draft?: InboxMessage) => {
    if (draft) {
      setComposeDraftId(draft.id);
      setComposeTo(draft.toContact === '(Sem destinatário)' ? '' : draft.toContact);
      setComposeSubject(draft.subject === '(Sem assunto)' ? '' : draft.subject);
      setComposeBody(draft.body);
      setComposeChannel(
        draft.channel === 'whatsapp' ? 'whatsapp' : draft.channel === 'portal' ? 'portal' : 'email',
      );
      setComposeOrderNumber(draft.orderNumber || '');
      setComposeAttachments(parseAttachments(draft.attachmentsJson));
    } else {
      setComposeDraftId(null);
      setComposeTo('');
      setComposeSubject('');
      setComposeBody('');
      setComposeChannel('email');
      setComposeOrderNumber('');
      setComposeAttachments([]);
    }
    setComposeOpen(true);
  };

  const handleSendCompose = async (saveAsDraft = false) => {
    setBusy(true);
    setFeedback(null);
    try {
      if (composeDraftId && saveAsDraft) {
        await apiFetch(`/messages/${composeDraftId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            toContact: composeTo || '(Sem destinatário)',
            subject: composeSubject || '(Sem assunto)',
            body: composeBody,
          }),
        });
      } else {
        await apiFetch('/messages', {
          method: 'POST',
          body: JSON.stringify({
            folder: saveAsDraft ? 'drafts' : 'sent',
            channel: composeChannel,
            toContact: composeTo,
            subject: composeSubject,
            body: composeBody,
            orderNumber: composeOrderNumber,
            attachments: composeAttachments,
          }),
        });
        if (composeDraftId && !saveAsDraft) {
          await apiFetch(`/messages/${composeDraftId}?permanent=true`, { method: 'DELETE' });
        }
      }
      setComposeOpen(false);
      await loadMessages();
      setFeedback({
        type: 'ok',
        text: saveAsDraft ? 'Rascunho salvo com sucesso.' : 'Mensagem enviada e arquivada em Enviados.',
      });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message || 'Erro ao enviar mensagem.' });
    } finally {
      setBusy(false);
    }
  };

  const handleAttachFiles = async (files: FileList | null, target: 'reply' | 'compose') => {
    if (!files || files.length === 0) return;
    try {
      const encoded = await readFilesAsAttachments(files);
      if (target === 'reply') {
        setReplyAttachments((prev) => [...prev, ...encoded].slice(0, 5));
      } else {
        setComposeAttachments((prev) => [...prev, ...encoded].slice(0, 5));
      }
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message || 'Não foi possível anexar arquivo.' });
    }
  };

  const handleAttachWebUrl = (target: 'reply' | 'compose') => {
    const raw = (target === 'reply' ? replyWebUrl : composeWebUrl).trim();
    if (!raw) return;
    if (!/^https?:\/\//i.test(raw)) {
      setFeedback({ type: 'err', text: 'A URL da imagem da web deve começar com https:// ou http://' });
      return;
    }
    let displayName = 'imagem-web.jpg';
    try {
      const parsed = new URL(raw);
      const lastSeg = parsed.pathname.split('/').filter(Boolean).pop();
      displayName = lastSeg ? decodeURIComponent(lastSeg).slice(0, 80) : parsed.hostname;
    } catch {
      setFeedback({ type: 'err', text: 'URL inválida. Cole um endereço https:// válido.' });
      return;
    }
    const item: InboxAttachment = {
      name: displayName,
      type: 'image/url',
      size: 0,
      dataUrl: raw,
    };
    if (target === 'reply') {
      setReplyAttachments((prev) => [...prev, item].slice(0, 5));
      setReplyWebUrl('');
      setReplyWebUrlOpen(false);
    } else {
      setComposeAttachments((prev) => [...prev, item].slice(0, 5));
      setComposeWebUrl('');
      setComposeWebUrlOpen(false);
    }
  };

  const toggleChecked = (id: number) => {
    setCheckedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const allVisibleChecked =
    filteredMessages.length > 0 && filteredMessages.every((m) => checkedIds.includes(m.id));

  const toggleAllVisible = () => {
    if (allVisibleChecked) {
      setCheckedIds([]);
    } else {
      setCheckedIds(filteredMessages.map((m) => m.id));
    }
  };

  const folders: Array<{ id: FolderKey; label: string; icon: React.ReactNode; count: number; badgeBold?: boolean }> = [
    {
      id: 'inbox',
      label: 'Caixa de Entrada',
      icon: <Inbox className="h-4 w-4" />,
      count: counts.inboxUnread > 0 ? counts.inboxUnread : counts.inbox,
      badgeBold: counts.inboxUnread > 0,
    },
    { id: 'starred', label: 'Com Estrela', icon: <Star className="h-4 w-4" />, count: counts.starred },
    { id: 'sent', label: 'Enviados', icon: <Send className="h-4 w-4" />, count: counts.sent },
    { id: 'drafts', label: 'Rascunhos', icon: <FileText className="h-4 w-4" />, count: counts.drafts },
    { id: 'archived', label: 'Arquivados', icon: <Archive className="h-4 w-4" />, count: counts.archived },
    { id: 'trash', label: 'Lixeira', icon: <Trash2 className="h-4 w-4" />, count: counts.trash },
  ];

  const selectedAttachments = selectedMessage ? parseAttachments(selectedMessage.attachmentsJson) : [];
  const selectedLabels = selectedMessage ? parseLabels(selectedMessage.labelsJson) : [];

  // Build WhatsApp & Mailto reply links for selected message
  const selectedWaDigits = selectedMessage ? digitsOnly(selectedMessage.fromContact) : '';
  const selectedWhatsAppHref = selectedWaDigits
    ? `https://wa.me/${selectedWaDigits}?text=${encodeURIComponent(
        `Olá ${selectedMessage?.fromName || ''}! Sobre "${selectedMessage?.subject || 'seu pedido'}" (${company?.tradeName || 'Atendimento'}): `,
      )}`
    : null;
  const selectedEmailAddr =
    selectedMessage && selectedMessage.fromContact.includes('@')
      ? selectedMessage.fromContact.trim()
      : '';
  const selectedMailtoHref = selectedEmailAddr
    ? `mailto:${selectedEmailAddr}?subject=${encodeURIComponent(
        `Re: ${selectedMessage?.subject || ''}`,
      )}&body=${encodeURIComponent(`Olá ${selectedMessage?.fromName || ''},\n\n`)}`
    : null;

  return (
    <div className="space-y-4">
      {/* Header & Outlook Action Ribbon */}
      <div className="erp-glass-card rounded-2xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className="flex h-10 w-10 items-center justify-center rounded-xl text-white shadow-sm"
              style={{ background: 'var(--brand-gradient)' }}
            >
              <Mail className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">
                Caixa de Mensagens
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Central de atendimento estilo Outlook — pedidos, artes de personalização, WhatsApp e E-mail de{' '}
                <strong className="font-semibold text-slate-700 dark:text-slate-200">
                  {company?.tradeName || 'sua empresa'}
                </strong>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => openNewCompose()}
              className="inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:brightness-110"
              style={{ background: 'var(--brand-gradient)' }}
            >
              <PenSquare className="h-4 w-4" />
              Nova Mensagem
            </button>
            <button
              type="button"
              onClick={loadMessages}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white/70 px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-white dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Atualizar
            </button>
          </div>
        </div>

        {/* Search + Filter + Bulk Actions Bar */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 pt-3 dark:border-slate-700/70">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por cliente, pedido, assunto, e-mail ou conteúdo..."
              className="w-full rounded-xl border border-slate-200/80 bg-white/80 py-1.5 pl-9 pr-3 text-xs text-slate-800 outline-none focus:border-[var(--brand-accent)] dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-100"
            />
          </div>

          {checkedIds.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-slate-100/90 px-2.5 py-1 dark:bg-slate-800/90">
              <span className="mr-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                {checkedIds.length} selecionada(s):
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleBulkAction('markRead')}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-white dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <MailOpen className="h-3.5 w-3.5" /> Lida
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleBulkAction('markUnread')}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-white dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <Mail className="h-3.5 w-3.5" /> Não lida
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleBulkAction('archive')}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-white dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <Archive className="h-3.5 w-3.5" /> Arquivar
              </button>
              {activeFolder === 'trash' ? (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleBulkAction('restore')}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-emerald-700 hover:bg-white dark:text-emerald-300 dark:hover:bg-slate-700"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Restaurar
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleBulkAction('deletePermanent')}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-rose-600 hover:bg-white dark:text-rose-400 dark:hover:bg-slate-700"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Excluir Definitivo
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleBulkAction('trash')}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-rose-600 hover:bg-white dark:text-rose-400 dark:hover:bg-slate-700"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Lixeira
                </button>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  { id: 'all', label: 'Todas' },
                  { id: 'unread', label: 'Não lidas' },
                  { id: 'attachments', label: 'Com anexos' },
                  { id: 'whatsapp', label: 'WhatsApp' },
                  { id: 'email', label: 'E-mail' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilterMode(f.id)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                    filterMode === f.id
                      ? 'bg-[var(--brand-accent)] text-white shadow-sm'
                      : 'bg-slate-100/80 text-slate-600 hover:bg-slate-200/80 dark:bg-slate-800/70 dark:text-slate-300'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {feedback && (
          <div
            className={`mt-3 flex items-center justify-between rounded-xl px-3 py-2 text-xs font-medium ${
              feedback.type === 'ok'
                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:border-emerald-800/60'
                : 'bg-rose-50 text-rose-800 border border-rose-200 dark:bg-rose-950/40 dark:text-rose-200 dark:border-rose-800/60'
            }`}
          >
            <span>{feedback.text}</span>
            <button type="button" onClick={() => setFeedback(null)} className="ml-2 opacity-70 hover:opacity-100">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* 3-Pane Outlook Workspace */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12 min-h-[580px]">
        {/* Pane 1: Folders Sidebar */}
        <aside className="erp-glass-card rounded-2xl p-3 lg:col-span-2 flex flex-col gap-1">
          <div className="px-2 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Pastas
          </div>
          {folders.map((folder) => {
            const active = activeFolder === folder.id;
            return (
              <button
                key={folder.id}
                type="button"
                onClick={() => {
                  setActiveFolder(folder.id);
                  setCheckedIds([]);
                }}
                className={`flex items-center justify-between rounded-xl px-3 py-2 text-xs font-medium transition ${
                  active
                    ? 'text-white shadow-sm'
                    : 'text-slate-700 hover:bg-slate-100/80 dark:text-slate-200 dark:hover:bg-slate-800/70'
                }`}
                style={active ? { background: 'var(--brand-gradient)' } : undefined}
              >
                <span className="flex items-center gap-2 truncate">
                  {folder.icon}
                  <span className="truncate">{folder.label}</span>
                </span>
                {folder.count > 0 && (
                  <span
                    className={`ml-1 rounded-md px-1.5 py-0.5 text-[10px] ${
                      active
                        ? 'bg-white/25 text-white font-bold'
                        : folder.badgeBold
                          ? 'bg-[var(--brand-accent)] text-white font-bold'
                          : 'bg-slate-200/80 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {folder.count}
                  </span>
                )}
              </button>
            );
          })}

          <div className="mt-auto rounded-xl border border-slate-200/70 bg-slate-50/70 p-2.5 text-[11px] text-slate-500 dark:border-slate-700/70 dark:bg-slate-900/40 dark:text-slate-400">
            <div className="font-semibold text-slate-700 dark:text-slate-200 mb-1">Canais cadastrados</div>
            <div className="truncate">
              <strong>WhatsApp:</strong> {company?.whatsapp || company?.phone || 'Não informado'}
            </div>
            <div className="truncate">
              <strong>E-mail:</strong> {company?.email || 'Não informado'}
            </div>
          </div>
        </aside>

        {/* Pane 2: Message List */}
        <section className="erp-glass-card rounded-2xl lg:col-span-4 flex flex-col overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-200/70 px-3 py-2.5 dark:border-slate-700/70">
            <button
              type="button"
              onClick={toggleAllVisible}
              className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
            >
              {allVisibleChecked ? (
                <CheckSquare className="h-4 w-4 text-[var(--brand-accent)]" />
              ) : (
                <Square className="h-4 w-4 text-slate-400" />
              )}
              <span>{filteredMessages.length} mensagem(ns)</span>
            </button>
            <span className="text-[11px] text-slate-400">
              {folders.find((f) => f.id === activeFolder)?.label}
            </span>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-200/60 dark:divide-slate-700/60 max-h-[620px]">
            {loading ? (
              <div className="p-8 text-center text-xs text-slate-400">Carregando mensagens...</div>
            ) : filteredMessages.length === 0 ? (
              <div className="flex flex-col items-center justify-center p-10 text-center">
                <Inbox className="h-9 w-9 text-slate-300 dark:text-slate-600 mb-2" />
                <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Nenhuma mensagem nesta pasta
                </p>
                <p className="mt-1 text-[11px] text-slate-400 max-w-[220px]">
                  Quando clientes enviarem arquivos de personalização após o pagamento, elas aparecerão aqui automaticamente.
                </p>
              </div>
            ) : (
              filteredMessages.map((msg) => {
                const isSelected = msg.id === selectedId;
                const isChecked = checkedIds.includes(msg.id);
                const atts = parseAttachments(msg.attachmentsJson);
                const unread = !msg.isRead;
                return (
                  <div
                    key={msg.id}
                    onClick={() => handleSelectMessage(msg)}
                    className={`group flex cursor-pointer items-start gap-2.5 px-3 py-3 transition ${
                      isSelected
                        ? 'bg-[var(--brand-accent)]/10 border-l-[3px] border-l-[var(--brand-accent)]'
                        : unread
                          ? 'bg-white/90 hover:bg-slate-50 dark:bg-slate-800/70 dark:hover:bg-slate-800'
                          : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleChecked(msg.id);
                      }}
                      className="mt-0.5 text-slate-400 hover:text-[var(--brand-accent)]"
                      aria-label="Selecionar mensagem"
                    >
                      {isChecked ? (
                        <CheckSquare className="h-4 w-4 text-[var(--brand-accent)]" />
                      ) : (
                        <Square className="h-4 w-4" />
                      )}
                    </button>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {unread && (
                            <span
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{ backgroundColor: 'var(--brand-accent)' }}
                            />
                          )}
                          <span
                            className={`truncate text-xs ${
                              unread
                                ? 'font-bold text-slate-900 dark:text-white'
                                : 'font-medium text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            {msg.direction === 'outbound' ? `Para: ${msg.toContact}` : msg.fromName}
                          </span>
                        </div>
                        <span className="shrink-0 text-[10px] text-slate-400">
                          {formatMessageDate(msg.createdAt)}
                        </span>
                      </div>

                      <div
                        className={`mt-0.5 truncate text-xs ${
                          unread
                            ? 'font-semibold text-slate-900 dark:text-slate-100'
                            : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {msg.subject}
                      </div>

                      <p className="mt-0.5 line-clamp-1 text-[11px] text-slate-500 dark:text-slate-400">
                        {msg.body}
                      </p>

                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            msg.channel === 'whatsapp'
                              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : msg.channel === 'email'
                                ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                                : 'bg-violet-100 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300'
                          }`}
                        >
                          {msg.channel === 'whatsapp'
                            ? 'WhatsApp'
                            : msg.channel === 'email'
                              ? 'E-mail'
                              : 'Portal'}
                        </span>
                        {msg.orderNumber && (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-mono font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            #{msg.orderNumber}
                          </span>
                        )}
                        {atts.length > 0 && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-slate-500 dark:text-slate-400">
                            <Paperclip className="h-3 w-3" /> {atts.length}
                          </span>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        patchMessage(msg.id, { isStarred: !msg.isStarred });
                      }}
                      className="mt-0.5 text-slate-300 hover:text-amber-500 transition"
                      aria-label="Favoritar mensagem"
                    >
                      <Star
                        className={`h-4 w-4 ${msg.isStarred ? 'fill-amber-400 text-amber-400' : ''}`}
                      />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* Pane 3: Reading Pane + Inline Reply */}
        <section className="erp-glass-card rounded-2xl lg:col-span-6 flex flex-col overflow-hidden">
          {!selectedMessage ? (
            <div className="flex flex-1 flex-col items-center justify-center p-12 text-center">
              <MailOpen className="h-12 w-12 text-slate-300 dark:text-slate-600 mb-3" />
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                Selecione uma mensagem para ler
              </p>
              <p className="mt-1 text-xs text-slate-400 max-w-xs">
                Visualize instruções de personalização, baixe arquivos enviados pelo cliente e responda diretamente pelo sistema, WhatsApp ou E-mail.
              </p>
            </div>
          ) : (
            <div className="flex flex-1 flex-col overflow-y-auto max-h-[680px]">
              {/* Reading Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/70 px-4 py-2.5 dark:border-slate-700/70">
                <div className="flex flex-wrap items-center gap-1.5">
                  {selectedMessage.folder === 'drafts' ? (
                    <button
                      type="button"
                      onClick={() => openNewCompose(selectedMessage)}
                      className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white"
                      style={{ background: 'var(--brand-gradient)' }}
                    >
                      <PenSquare className="h-3.5 w-3.5" /> Continuar Rascunho
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => openInlineReply('reply')}
                        className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white shadow-sm"
                        style={{ background: 'var(--brand-gradient)' }}
                      >
                        <Reply className="h-3.5 w-3.5" /> Responder
                      </button>
                      <button
                        type="button"
                        onClick={() => openInlineReply('forward')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200/80 bg-white/80 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        <Forward className="h-3.5 w-3.5" /> Encaminhar
                      </button>
                    </>
                  )}

                  {selectedWhatsAppHref && (
                    <a
                      href={selectedWhatsAppHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
                    </a>
                  )}
                  {selectedMailtoHref && (
                    <a
                      href={selectedMailtoHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                    >
                      <Mail className="h-3.5 w-3.5" /> E-mail
                    </a>
                  )}
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    title={selectedMessage.isStarred ? 'Remover estrela' : 'Marcar com estrela'}
                    onClick={() =>
                      patchMessage(selectedMessage.id, { isStarred: !selectedMessage.isStarred })
                    }
                    className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <Star
                      className={`h-4 w-4 ${selectedMessage.isStarred ? 'fill-amber-400 text-amber-400' : ''}`}
                    />
                  </button>
                  <button
                    type="button"
                    title={selectedMessage.isRead ? 'Marcar como não lida' : 'Marcar como lida'}
                    onClick={() =>
                      patchMessage(selectedMessage.id, { isRead: !selectedMessage.isRead })
                    }
                    className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    {selectedMessage.isRead ? (
                      <Mail className="h-4 w-4" />
                    ) : (
                      <MailOpen className="h-4 w-4" />
                    )}
                  </button>
                  {selectedMessage.folder !== 'archived' && selectedMessage.folder !== 'trash' && (
                    <button
                      type="button"
                      title="Arquivar"
                      onClick={() =>
                        patchMessage(selectedMessage.id, { folder: 'archived' }, 'Mensagem arquivada.')
                      }
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Archive className="h-4 w-4" />
                    </button>
                  )}
                  {(selectedMessage.folder === 'trash' || selectedMessage.folder === 'archived') && (
                    <button
                      type="button"
                      title="Mover para Caixa de Entrada"
                      onClick={() =>
                        patchMessage(
                          selectedMessage.id,
                          { folder: 'inbox' },
                          'Mensagem restaurada para Caixa de Entrada.',
                        )
                      }
                      className="rounded-lg p-1.5 text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                    >
                      <RotateCcw className="h-4 w-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    title={selectedMessage.folder === 'trash' ? 'Excluir permanentemente' : 'Mover para Lixeira'}
                    onClick={() => deleteMessage(selectedMessage.id, selectedMessage.folder === 'trash')}
                    className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Message Header & Body */}
              <div className="p-5 space-y-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">
                      {selectedMessage.subject}
                    </h2>
                    {selectedMessage.orderNumber && (
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-mono font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                        Pedido #{selectedMessage.orderNumber}
                      </span>
                    )}
                    {selectedLabels.map((lbl) => (
                      <span
                        key={lbl}
                        className="rounded-md bg-[var(--brand-accent)]/10 px-2 py-0.5 text-[10px] font-semibold text-[var(--brand-accent)]"
                      >
                        {lbl}
                      </span>
                    ))}
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-slate-50/80 p-3 dark:bg-slate-900/50">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                        style={{ background: 'var(--brand-gradient)' }}
                      >
                        {(selectedMessage.fromName || 'C').slice(0, 2).toUpperCase()}
                      </div>
                      <div className="min-w-0 text-xs">
                        <div className="font-semibold text-slate-900 dark:text-white truncate">
                          {selectedMessage.fromName}{' '}
                          <span className="font-normal text-slate-500 dark:text-slate-400">
                            &lt;{selectedMessage.fromContact}&gt;
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          Para: <span className="font-medium text-slate-700 dark:text-slate-300">{selectedMessage.toContact}</span>
                        </div>
                      </div>
                    </div>
                    <div className="shrink-0 text-right text-[11px] text-slate-400">
                      {formatFullDateTime(selectedMessage.createdAt)}
                    </div>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200/60 bg-white/75 p-4 text-sm leading-relaxed text-slate-800 whitespace-pre-wrap dark:border-slate-700/60 dark:bg-slate-900/40 dark:text-slate-100">
                  {selectedMessage.body}
                </div>

                {/* Attachments */}
                {selectedAttachments.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                      <Paperclip className="h-3.5 w-3.5" />
                      Arquivos Anexados ({selectedAttachments.length})
                    </div>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {selectedAttachments.map((att, idx) => {
                        const isImg = att.type.startsWith('image/') || att.dataUrl.startsWith('data:image/');
                        return (
                          <div
                            key={`${att.name}-${idx}`}
                            className="flex items-center gap-3 rounded-xl border border-slate-200/80 bg-white/80 p-2.5 dark:border-slate-700 dark:bg-slate-800/70"
                          >
                            {isImg ? (
                              <button
                                type="button"
                                onClick={() => setPreviewImg({ name: att.name, dataUrl: att.dataUrl })}
                                className="h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-slate-200 dark:border-slate-600"
                              >
                                <img
                                  src={att.dataUrl}
                                  alt={att.name}
                                  className="h-full w-full object-cover"
                                />
                              </button>
                            ) : (
                              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-300">
                                <FileText className="h-5 w-5" />
                              </div>
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
                                {att.name}
                              </div>
                              <div className="text-[10px] text-slate-400">
                                {att.size > 0 ? formatFileSize(att.size) : 'Imagem pela Web (URL)'}
                              </div>
                            </div>
                            <a
                              href={att.dataUrl}
                              download={att.dataUrl.startsWith('data:') ? att.name : undefined}
                              target={att.dataUrl.startsWith('http') ? '_blank' : undefined}
                              rel={att.dataUrl.startsWith('http') ? 'noopener noreferrer' : undefined}
                              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800 dark:bg-slate-700 dark:hover:bg-slate-600"
                            >
                              <Download className="h-3 w-3" /> {att.dataUrl.startsWith('http') ? 'Abrir' : 'Baixar'}
                            </a>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Inline Reply / Forward Box */}
                {replyMode && (
                  <div className="rounded-2xl border-2 border-[var(--brand-accent)]/40 bg-white/90 p-4 shadow-sm space-y-3 dark:bg-slate-900/80">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-800 dark:text-white">
                        {replyMode === 'reply' ? 'Responder mensagem' : 'Encaminhar mensagem'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setReplyMode(null)}
                        className="text-slate-400 hover:text-slate-700"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <input
                        type="text"
                        value={replyTo}
                        onChange={(e) => setReplyTo(e.target.value)}
                        placeholder="Para (e-mail ou WhatsApp)"
                        className="sm:col-span-2 rounded-lg border border-slate-200 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                      />
                      <select
                        value={replyChannel}
                        onChange={(e) => setReplyChannel(e.target.value as any)}
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                      >
                        <option value="email">Canal: E-mail</option>
                        <option value="whatsapp">Canal: WhatsApp</option>
                        <option value="portal">Canal: Portal</option>
                      </select>
                    </div>
                    <input
                      type="text"
                      value={replySubject}
                      onChange={(e) => setReplySubject(e.target.value)}
                      placeholder="Assunto"
                      className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                    <textarea
                      rows={4}
                      value={replyBody}
                      onChange={(e) => setReplyBody(e.target.value)}
                      placeholder="Escreva sua resposta ao cliente..."
                      className="w-full rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />

                    {replyAttachments.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {replyAttachments.map((att, idx) => (
                          <span
                            key={`${att.name}-${idx}`}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200"
                          >
                            <Paperclip className="h-3 w-3" /> {att.name}
                            <button
                              type="button"
                              onClick={() =>
                                setReplyAttachments((prev) => prev.filter((_, i) => i !== idx))
                              }
                            >
                              <X className="h-3 w-3 text-rose-500" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}

                    {replyWebUrlOpen && (
                      <div className="flex flex-col sm:flex-row gap-2 rounded-xl border border-slate-200 bg-slate-50/80 p-2 dark:border-slate-700 dark:bg-slate-800/60">
                        <input
                          type="url"
                          value={replyWebUrl}
                          onChange={(e) => setReplyWebUrl(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleAttachWebUrl('reply');
                            }
                          }}
                          placeholder="Cole a URL da imagem da web (https://...)"
                          className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                        />
                        <button
                          type="button"
                          onClick={() => handleAttachWebUrl('reply')}
                          className="inline-flex items-center justify-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
                        >
                          <Plus className="h-3.5 w-3.5" /> Anexar URL
                        </button>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <input
                          ref={replyFileRef}
                          type="file"
                          multiple
                          accept="image/*,.pdf,.zip,.txt"
                          className="hidden"
                          onChange={(e) => {
                            handleAttachFiles(e.target.files, 'reply');
                            e.target.value = '';
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => replyFileRef.current?.click()}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 cursor-pointer"
                        >
                          <Paperclip className="h-3.5 w-3.5" /> Do Computador
                        </button>
                        <button
                          type="button"
                          onClick={() => setReplyWebUrlOpen((v) => !v)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 cursor-pointer"
                        >
                          <Globe className="h-3.5 w-3.5" /> Pela Web (URL)
                        </button>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleSendInlineReply(true)}
                          className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                        >
                          Salvar Rascunho
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleSendInlineReply(false)}
                          className="inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-semibold text-white"
                          style={{ background: 'var(--brand-gradient)' }}
                        >
                          <Send className="h-3.5 w-3.5" /> Enviar Resposta
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Compose New Message Modal */}
      {composeOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-xl rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-700">
              <div className="flex items-center gap-2">
                <PenSquare className="h-4 w-4 text-[var(--brand-accent)]" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {composeDraftId ? 'Editar Rascunho' : 'Nova Mensagem'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setComposeOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <input
                type="text"
                value={composeTo}
                onChange={(e) => setComposeTo(e.target.value)}
                placeholder="Destinatário (e-mail ou WhatsApp)"
                className="sm:col-span-2 rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
              <select
                value={composeChannel}
                onChange={(e) => setComposeChannel(e.target.value as any)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                <option value="email">E-mail</option>
                <option value="whatsapp">WhatsApp</option>
                <option value="portal">Portal</option>
              </select>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <input
                type="text"
                value={composeSubject}
                onChange={(e) => setComposeSubject(e.target.value)}
                placeholder="Assunto da mensagem"
                className="sm:col-span-2 rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
              <input
                type="text"
                value={composeOrderNumber}
                onChange={(e) => setComposeOrderNumber(e.target.value)}
                placeholder="Nº Pedido (opcional)"
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <textarea
              rows={6}
              value={composeBody}
              onChange={(e) => setComposeBody(e.target.value)}
              placeholder="Escreva a mensagem..."
              className="w-full rounded-xl border border-slate-200 p-3 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />

            {composeAttachments.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {composeAttachments.map((att, idx) => (
                  <span
                    key={`${att.name}-${idx}`}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <Paperclip className="h-3 w-3" /> {att.name}
                    <button
                      type="button"
                      onClick={() =>
                        setComposeAttachments((prev) => prev.filter((_, i) => i !== idx))
                      }
                    >
                      <X className="h-3 w-3 text-rose-500" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <p className="text-[10px] text-slate-400">Anexos permitidos: {ALLOWED_EXT_HINT}</p>

            {composeWebUrlOpen && (
              <div className="flex flex-col sm:flex-row gap-2 rounded-xl border border-slate-200 bg-slate-50/80 p-2 dark:border-slate-700 dark:bg-slate-800/60">
                <input
                  type="url"
                  value={composeWebUrl}
                  onChange={(e) => setComposeWebUrl(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAttachWebUrl('compose');
                    }
                  }}
                  placeholder="Cole a URL da imagem da web (https://...)"
                  className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
                <button
                  type="button"
                  onClick={() => handleAttachWebUrl('compose')}
                  className="inline-flex items-center justify-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" /> Anexar URL
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3 dark:border-slate-700">
              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  ref={composeFileRef}
                  type="file"
                  multiple
                  accept="image/*,.pdf,.zip,.txt"
                  className="hidden"
                  onChange={(e) => {
                    handleAttachFiles(e.target.files, 'compose');
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => composeFileRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  <Paperclip className="h-3.5 w-3.5" /> Do Computador
                </button>
                <button
                  type="button"
                  onClick={() => setComposeWebUrlOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  <Globe className="h-3.5 w-3.5" /> Pela Web (URL)
                </button>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleSendCompose(true)}
                  className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                >
                  Salvar Rascunho
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleSendCompose(false)}
                  className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white"
                  style={{ background: 'var(--brand-gradient)' }}
                >
                  <Send className="h-3.5 w-3.5" /> Enviar Mensagem
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Image Preview Lightbox */}
      {previewImg && (
        <div
          onClick={() => setPreviewImg(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-6 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-3xl rounded-2xl bg-white p-4 shadow-2xl dark:bg-slate-900"
          >
            <div className="mb-3 flex items-center justify-between gap-4">
              <span className="truncate text-xs font-semibold text-slate-800 dark:text-white">
                {previewImg.name}
              </span>
              <div className="flex items-center gap-2">
                <a
                  href={previewImg.dataUrl}
                  download={previewImg.name}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  <Download className="h-3.5 w-3.5" /> Baixar
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewImg(null)}
                  className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <img
              src={previewImg.dataUrl}
              alt={previewImg.name}
              className="max-h-[75vh] w-auto rounded-xl object-contain mx-auto"
            />
          </div>
        </div>
      )}
    </div>
  );
};
