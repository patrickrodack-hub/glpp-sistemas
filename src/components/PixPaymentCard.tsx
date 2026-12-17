import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy, QrCode, X } from 'lucide-react';
import type { Company, PixConfig } from '../types.ts';
import { formatCurrency } from '../lib/format.ts';
import {
  generatePixCharge,
  generatePixQrDataUrl,
  PIX_KEY_TYPE_LABELS,
} from '../lib/pix.ts';

interface PixPaymentCardProps {
  company: Company | null | undefined;
  amount: number;
  referenceCode?: string;
  description?: string;
  title?: string;
  overrideConfig?: Partial<PixConfig>;
  compact?: boolean;
}

export const PixPaymentCard: React.FC<PixPaymentCardProps> = ({
  company,
  amount,
  referenceCode,
  description,
  title = 'Pagamento via PIX (Código Completo)',
  overrideConfig,
  compact = false,
}) => {
  const [qrUrl, setQrUrl] = useState('');
  const [copied, setCopied] = useState(false);

  const charge = useMemo(
    () =>
      generatePixCharge(company, {
        amount,
        referenceCode,
        description,
        overrideConfig,
      }),
    [company, amount, referenceCode, description, overrideConfig],
  );

  useEffect(() => {
    let cancelled = false;
    if (charge.valid && charge.payload) {
      generatePixQrDataUrl(charge.payload, compact ? 168 : 208)
        .then((url) => {
          if (!cancelled) setQrUrl(url);
        })
        .catch(() => {
          if (!cancelled) setQrUrl('');
        });
    } else {
      setQrUrl('');
    }
    return () => {
      cancelled = true;
    };
  }, [charge.valid, charge.payload, compact]);

  const handleCopy = async () => {
    if (!charge.payload) return;
    try {
      await navigator.clipboard.writeText(charge.payload);
      setCopied(true);
      setTimeout(() => setCopied(false), 2400);
    } catch {
      // Fallback copy for restricted iframe clipboard contexts
      const textarea = document.createElement('textarea');
      textarea.value = charge.payload;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      textarea.remove();
      setCopied(true);
      setTimeout(() => setCopied(false), 2400);
    }
  };

  if (!charge.valid) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
        {charge.error}
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 pb-3">
        <div className="flex items-center gap-2">
          <QrCode className="w-4 h-4 text-emerald-700 shrink-0" />
          <p className="text-xs font-semibold text-zinc-900">{title}</p>
        </div>
        {charge.amount > 0 && (
          <span className="text-sm font-bold font-mono-num text-emerald-700">
            {formatCurrency(charge.amount, company?.currency || 'BRL')}
          </span>
        )}
      </div>

      <div className={`grid grid-cols-1 ${compact ? 'sm:grid-cols-12' : 'md:grid-cols-12'} gap-4 items-center`}>
        <div className={`${compact ? 'sm:col-span-4' : 'md:col-span-4'} flex justify-center`}>
          {qrUrl ? (
            <div className="p-2 rounded-xl border border-zinc-200 bg-white">
              <img
                src={qrUrl}
                alt={`QR Code PIX ${charge.txid}`}
                className={compact ? 'w-32 h-32' : 'w-40 h-40'}
              />
            </div>
          ) : (
            <div className="w-36 h-36 rounded-xl border border-zinc-200 bg-zinc-50 flex items-center justify-center text-xs text-zinc-400">
              Gerando QR...
            </div>
          )}
        </div>

        <div className={`${compact ? 'sm:col-span-8' : 'md:col-span-8'} space-y-2.5 text-xs`}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-zinc-600">
            <p className="truncate">
              <span className="text-zinc-400">Recebedor:</span>{' '}
              <strong className="text-zinc-900">{charge.merchantName}</strong>
            </p>
            <p className="truncate">
              <span className="text-zinc-400">Cidade:</span>{' '}
              <strong className="text-zinc-900">{charge.merchantCity}</strong>
            </p>
            <p className="truncate sm:col-span-2">
              <span className="text-zinc-400">Chave ({PIX_KEY_TYPE_LABELS[charge.keyType]}):</span>{' '}
              <strong className="font-mono-num text-zinc-900">{charge.normalizedKey}</strong>
            </p>
            {charge.bankName && (
              <p className="truncate">
                <span className="text-zinc-400">Instituição:</span>{' '}
                <strong className="text-zinc-900">{charge.bankName}</strong>
              </p>
            )}
            <p className="truncate">
              <span className="text-zinc-400">Identificador (TXID):</span>{' '}
              <strong className="font-mono-num text-zinc-900">{charge.txid}</strong>
            </p>
            {charge.description && (
              <p className="truncate sm:col-span-2">
                <span className="text-zinc-400">Descrição:</span>{' '}
                <span className="text-zinc-800">{charge.description}</span>
              </p>
            )}
          </div>

          <div className="space-y-1.5 pt-1">
            <p className="text-[11px] font-medium text-zinc-500">PIX Copia e Cola (Padrão BR Code / Banco Central)</p>
            <code className="block text-[11px] bg-[#FAF9F7] border border-zinc-200 rounded-lg p-2.5 break-all font-mono-num text-zinc-800 select-all">
              {charge.payload}
            </code>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-zinc-800 transition-colors cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Código PIX Copiado!' : 'Copiar Código PIX Completo'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

interface PixPaymentModalProps {
  company: Company | null | undefined;
  amount: number;
  referenceCode?: string;
  description?: string;
  title?: string;
  subtitle?: string;
  onClose: () => void;
}

export const PixPaymentModal: React.FC<PixPaymentModalProps> = ({
  company,
  amount,
  referenceCode,
  description,
  title = 'Cobrança PIX Gerada',
  subtitle,
  onClose,
}) => {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black/50 backdrop-blur-[1px]" onClick={onClose} />
      <div className="relative z-10 w-full max-w-2xl rounded-2xl bg-[#FAF9F7] border border-zinc-200 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 bg-white border-b border-zinc-200 flex items-center justify-between gap-4">
          <div>
            <h3 className="font-display text-base font-bold text-zinc-900">{title}</h3>
            {subtitle && <p className="text-xs text-zinc-500 mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100 cursor-pointer"
            aria-label="Fechar cobrança PIX"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5">
          <PixPaymentCard
            company={company}
            amount={amount}
            referenceCode={referenceCode}
            description={description}
            title="QR Code & Copia e Cola com Valor e Dados Integrados"
          />
        </div>
      </div>
    </div>
  );
};
