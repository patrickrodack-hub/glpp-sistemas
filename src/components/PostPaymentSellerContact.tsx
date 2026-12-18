import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  Globe,
  Mail,
  MessageCircle,
  Paperclip,
  Plus,
  Send,
  Upload,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { Company, Customer, DbUser, InboxAttachment, Order } from '../types.ts';

interface PostPaymentSellerContactProps {
  company: Company | null;
  order: Order;
  customer?: Customer | null;
  user?: DbUser | null;
  onSent?: () => void;
}

const MAX_FILE_BYTES = 2.5 * 1024 * 1024;

function digitsOnlyBR(val?: string | null): string {
  const digits = String(val || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits;
}

function readFiles(files: FileList): Promise<InboxAttachment[]> {
  return Promise.all(
    Array.from(files)
      .slice(0, 5)
      .map(
        (file) =>
          new Promise<InboxAttachment>((resolve, reject) => {
            if (file.size > MAX_FILE_BYTES) {
              reject(new Error(`O arquivo "${file.name}" ultrapassa o limite de 2,5 MB.`));
              return;
            }
            const reader = new FileReader();
            reader.onload = () =>
              resolve({
                name: file.name,
                type: file.type || 'application/octet-stream',
                size: file.size,
                dataUrl: String(reader.result || ''),
              });
            reader.onerror = () => reject(new Error(`Não foi possível ler "${file.name}".`));
            reader.readAsDataURL(file);
          }),
      ),
  );
}

export const PostPaymentSellerContact: React.FC<PostPaymentSellerContactProps> = ({
  company,
  order,
  customer,
  user,
  onSent,
}) => {
  const [message, setMessage] = useState('');
  const [attachments, setAttachments] = useState<InboxAttachment[]>([]);
  const [sending, setSending] = useState(false);
  const [sentChannel, setSentChannel] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [showWebUrlInput, setShowWebUrlInput] = useState(false);
  const [webUrlDraft, setWebUrlDraft] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const sellerWhatsAppRaw = (company?.whatsapp || company?.phone || '').trim();
  const sellerWhatsAppDigits = digitsOnlyBR(sellerWhatsAppRaw);
  const sellerEmail = (company?.email || '').trim();
  const brandName = company?.tradeName || company?.legalName || 'Vendedor';

  const fileListSummary =
    attachments.length > 0
      ? `\nArquivos anexados no portal: ${attachments.map((a) => a.name).join(', ')}`
      : '';

  const customerDisplay = order.customerName || customer?.name || user?.name || 'Cliente';

  const composedContactText =
    `Olá, ${brandName}! Acabei de confirmar o pagamento do Pedido #${order.orderNumber} (${customerDisplay}).\n\n` +
    `Detalhes da personalização:\n${message.trim() || '(Vou informar os detalhes e enviar os arquivos agora)'}` +
    fileListSummary;

  const whatsappHref = sellerWhatsAppDigits
    ? `https://wa.me/${sellerWhatsAppDigits}?text=${encodeURIComponent(composedContactText)}`
    : null;

  const mailtoHref = sellerEmail
    ? `mailto:${sellerEmail}?subject=${encodeURIComponent(
        `Personalização e Arquivos — Pedido #${order.orderNumber} (${customerDisplay})`,
      )}&body=${encodeURIComponent(composedContactText)}`
    : null;

  const handlePickFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError('');
    try {
      const encoded = await readFiles(files);
      setAttachments((prev) => [...prev, ...encoded].slice(0, 5));
    } catch (err: any) {
      setError(err.message || 'Erro ao ler arquivos selecionados.');
    }
  };

  const handleAddWebUrl = () => {
    setError('');
    const trimmed = webUrlDraft.trim();
    if (!trimmed) return;
    if (!/^https?:\/\//i.test(trimmed)) {
      setError('A URL da imagem da web deve começar com https:// ou http://');
      return;
    }
    if (attachments.length >= 5) {
      setError('Máximo de 5 anexos por envio.');
      return;
    }
    let displayName = 'imagem-web.jpg';
    try {
      const parsed = new URL(trimmed);
      const lastSegment = parsed.pathname.split('/').filter(Boolean).pop();
      if (lastSegment) {
        displayName = decodeURIComponent(lastSegment).slice(0, 80);
      } else {
        displayName = parsed.hostname;
      }
    } catch {
      setError('Informe uma URL válida (ex.: https://site.com/imagem.png).');
      return;
    }
    setAttachments((prev) => [
      ...prev,
      {
        name: displayName,
        type: 'image/url',
        size: 0,
        dataUrl: trimmed,
      },
    ]);
    setWebUrlDraft('');
    setShowWebUrlInput(false);
  };

  const handleSendToSellerInbox = async (channel: 'portal' | 'whatsapp' | 'email' = 'portal') => {
    setError('');
    if (!message.trim() && attachments.length === 0) {
      setError('Escreva os detalhes da personalização ou anexe ao menos um arquivo antes de enviar.');
      return;
    }
    setSending(true);
    try {
      await apiFetch(`/portal/orders/${order.id}/contact-seller`, {
        method: 'POST',
        body: JSON.stringify({
          message: message.trim(),
          channel,
          contactPhone: customer?.whatsapp || customer?.phone || user?.phone || '',
          contactEmail: customer?.email || user?.email || '',
          attachments,
        }),
      });
      setSentChannel(channel);
      setMessage('');
      setAttachments([]);
      onSent?.();
    } catch (err: any) {
      setError(err.message || 'Não foi possível enviar para o vendedor.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="rounded-xl border border-indigo-200/80 bg-gradient-to-br from-white via-indigo-50/40 to-emerald-50/30 p-4 sm:p-5 space-y-3.5 shadow-xs">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <MessageCircle className="w-4 h-4 text-emerald-600" />
            Falar com o Vendedor & Enviar Arquivos de Personalização
          </h3>
          <p className="text-xs text-slate-600 mt-0.5">
            Combine textos, cores, fotos ou envie seus arquivos (PNG, JPG, PDF, ZIP) para o pedido{' '}
            <strong className="font-mono-num text-slate-900">#{order.orderNumber}</strong>. Tudo vai direto para a Caixa de Mensagens do vendedor e você também pode acionar pelo WhatsApp ou E-mail.
          </p>
        </div>
      </div>

      {/* Registered seller channels */}
      <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 bg-white/80 rounded-lg border border-slate-200/80 px-3 py-2">
        <span>
          <strong className="text-slate-800">WhatsApp:</strong>{' '}
          {sellerWhatsAppRaw || 'Não cadastrado na empresa'}
        </span>
        <span className="text-slate-300">|</span>
        <span>
          <strong className="text-slate-800">E-mail:</strong>{' '}
          {sellerEmail || 'Não cadastrado na empresa'}
        </span>
      </div>

      {/* Personalization text + computer file upload */}
      <div className="space-y-2.5">
        <textarea
          rows={3}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Descreva os dados da personalização (nome, data, frase, cores, acabamento ou observações para o vendedor)..."
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
        />

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*,.pdf,.zip,.txt"
            className="hidden"
            onChange={(e) => {
              handlePickFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-slate-400 bg-white hover:bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Do Computador / Celular (até 5)
          </button>
          <button
            type="button"
            onClick={() => {
              setShowWebUrlInput((v) => !v);
              setError('');
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
          >
            <Globe className="w-3.5 h-3.5 text-indigo-600" />
            Pela Web (URL)
          </button>
          <span className="text-[11px] text-slate-500">
            PNG, JPG, WEBP, PDF, ZIP ou link direto (https://...)
          </span>
        </div>

        {showWebUrlInput && (
          <div className="flex flex-col sm:flex-row gap-2 rounded-lg border border-slate-200 bg-white p-2.5">
            <input
              type="url"
              value={webUrlDraft}
              onChange={(e) => setWebUrlDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddWebUrl();
                }
              }}
              placeholder="Cole a URL da imagem ou arte da web (https://...)"
              className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={handleAddWebUrl}
              className="inline-flex items-center justify-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Anexar URL
            </button>
          </div>
        )}

        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {attachments.map((att, idx) => {
              const isImg =
                att.type.startsWith('image/') ||
                att.dataUrl.startsWith('data:image/') ||
                /^https?:\/\//i.test(att.dataUrl);
              return (
                <span
                  key={`${att.name}-${idx}`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 shadow-2xs"
                >
                  {isImg ? (
                    <img
                      src={att.dataUrl}
                      alt={att.name}
                      className="w-5 h-5 rounded object-cover border border-slate-200 shrink-0"
                    />
                  ) : (
                    <Paperclip className="w-3 h-3 text-indigo-600" />
                  )}
                  <span className="max-w-[180px] truncate">{att.name}</span>
                  <button
                    type="button"
                    onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                    className="text-rose-500 hover:text-rose-700 cursor-pointer"
                    aria-label="Remover arquivo"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              );
            })}
          </div>
        )}
      </div>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
          {error}
        </div>
      )}

      {sentChannel && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
          <span>
            Mensagem e arquivos enviados diretamente para a Caixa de Mensagens do vendedor e vinculados ao Pedido #{order.orderNumber}!
          </span>
        </div>
      )}

      {/* Action Buttons: Direct ERP Inbox + WhatsApp + Email */}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button
          type="button"
          disabled={sending}
          onClick={() => handleSendToSellerInbox('portal')}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#2B323C] hover:bg-[#1a1f26] px-4 py-2 text-xs font-bold text-white shadow-xs transition cursor-pointer disabled:opacity-50"
        >
          <Send className="w-3.5 h-3.5" />
          {sending ? 'Enviando arquivos...' : 'Enviar Arquivos para o Vendedor'}
        </button>

        {whatsappHref ? (
          <a
            href={whatsappHref}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => {
              if (message.trim() || attachments.length > 0) {
                void handleSendToSellerInbox('whatsapp');
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-4 py-2 text-xs font-bold text-white shadow-xs transition"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            Falar pelo WhatsApp
          </a>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 text-[11px] font-medium text-slate-400">
            <MessageCircle className="w-3.5 h-3.5" /> WhatsApp não cadastrado
          </span>
        )}

        {mailtoHref ? (
          <a
            href={mailtoHref}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => {
              if (message.trim() || attachments.length > 0) {
                void handleSendToSellerInbox('email');
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-bold text-white shadow-xs transition"
          >
            <Mail className="w-3.5 h-3.5" />
            Enviar por E-mail
          </a>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 text-[11px] font-medium text-slate-400">
            <Mail className="w-3.5 h-3.5" /> E-mail não cadastrado
          </span>
        )}
      </div>
    </div>
  );
};
