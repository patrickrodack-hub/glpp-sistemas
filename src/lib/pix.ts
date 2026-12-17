import QRCode from 'qrcode';
import type { Company, PixConfig, PixKeyType } from '../types.ts';
import { parseJsonSafe } from './format.ts';

export const PIX_KEY_TYPE_LABELS: Record<PixKeyType, string> = {
  cnpj: 'CNPJ',
  cpf: 'CPF',
  email: 'E-mail',
  phone: 'Telefone Celular (+55)',
  evp: 'Chave Aleatória (EVP)',
};

function stripAccentsAndControl(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizePixKey(rawKey: string, keyType: PixKeyType): string {
  const trimmed = (rawKey || '').trim();
  if (!trimmed) return '';

  if (keyType === 'cpf' || keyType === 'cnpj') {
    return trimmed.replace(/\D/g, '');
  }
  if (keyType === 'phone') {
    const digits = trimmed.replace(/\D/g, '');
    if (!digits) return '';
    if (digits.startsWith('55') && digits.length >= 12) {
      return `+${digits}`;
    }
    return `+55${digits}`;
  }
  if (keyType === 'email') {
    return trimmed.toLowerCase();
  }
  return trimmed;
}

export function inferPixKeyType(rawKey: string): PixKeyType {
  const k = (rawKey || '').trim();
  if (!k) return 'email';
  if (k.includes('@')) return 'email';
  if (/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(k)) {
    return 'evp';
  }
  const digits = k.replace(/\D/g, '');
  if (k.startsWith('+')) return 'phone';
  if (digits.length === 14) return 'cnpj';
  if (digits.length === 11 && (k.includes('.') || k.includes('-'))) return 'cpf';
  if (digits.length === 10 || digits.length === 11) return 'phone';
  return 'evp';
}

export function getCompanyPixConfig(company: Company | null | undefined): PixConfig {
  const saved = parseJsonSafe<Partial<PixConfig>>(company?.pixConfigJson, {});
  const rawKey = (saved.pixKey ?? company?.pixKey ?? '').trim();
  const keyType: PixKeyType = saved.pixKeyType || inferPixKeyType(rawKey);
  const bankInfo = parseJsonSafe<{ banco?: string }>(company?.bankInfoJson, {});

  return {
    enabled: saved.enabled !== false,
    pixKey: rawKey,
    pixKeyType: keyType,
    merchantName: (saved.merchantName || company?.tradeName || company?.legalName || 'EMPRESA').trim(),
    merchantCity: (saved.merchantCity || company?.city || 'SAO PAULO').trim(),
    txidPrefix: (saved.txidPrefix || 'PIX').trim(),
    defaultDescription: (saved.defaultDescription || `Pagamento ${company?.tradeName || 'Pedido'}`).trim(),
    bankName: (saved.bankName || bankInfo.banco || '').trim(),
  };
}

function emvField(id: string, value: string): string {
  const len = String(value.length).padStart(2, '0');
  return `${id}${len}${value}`;
}

/**
 * CRC16-CCITT (polynomial 0x1021, initial value 0xFFFF) per Banco Central BR Code specification
 */
export function computeCrc16Ccitt(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export interface PixChargeInput {
  amount?: number | null;
  referenceCode?: string;
  description?: string;
  overrideConfig?: Partial<PixConfig>;
}

export interface PixGeneratedCharge {
  valid: boolean;
  error?: string;
  payload: string;
  normalizedKey: string;
  keyType: PixKeyType;
  merchantName: string;
  merchantCity: string;
  bankName: string;
  txid: string;
  description: string;
  amount: number;
}

/**
 * Builds a complete, Banco Central EMVCo QRCPS-MPM compliant PIX BR Code string
 * carrying the company's configured PIX key, receiver name, city, exact value,
 * description, and transaction identifier (TXID).
 */
export function generatePixCharge(
  company: Company | null | undefined,
  input: PixChargeInput = {},
): PixGeneratedCharge {
  const baseCfg = getCompanyPixConfig(company);
  const cfg: PixConfig = { ...baseCfg, ...(input.overrideConfig || {}) };

  const normalizedKey = normalizePixKey(cfg.pixKey, cfg.pixKeyType);
  const merchantName = stripAccentsAndControl(cfg.merchantName || company?.tradeName || 'EMPRESA')
    .toUpperCase()
    .slice(0, 25) || 'EMPRESA';
  const merchantCity = stripAccentsAndControl(cfg.merchantCity || company?.city || 'SAO PAULO')
    .toUpperCase()
    .slice(0, 15) || 'SAO PAULO';

  const prefixClean = stripAccentsAndControl(cfg.txidPrefix || '').replace(/[^a-zA-Z0-9]/g, '');
  const refClean = stripAccentsAndControl(input.referenceCode || '').replace(/[^a-zA-Z0-9]/g, '');
  const rawTxid = `${prefixClean}${refClean}`.toUpperCase().slice(0, 25);
  const txid = rawTxid || '***';

  const rawDesc = stripAccentsAndControl(input.description || cfg.defaultDescription || '');
  const amountNum =
    typeof input.amount === 'number' && Number.isFinite(input.amount) && input.amount > 0
      ? Number(input.amount.toFixed(2))
      : 0;

  if (!cfg.enabled || !normalizedKey) {
    return {
      valid: false,
      error: 'Chave PIX da empresa contratante não configurada. Acesse Empresa & Marca para cadastrar.',
      payload: '',
      normalizedKey: '',
      keyType: cfg.pixKeyType,
      merchantName,
      merchantCity,
      bankName: cfg.bankName || '',
      txid,
      description: rawDesc,
      amount: amountNum,
    };
  }

  // Build Tag 26 (Merchant Account Information) ensuring total <= 99 bytes
  const guiField = emvField('00', 'br.gov.bcb.pix');
  const keyField = emvField('01', normalizedKey);
  const maxDescLen = Math.max(0, 99 - guiField.length - keyField.length - 4);
  const safeDesc = rawDesc.slice(0, maxDescLen);
  const descField = safeDesc ? emvField('02', safeDesc) : '';
  const merchantAccountInfo = emvField('26', `${guiField}${keyField}${descField}`);

  const additionalData = emvField('62', emvField('05', txid));

  let payloadWithoutCrc =
    emvField('00', '01') + // Payload Format Indicator
    merchantAccountInfo + // Merchant Account Information (PIX)
    emvField('52', '0000') + // Merchant Category Code
    emvField('53', '986'); // Currency (BRL)

  if (amountNum > 0) {
    payloadWithoutCrc += emvField('54', amountNum.toFixed(2));
  }

  payloadWithoutCrc +=
    emvField('58', 'BR') + // Country Code
    emvField('59', merchantName) + // Merchant Name
    emvField('60', merchantCity) + // Merchant City
    additionalData + // Additional Data Field Template (TXID)
    '6304'; // CRC16 header

  const crc = computeCrc16Ccitt(payloadWithoutCrc);
  const payload = `${payloadWithoutCrc}${crc}`;

  return {
    valid: true,
    payload,
    normalizedKey,
    keyType: cfg.pixKeyType,
    merchantName,
    merchantCity,
    bankName: cfg.bankName || '',
    txid,
    description: safeDesc,
    amount: amountNum,
  };
}

export async function generatePixQrDataUrl(payload: string, width = 220): Promise<string> {
  if (!payload) return '';
  return QRCode.toDataURL(payload, {
    width,
    margin: 1,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#111317',
      light: '#FFFFFF',
    },
  });
}
