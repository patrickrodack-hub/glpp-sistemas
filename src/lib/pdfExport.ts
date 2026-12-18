import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { Company, Order, ProductionOrder, PurchaseOrder, Quote } from '../types.ts';
import { formatCurrency, formatDate, parseJsonSafe, PRODUCT_TYPE_LABELS } from './format.ts';
import { generatePixCharge, generatePixQrDataUrl, PIX_KEY_TYPE_LABELS } from './pix.ts';
import { buildTenantUrl } from './api.ts';

async function loadImageAsPngDataUrl(url?: string | null, maxDim = 420): Promise<string | null> {
  const raw = String(url ?? '').trim();
  if (!raw) return null;
  if (/^data:image\/(png|jpeg|jpg);base64,/i.test(raw)) {
    return raw;
  }
  if (!/^data:image\//i.test(raw) && !/^https?:\/\//i.test(raw) && !raw.startsWith('/')) {
    return null;
  }

  return new Promise((resolve) => {
    const img = new Image();
    let settled = false;
    const finish = (val: string | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(val);
    };

    const timer = window.setTimeout(() => finish(null), 4000);
    if (/^https?:\/\//i.test(raw)) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width || 128;
        const h = img.naturalHeight || img.height || 128;
        const scale = Math.min(1, maxDim / Math.max(w, h));
        const cw = Math.max(1, Math.round(w * scale));
        const ch = Math.max(1, Math.round(h * scale));
        const canvas = document.createElement('canvas');
        canvas.width = cw;
        canvas.height = ch;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finish(null);
          return;
        }
        ctx.drawImage(img, 0, 0, cw, ch);
        finish(canvas.toDataURL('image/png'));
      } catch {
        finish(null);
      }
    };
    img.onerror = () => finish(null);
    img.src = raw;
  });
}

async function resolveCompanyLogoPng(company: Company | null): Promise<string | null> {
  if (!company) return null;
  const candidates = [
    company.logoUrl,
    company.appIconUrl,
    company.id ? `/api/company/icon?tenant=${company.id}` : '',
  ].filter(Boolean);

  for (const src of candidates) {
    const png = await loadImageAsPngDataUrl(src, 320);
    if (png) return png;
  }
  return null;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = (hex || '#111317').replace('#', '');
  if (clean.length !== 6) return [17, 19, 23];
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return [Number.isNaN(r) ? 17 : r, Number.isNaN(g) ? 19 : g, Number.isNaN(b) ? 23 : b];
}

function buildInternalControlCode(company: Company | null, order: Order): string {
  const cnpjDigits = String(company?.cnpj || '00000000000100').replace(/\D/g, '').padEnd(14, '0').slice(0, 14);
  const dateObj = order.createdAt ? new Date(order.createdAt) : new Date();
  const yymm = `${String(dateObj.getFullYear()).slice(-2)}${String(dateObj.getMonth() + 1).padStart(2, '0')}`;
  const orderDigits = String(order.id).padStart(9, '0').slice(-9);
  const totalDigits = String(Math.round(Number(order.total || 0) * 100)).padStart(8, '0').slice(-8);
  const raw = `00${yymm}${cnpjDigits}001${orderDigits}${totalDigits}99`.slice(0, 44).padEnd(44, '0');
  return raw.replace(/(.{4})/g, '$1 ').trim();
}

function drawVectorBarcode(doc: jsPDF, seedText: string, x: number, y: number, width: number, height: number) {
  let hash = 2166136261;
  for (let i = 0; i < seedText.length; i++) {
    hash ^= seedText.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const bars = 54;
  const unitW = width / (bars * 1.45);
  let curX = x;
  doc.setFillColor(17, 19, 23);
  for (let i = 0; i < bars && curX < x + width - 1; i++) {
    hash = (Math.imul(hash, 1664525) + 1013904223) >>> 0;
    const isDark = i === 0 || i === 1 || i === bars - 1 || (hash & 1) === 1;
    const barW = ((hash >> 2) % 3 === 0 ? 1.8 : 0.95) * unitW;
    const gapW = ((hash >> 4) % 2 === 0 ? 0.75 : 1.15) * unitW;
    if (isDark && curX + barW <= x + width) {
      doc.rect(curX, y, barW, height, 'F');
    }
    curX += barW + gapW;
  }
}

function drawCompanyHeader(
  doc: jsPDF,
  company: Company | null,
  docTitle: string,
  subtitle: string,
  resolvedLogoPng?: string | null,
) {
  const brandRgb = hexToRgb(company?.primaryColor || '#1D4ED8');
  const pageWidth = doc.internal.pageSize.getWidth();
  doc.setFillColor(15, 20, 30);
  doc.rect(0, 0, pageWidth, 33, 'F');

  // Brand accent stripe
  doc.setFillColor(brandRgb[0], brandRgb[1], brandRgb[2]);
  doc.rect(0, 33, pageWidth, 1.8, 'F');

  let textStartX = 14;
  const logoSrc = resolvedLogoPng || company?.logoUrl || '';
  if (logoSrc && /^data:image\/(png|jpeg|jpg);base64,/i.test(logoSrc)) {
    try {
      const fmt = logoSrc.includes('image/png') ? 'PNG' : 'JPEG';
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(14, 6, 18, 18, 2, 2, 'F');
      doc.addImage(logoSrc, fmt, 15.2, 7.2, 15.6, 15.6);
      textStartX = 36;
    } catch {
      textStartX = 14;
    }
  }

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text(company?.tradeName || company?.legalName || '', textStartX, 13);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(215, 220, 230);
  const line1 = `${company?.legalName || ''} ${company?.cnpj ? `· CNPJ: ${company.cnpj}` : ''}`.trim();
  const line2 = `${company?.address || ''} ${company?.city ? `— ${company.city}/${company.state}` : ''}`.trim();
  const line3 = [company?.phone || company?.whatsapp, company?.email, company?.website].filter(Boolean).join(' · ');
  if (line1) doc.text(line1, textStartX, 19);
  if (line2) doc.text(line2, textStartX, 23.5);
  if (line3) doc.text(line3, textStartX, 28);

  const rightX = pageWidth - 14;
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.text(docTitle, rightX, 13.5, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(200, 208, 220);
  doc.text(subtitle, rightX, 19.5, { align: 'right' });
  doc.text(`Emitido em ${new Date().toLocaleString('pt-BR')}`, rightX, 25, { align: 'right' });

  doc.setTextColor(17, 19, 23);
}

async function drawPixBox(
  doc: jsPDF,
  company: Company | null,
  amount: number,
  referenceCode: string,
  description: string,
  startY: number,
): Promise<number> {
  const charge = generatePixCharge(company, { amount, referenceCode, description });
  if (!charge.valid || !charge.payload) return startY;

  let boxY = startY;
  if (boxY > 228) {
    doc.addPage();
    boxY = 20;
  }

  const boxHeight = 46;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(14, boxY, 182, boxHeight, 2, 2, 'FD');

  try {
    const qrDataUrl = await generatePixQrDataUrl(charge.payload, 180);
    if (qrDataUrl) {
      doc.addImage(qrDataUrl, 'PNG', 17.5, boxY + 3.5, 39, 39);
    }
  } catch {
    // Continue with text BR Code if QR canvas fails
  }

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.2);
  doc.text(
    `PAGAMENTO VIA PIX — ${formatCurrency(charge.amount, company?.currency || 'BRL')}`,
    61,
    boxY + 8.5,
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Recebedor: ${charge.merchantName} (${charge.merchantCity})${charge.bankName ? ` · ${charge.bankName}` : ''}`,
    61,
    boxY + 14,
  );
  doc.text(
    `Chave (${PIX_KEY_TYPE_LABELS[charge.keyType]}): ${charge.normalizedKey} · TXID: ${charge.txid}`,
    61,
    boxY + 19,
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.4);
  doc.text('PIX Copia e Cola (código oficial completo com valor):', 61, boxY + 24.5);

  doc.setFont('courier', 'normal');
  doc.setFontSize(6.6);
  doc.setTextColor(15, 23, 42);
  doc.text(charge.payload, 61, boxY + 29, { maxWidth: 130 });
  doc.setFont('helvetica', 'normal');
  return boxY + boxHeight;
}

export async function generateQuotePdf(company: Company | null, quote: Quote) {
  const doc = new jsPDF();
  const logoPng = await resolveCompanyLogoPng(company);
  drawCompanyHeader(doc, company, `ORÇAMENTO ${quote.quoteNumber}`, `Validade: ${formatDate(quote.validUntil)}`, logoPng);

  doc.setFontSize(10);
  doc.setFont('helvetica', 'bold');
  doc.text('Dados do Cliente & Condições Comerciais', 14, 44);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.2);
  doc.text(`Cliente: ${quote.customerName || 'Não informado'}`, 14, 50);
  doc.text(`Condições de Pagamento: ${quote.paymentTerms}`, 14, 55.5);
  doc.text(`Prazo Estimado de Entrega: ${quote.deliveryDays} dias úteis`, 14, 61);

  const items = parseJsonSafe<any[]>(quote.itemsJson, []);
  autoTable(doc, {
    startY: 68,
    head: [['Item / Descrição', 'Qtd', 'Valor Unit.', 'Total']],
    body: items.map((i) => [
      String(i.productName || i.description || 'Item'),
      String(i.quantity || 1),
      formatCurrency(Number(i.unitPrice || 0), company?.currency),
      formatCurrency(Number(i.totalPrice || Number(i.quantity || 1) * Number(i.unitPrice || 0)), company?.currency),
    ]),
    headStyles: { fillColor: [15, 20, 30], textColor: 255 },
    styles: { fontSize: 9 },
  });

  const finalY = (doc as any).lastAutoTable?.finalY ?? 120;
  doc.setFontSize(9.5);
  doc.text(`Subtotal: ${formatCurrency(quote.subtotal, company?.currency)}`, 196, finalY + 10, { align: 'right' });
  doc.text(`Desconto: - ${formatCurrency(quote.discount, company?.currency)}`, 196, finalY + 15.5, { align: 'right' });
  doc.text(`Frete: ${formatCurrency(quote.freight, company?.currency)}`, 196, finalY + 21, { align: 'right' });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text(`TOTAL: ${formatCurrency(quote.total, company?.currency)}`, 196, finalY + 28, { align: 'right' });

  let nextY = finalY + 38;
  if (quote.notes) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text(`Observações: ${quote.notes}`, 14, nextY, { maxWidth: 182 });
    nextY += 14;
  }

  await drawPixBox(
    doc,
    company,
    quote.total,
    quote.quoteNumber,
    `Orcamento ${quote.quoteNumber}`,
    nextY,
  );

  doc.save(`${quote.quoteNumber}.pdf`);
}

/**
 * PEDIDO DE VENDA OFICIAL — Layout corporativo padronizado
 */
export async function generateOrderPdf(company: Company | null, order: Order) {
  const doc = new jsPDF();
  const brandRgb = hexToRgb(company?.primaryColor || '#1D4ED8');
  const currency = company?.currency || 'BRL';
  const logoPng = await resolveCompanyLogoPng(company);

  drawCompanyHeader(
    doc,
    company,
    `PEDIDO OFICIAL Nº ${order.orderNumber}`,
    `Situação: ${order.status}`,
    logoPng,
  );

  // Structured 2-column official info boxes
  const shipping = parseJsonSafe<{ cep?: string; address?: string }>(order.shippingAddressJson, {});
  const sourceLabel =
    order.source === 'store' ? 'Loja Virtual' : order.source === 'quote' ? 'Orçamento Convertido' : 'Painel ERP';

  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(14, 40, 92, 34, 1.5, 1.5, 'FD');
  doc.roundedRect(110, 40, 86, 34, 1.5, 1.5, 'FD');

  // Left box: Destinatário / Cliente
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(brandRgb[0], brandRgb[1], brandRgb[2]);
  doc.text('DADOS DO CLIENTE / DESTINATÁRIO', 17, 45.5);

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text(order.customerName || 'Cliente não informado', 17, 51, { maxWidth: 86 });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  if (order.customerEmail) {
    doc.text(`Contato: ${order.customerEmail}`, 17, 56, { maxWidth: 86 });
  }
  const addrText = shipping.address
    ? `Entrega: ${shipping.address}${shipping.cep ? ` · CEP ${shipping.cep}` : ''}`
    : 'Entrega: Retirada / Digital conforme itens';
  doc.text(addrText, 17, 61.5, { maxWidth: 86 });

  // Right box: Condições do Pedido
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(brandRgb[0], brandRgb[1], brandRgb[2]);
  doc.text('DADOS COMERCIAIS & LOGÍSTICA', 113, 45.5);

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(`Data do Pedido: ${formatDate(order.createdAt)} · Canal: ${sourceLabel}`, 113, 51);
  doc.text(
    `Pagamento: ${order.paymentMethod}${order.installments > 1 ? ` (${order.installments}x)` : ''}`,
    113,
    56,
  );
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(order.paymentStatus === 'confirmed' ? 21 : 180, order.paymentStatus === 'confirmed' ? 128 : 83, order.paymentStatus === 'confirmed' ? 61 : 9);
  doc.text(
    `Status Financeiro: ${order.paymentStatus === 'confirmed' ? 'PAGAMENTO CONFIRMADO' : 'AGUARDANDO PAGAMENTO'}`,
    113,
    61,
  );
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(71, 85, 105);
  doc.text(
    order.trackingCode
      ? `Logística: ${order.carrier || 'Transportadora'} · Rastreio ${order.trackingCode}`
      : `Previsão de Entrega: ${order.estimatedDelivery ? formatDate(order.estimatedDelivery) : 'A confirmar após produção'}`,
    113,
    66.5,
    { maxWidth: 80 },
  );

  // Items table
  const items = order.items ?? [];
  autoTable(doc, {
    startY: 80,
    head: [['#', 'SKU', 'Descrição do Produto / Serviço', 'Tipo', 'Qtd', 'Unitário', 'Subtotal']],
    body: items.map((i, idx) => [
      String(idx + 1).padStart(2, '0'),
      i.sku || '—',
      i.productName,
      PRODUCT_TYPE_LABELS[i.productType] || i.productType || 'Produto',
      String(i.quantity),
      formatCurrency(i.unitPrice, currency),
      formatCurrency(i.totalPrice, currency),
    ]),
    headStyles: { fillColor: [15, 20, 30], textColor: 255, fontSize: 8 },
    bodyStyles: { fontSize: 8.2, textColor: [30, 41, 59] },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { halign: 'center', cellWidth: 10 },
      1: { cellWidth: 24 },
      4: { halign: 'center', cellWidth: 13 },
      5: { halign: 'right', cellWidth: 25 },
      6: { halign: 'right', cellWidth: 27, fontStyle: 'bold' },
    },
    styles: { lineColor: [226, 232, 240], lineWidth: 0.2 },
  });

  const finalY = (doc as any).lastAutoTable?.finalY ?? 135;

  // Financial Summary Box (Right) + Notes (Left)
  const summaryY = finalY + 6;
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(14, summaryY, 108, 30, 1.5, 1.5, 'FD');
  doc.roundedRect(126, summaryY, 70, 30, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text('OBSERVAÇÕES & PERSONALIZAÇÃO', 17, summaryY + 5.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(30, 41, 59);
  const obsLines = [
    order.artInstructions ? `Arte: ${order.artInstructions}` : null,
    order.artApproved ? `Prova de arte aprovada em ${formatDate(order.artApprovedAt)}.` : null,
    order.notes || 'Pedido sujeito às especificações técnicas e prazos de produção contratados.',
  ]
    .filter(Boolean)
    .join(' ');
  doc.text(obsLines, 17, summaryY + 11, { maxWidth: 102 });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text('Subtotal:', 130, summaryY + 7);
  doc.text(formatCurrency(order.subtotal, currency), 192, summaryY + 7, { align: 'right' });
  doc.text('Desconto:', 130, summaryY + 12.5);
  doc.text(`- ${formatCurrency(order.discount, currency)}`, 192, summaryY + 12.5, { align: 'right' });
  doc.text('Frete:', 130, summaryY + 18);
  doc.text(order.freight > 0 ? formatCurrency(order.freight, currency) : 'Grátis', 192, summaryY + 18, { align: 'right' });

  doc.setDrawColor(203, 213, 225);
  doc.line(130, summaryY + 21, 192, summaryY + 21);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text('TOTAL:', 130, summaryY + 27);
  doc.text(formatCurrency(order.total, currency), 192, summaryY + 27, { align: 'right' });

  let cursorY = summaryY + 36;

  if (order.paymentStatus !== 'confirmed') {
    cursorY = await drawPixBox(
      doc,
      company,
      order.total,
      order.orderNumber,
      `Pedido ${order.orderNumber}`,
      cursorY,
    );
    cursorY += 8;
  } else {
    doc.setFillColor(236, 253, 245);
    doc.setDrawColor(167, 243, 208);
    doc.roundedRect(14, cursorY, 182, 14, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(6, 95, 70);
    doc.text(
      `PAGAMENTO CONFIRMADO · ${order.paymentMethod}${order.paymentReference ? ` · Ref: ${order.paymentReference}` : ''}`,
      18,
      cursorY + 6,
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text(
      'Este pedido encontra-se quitado. A Nota de Venda (Sem Valor Fiscal) está disponível para emissão no sistema.',
      18,
      cursorY + 11,
    );
    cursorY += 20;
  }

  // Formal Signature Lines
  const sigY = Math.min(272, Math.max(cursorY + 10, 252));
  if (cursorY > 258) {
    doc.addPage();
  }
  const actualSigY = cursorY > 258 ? 40 : sigY;
  doc.setDrawColor(148, 163, 184);
  doc.line(18, actualSigY, 94, actualSigY);
  doc.line(116, actualSigY, 192, actualSigY);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(company?.tradeName || 'Responsável Comercial', 56, actualSigY + 4.5, { align: 'center' });
  doc.text(`De acordo — ${order.customerName || 'Cliente'}`, 154, actualSigY + 4.5, { align: 'center' });

  doc.setFontSize(7);
  doc.setTextColor(148, 163, 184);
  doc.text(
    `Documento comercial oficial emitido por ${company?.tradeName || 'ERP'} · Pedido ${order.orderNumber} · Sem valor fiscal`,
    105,
    288,
    { align: 'center' },
  );

  doc.save(`Pedido-Oficial-${order.orderNumber}.pdf`);
}

/**
 * NOTA DE VENDA NO PADRÃO DANFE / NOTA FISCAL — EXPLICITAMENTE SEM VALOR FISCAL
 * Gerada após confirmação de pagamento para máxima profissionalização e controle.
 */
export async function generateSalesReceiptPdf(company: Company | null, order: Order) {
  const doc = new jsPDF();
  const currency = company?.currency || 'BRL';
  const noteNumber = String(order.id).padStart(6, '0');
  const controlCode = buildInternalControlCode(company, order);
  const shipping = parseJsonSafe<{ cep?: string; address?: string }>(order.shippingAddressJson, {});
  const items = order.items ?? [];
  const logoPng = await resolveCompanyLogoPng(company);

  // Subtle diagonal watermark ("SEM VALOR FISCAL") behind content
  doc.setTextColor(235, 237, 240);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(40);
  doc.text('SEM VALOR FISCAL', 105, 175, { align: 'center', angle: 36 });

  doc.setTextColor(15, 23, 42);
  doc.setDrawColor(51, 65, 85);
  doc.setLineWidth(0.28);

  // ==============================================================
  // 1. CANHOTO DESTACÁVEL (RECEBIMENTO) — PADRÃO DANFE
  // ==============================================================
  doc.rect(10, 8, 152, 16);
  doc.rect(162, 8, 38, 16);
  doc.line(10, 15, 162, 15);
  doc.line(54, 15, 54, 24);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.2);
  doc.text(
    `RECEBEMOS DE ${(company?.legalName || company?.tradeName || 'EMPRESA EMITENTE').toUpperCase()} OS PRODUTOS E/OU SERVIÇOS CONSTANTES DA NOTA DE VENDA (SEM VALOR FISCAL) INDICADA AO LADO`,
    12,
    11.5,
    { maxWidth: 148 },
  );
  doc.setFontSize(5.8);
  doc.text('DATA DE RECEBIMENTO', 12, 17.5);
  doc.text('IDENTIFICAÇÃO E ASSINATURA DO RECEBEDOR', 56, 17.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text('NOTA DE VENDA', 181, 12, { align: 'center' });
  doc.setFontSize(6.5);
  doc.text(`Nº ${noteNumber}`, 181, 16.5, { align: 'center' });
  doc.text('SÉRIE 001 · NÃO FISCAL', 181, 21, { align: 'center' });

  // Dashed tear line
  doc.setLineDashPattern([1.5, 1.5], 0);
  doc.line(10, 26.5, 200, 26.5);
  doc.setLineDashPattern([], 0);

  // ==============================================================
  // 2. FAIXA DE SINALIZAÇÃO OBRIGATÓRIA — SEM VALOR FISCAL
  // ==============================================================
  doc.setFillColor(254, 243, 199);
  doc.setDrawColor(217, 119, 6);
  doc.rect(10, 29, 190, 9, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(146, 64, 14);
  doc.text(
    'DOCUMENTO AUXILIAR DE VENDA — SEM VALOR FISCAL  ·  NÃO SUBSTITUI NF-e / NFS-e',
    105,
    34.8,
    { align: 'center' },
  );

  doc.setTextColor(15, 23, 42);
  doc.setDrawColor(51, 65, 85);

  // ==============================================================
  // 3. CABEÇALHO PRINCIPAL 3 COLUNAS (EMITENTE | NOTA | BARCODE)
  // ==============================================================
  const hdrY = 40;
  const hdrH = 31;
  doc.rect(10, hdrY, 78, hdrH); // Emitente
  doc.rect(88, hdrY, 36, hdrH); // Identificação da Nota
  doc.rect(124, hdrY, 76, hdrH); // Controle & Código de Barras

  // Coluna 1: Emitente
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6);
  doc.setTextColor(100, 116, 139);
  doc.text('IDENTIFICAÇÃO DO EMITENTE', 12, hdrY + 3.5);

  let emitterX = 12;
  let emitterMaxW = 74;
  if (logoPng && /^data:image\/(png|jpeg|jpg);base64,/i.test(logoPng)) {
    try {
      const fmt = logoPng.includes('image/png') ? 'PNG' : 'JPEG';
      doc.addImage(logoPng, fmt, 12, hdrY + 6.5, 16, 16);
      emitterX = 30;
      emitterMaxW = 56;
    } catch {
      emitterX = 12;
      emitterMaxW = 74;
    }
  }

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(9.5);
  doc.text((company?.tradeName || 'Estúdio Gráfico').toUpperCase(), emitterX, hdrY + 9.5, { maxWidth: emitterMaxW });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.6);
  doc.text(company?.legalName || '', emitterX, hdrY + 13.8, { maxWidth: emitterMaxW });
  doc.text(
    `${company?.address || 'Endereço comercial'}${company?.cep ? ` · CEP ${company.cep}` : ''}`,
    emitterX,
    hdrY + 18,
    { maxWidth: emitterMaxW },
  );
  doc.text(
    `${company?.city || ''}${company?.state ? `/${company.state}` : ''} · Tel: ${company?.whatsapp || company?.phone || '—'}`,
    emitterX,
    hdrY + 22.5,
    { maxWidth: emitterMaxW },
  );
  doc.text(company?.email || '', emitterX, hdrY + 26.8, { maxWidth: emitterMaxW });

  // Coluna 2: DANFE-style Center Box
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('NOTA DE VENDA', 106, hdrY + 6.5, { align: 'center' });
  doc.setFontSize(6.3);
  doc.setTextColor(180, 83, 9);
  doc.text('DOCUMENTO SEM VALOR FISCAL', 106, hdrY + 10.5, { align: 'center' });

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  doc.text('0 - ENTRADA', 91, hdrY + 15.5);
  doc.text('1 - SAÍDA', 91, hdrY + 19);
  doc.rect(114, hdrY + 13.5, 7, 6);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('1', 117.5, hdrY + 18, { align: 'center' });

  doc.setFontSize(8);
  doc.text(`Nº ${noteNumber}`, 106, hdrY + 24.5, { align: 'center' });
  doc.setFontSize(6.8);
  doc.text('SÉRIE 001 · FOLHA 1/1', 106, hdrY + 28.5, { align: 'center' });

  // Coluna 3: Código de Barras & Chave de Controle Interno
  drawVectorBarcode(doc, `${order.orderNumber}-${noteNumber}-${order.total}`, 128, hdrY + 3, 68, 12.5);
  doc.line(124, hdrY + 18, 200, hdrY + 18);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(5.8);
  doc.setTextColor(100, 116, 139);
  doc.text('CHAVE DE CONTROLE INTERNO (NÃO TRANSMITIDA À SEFAZ)', 126, hdrY + 21);
  doc.setFont('courier', 'bold');
  doc.setFontSize(6.3);
  doc.setTextColor(15, 23, 42);
  doc.text(controlCode, 126, hdrY + 25.5, { maxWidth: 72 });

  // ==============================================================
  // 4. NATUREZA DA OPERAÇÃO & DADOS DO EMITENTE
  // ==============================================================
  const row2Y = hdrY + hdrH;
  doc.rect(10, row2Y, 114, 9);
  doc.rect(124, row2Y, 76, 9);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(5.6);
  doc.setTextColor(100, 116, 139);
  doc.text('NATUREZA DA OPERAÇÃO', 12, row2Y + 3);
  doc.text('PROTOCOLO DE QUITAÇÃO / PAGAMENTO', 126, row2Y + 3);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(15, 23, 42);
  doc.text('VENDA DE MATERIAIS GRÁFICOS / FOTOGRÁFICOS (SEM VALOR FISCAL)', 12, row2Y + 7.2);
  doc.setFont('courier', 'bold');
  doc.setFontSize(7.2);
  doc.text(
    `${order.paymentReference || order.orderNumber} · ${order.paymentStatus === 'confirmed' ? 'QUITADO' : 'PENDENTE'}`,
    126,
    row2Y + 7.2,
  );

  const row3Y = row2Y + 9;
  doc.rect(10, row3Y, 63, 9);
  doc.rect(73, row3Y, 63, 9);
  doc.rect(136, row3Y, 64, 9);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(5.6);
  doc.setTextColor(100, 116, 139);
  doc.text('INSCRIÇÃO ESTADUAL', 12, row3Y + 3);
  doc.text('INSCRIÇÃO MUNICIPAL', 75, row3Y + 3);
  doc.text('CNPJ DO EMITENTE', 138, row3Y + 3);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  doc.text(company?.stateRegistration || 'ISENTO', 12, row3Y + 7.2);
  doc.text(company?.municipalRegistration || '—', 75, row3Y + 7.2);
  doc.text(company?.cnpj || '—', 138, row3Y + 7.2);

  // ==============================================================
  // 5. DESTINATÁRIO / REMETENTE
  // ==============================================================
  const destTitleY = row3Y + 13;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.8);
  doc.text('DESTINATÁRIO / CLIENTE', 10, destTitleY);

  const destY = destTitleY + 1.5;
  doc.rect(10, destY, 118, 9);
  doc.rect(128, destY, 40, 9);
  doc.rect(168, destY, 32, 9);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(5.6);
  doc.setTextColor(100, 116, 139);
  doc.text('NOME / RAZÃO SOCIAL', 12, destY + 3);
  doc.text('PEDIDO DE ORIGEM', 130, destY + 3);
  doc.text('DATA DA EMISSÃO', 170, destY + 3);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  doc.text(order.customerName || 'Consumidor Final', 12, destY + 7.2, { maxWidth: 114 });
  doc.setFont('courier', 'bold');
  doc.text(order.orderNumber, 130, destY + 7.2);
  doc.setFont('helvetica', 'normal');
  doc.text(new Date().toLocaleDateString('pt-BR'), 170, destY + 7.2);

  const destY2 = destY + 9;
  doc.rect(10, destY2, 118, 9);
  doc.rect(128, destY2, 40, 9);
  doc.rect(168, destY2, 32, 9);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(5.6);
  doc.setTextColor(100, 116, 139);
  doc.text('ENDEREÇO DE ENTREGA', 12, destY2 + 3);
  doc.text('CEP', 130, destY2 + 3);
  doc.text('DATA DO PEDIDO', 170, destY2 + 3);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(15, 23, 42);
  doc.text(shipping.address || 'Retirada no balcão / Entrega digital', 12, destY2 + 7.2, { maxWidth: 114 });
  doc.text(shipping.cep || '—', 130, destY2 + 7.2);
  doc.text(formatDate(order.createdAt), 170, destY2 + 7.2);

  // ==============================================================
  // 6. FATURA / PAGAMENTO & CÁLCULO DE TOTAIS
  // ==============================================================
  const fatTitleY = destY2 + 13;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.8);
  doc.text('PAGAMENTO & RESUMO FINANCEIRO (CONFERÊNCIA COMERCIAL — SEM VALOR FISCAL)', 10, fatTitleY);

  const fatY = fatTitleY + 1.5;
  doc.rect(10, fatY, 38, 10);
  doc.rect(48, fatY, 38, 10);
  doc.rect(86, fatY, 38, 10);
  doc.rect(124, fatY, 38, 10);
  doc.setFillColor(241, 245, 249);
  doc.rect(162, fatY, 38, 10, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(5.5);
  doc.setTextColor(100, 116, 139);
  doc.text('FORMA DE PAGAMENTO', 12, fatY + 3);
  doc.text('VALOR DOS PRODUTOS', 50, fatY + 3);
  doc.text('VALOR DO FRETE', 88, fatY + 3);
  doc.text('DESCONTO', 126, fatY + 3);
  doc.text('VALOR TOTAL DA NOTA', 164, fatY + 3);

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.text(
    `${order.paymentMethod}${order.installments > 1 ? ` ${order.installments}x` : ''}`,
    12,
    fatY + 8,
  );
  doc.setFont('courier', 'normal');
  doc.setFontSize(8.2);
  doc.text(formatCurrency(order.subtotal, currency), 84, fatY + 8, { align: 'right' });
  doc.text(formatCurrency(order.freight, currency), 122, fatY + 8, { align: 'right' });
  doc.text(formatCurrency(order.discount, currency), 160, fatY + 8, { align: 'right' });
  doc.setFont('courier', 'bold');
  doc.setFontSize(9);
  doc.text(formatCurrency(order.total, currency), 198, fatY + 8, { align: 'right' });

  // ==============================================================
  // 7. DADOS DOS PRODUTOS / SERVIÇOS (TABELA PADRÃO DANFE)
  // ==============================================================
  const prodTitleY = fatY + 14.5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.8);
  doc.text('DADOS DOS PRODUTOS / SERVIÇOS', 10, prodTitleY);

  autoTable(doc, {
    startY: prodTitleY + 2,
    margin: { left: 10, right: 10 },
    head: [['CÓD. SKU', 'DESCRIÇÃO DO PRODUTO / SERVIÇO', 'TIPO', 'UN', 'QTD', 'V. UNIT.', 'V. TOTAL']],
    body: items.map((i) => [
      i.sku || '—',
      i.productName,
      PRODUCT_TYPE_LABELS[i.productType] || 'Produto',
      'UN',
      String(i.quantity),
      formatCurrency(i.unitPrice, currency),
      formatCurrency(i.totalPrice, currency),
    ]),
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [15, 23, 42],
      fontSize: 6.6,
      fontStyle: 'bold',
      lineColor: [51, 65, 85],
      lineWidth: 0.25,
    },
    bodyStyles: {
      fontSize: 7.5,
      textColor: [15, 23, 42],
      lineColor: [148, 163, 184],
      lineWidth: 0.2,
    },
    columnStyles: {
      0: { cellWidth: 25, font: 'courier' },
      2: { cellWidth: 26 },
      3: { cellWidth: 10, halign: 'center' },
      4: { cellWidth: 12, halign: 'right', font: 'courier' },
      5: { cellWidth: 24, halign: 'right', font: 'courier' },
      6: { cellWidth: 26, halign: 'right', font: 'courier', fontStyle: 'bold' },
    },
  });

  // ==============================================================
  // 8. DADOS ADICIONAIS & AVISO LEGAL DE DOCUMENTO NÃO FISCAL
  // ==============================================================
  const afterTableY = Math.max(((doc as any).lastAutoTable?.finalY ?? 190) + 8, 224);
  const addY = afterTableY > 250 ? 250 : afterTableY;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.8);
  doc.setTextColor(15, 23, 42);
  doc.text('DADOS ADICIONAIS', 10, addY - 1.5);

  doc.setDrawColor(51, 65, 85);
  doc.rect(10, addY, 128, 30);
  doc.rect(138, addY, 62, 30);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(5.6);
  doc.setTextColor(100, 116, 139);
  doc.text('INFORMAÇÕES COMPLEMENTARES', 12, addY + 3.2);
  doc.text('RESERVADO AO CONTROLE INTERNO', 140, addY + 3.2);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(180, 83, 9);
  doc.text('ATENÇÃO: ESTE DOCUMENTO NÃO POSSUI VALOR FISCAL.', 12, addY + 8);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.6);
  doc.setTextColor(51, 65, 85);
  doc.text(
    'Comprovante comercial de venda emitido para conferência do cliente, garantia de produção e quitação financeira. Não substitui Nota Fiscal Eletrônica (NF-e / NFS-e) junto à Fazenda Estadual ou Municipal.',
    12,
    addY + 12.2,
    { maxWidth: 124 },
  );
  if (order.trackingCode || order.artInstructions) {
    doc.text(
      `${order.trackingCode ? `Rastreio: ${order.carrier || 'Transp.'} ${order.trackingCode}. ` : ''}${order.artInstructions ? `Obs. Arte: ${order.artInstructions}` : ''}`,
      12,
      addY + 23.5,
      { maxWidth: 124 },
    );
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  doc.setTextColor(15, 23, 42);
  doc.text(`Pedido: ${order.orderNumber}`, 140, addY + 9);
  doc.text(`Status: ${order.status}`, 140, addY + 13.5);
  doc.text(`Quitação: ${order.paymentStatus === 'confirmed' ? 'Confirmada' : 'Pendente'}`, 140, addY + 18);
  doc.text(`Emitido: ${new Date().toLocaleString('pt-BR')}`, 140, addY + 22.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(180, 83, 9);
  doc.text('USO COMERCIAL — SEM VALOR FISCAL', 140, addY + 27.5);

  doc.save(`Nota-Venda-NaoFiscal-${order.orderNumber}.pdf`);
}

export async function generatePurchaseOrderPdf(company: Company | null, po: PurchaseOrder) {
  const doc = new jsPDF();
  const logoPng = await resolveCompanyLogoPng(company);
  drawCompanyHeader(
    doc,
    company,
    `PEDIDO DE COMPRA ${po.poNumber}`,
    `Previsão: ${formatDate(po.expectedDate)}`,
    logoPng,
  );

  doc.setFontSize(9.5);
  doc.text(`Fornecedor: ${po.supplierName}`, 14, 43);
  doc.text(`Condições de Pagamento: ${po.paymentTerms}`, 14, 48.5);

  const items = parseJsonSafe<any[]>(po.itemsJson, []);
  autoTable(doc, {
    startY: 56,
    head: [['Insumo / Descrição', 'Qtd', 'Custo Unitário', 'Total']],
    body: items.map((i) => [
      String(i.description || 'Insumo'),
      String(i.quantity || 1),
      formatCurrency(Number(i.unitCost || 0), company?.currency),
      formatCurrency(Number(i.total || Number(i.quantity || 1) * Number(i.unitCost || 0)), company?.currency),
    ]),
    headStyles: { fillColor: [15, 20, 30], textColor: 255 },
    styles: { fontSize: 9 },
  });

  const finalY = (doc as any).lastAutoTable?.finalY ?? 120;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(`Total da Compra: ${formatCurrency(po.total, company?.currency)}`, 196, finalY + 12, { align: 'right' });

  doc.save(`${po.poNumber}.pdf`);
}

export async function generateProductionOrderPdf(
  company: Company | null,
  op: ProductionOrder,
  linkedOrder?: Order | null,
) {
  const doc = new jsPDF();
  const brandRgb = hexToRgb(company?.primaryColor || '#1D4ED8');
  const logoPng = await resolveCompanyLogoPng(company);
  const artCandidate = linkedOrder?.artPreviewUrl || linkedOrder?.artFileUrl || '';
  const artPng = artCandidate ? await loadImageAsPngDataUrl(artCandidate, 520) : null;

  drawCompanyHeader(
    doc,
    company,
    `FICHA DE PRODUÇÃO — ${op.opNumber}`,
    `Etapa Atual: ${op.stage}`,
    logoPng,
  );

  // Top metadata grid
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(14, 40, 120, 34, 1.5, 1.5, 'FD');
  doc.roundedRect(138, 40, 58, 34, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(brandRgb[0], brandRgb[1], brandRgb[2]);
  doc.text('ORDEM DE SERVIÇO / DADOS DA PRODUÇÃO', 17, 45.5);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(10.5);
  doc.text(op.productName || 'Produção Personalizada', 17, 51.5, { maxWidth: 114 });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(51, 65, 85);
  doc.text(`Cliente: ${linkedOrder?.customerName || 'Cliente / Pedido Interno'}`, 17, 57.5, {
    maxWidth: 114,
  });
  doc.text(
    `Pedido Origem: ${op.orderNumber || linkedOrder?.orderNumber || 'Avulso'} · Quantidade: ${op.quantity} un`,
    17,
    63,
  );
  doc.text(
    `Responsável: ${op.assignedTo || 'Equipe Produção'} · Prazo: ${op.deadline ? formatDate(op.deadline) : 'A combinar'}`,
    17,
    68.5,
  );

  // Right status card
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(brandRgb[0], brandRgb[1], brandRgb[2]);
  doc.text('CONTROLE & CUSTO', 141, 45.5);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(9.5);
  doc.text(`Nº OP: ${op.opNumber}`, 141, 52.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(`Etapa: ${op.stage}`, 141, 58.5, { maxWidth: 52 });
  doc.text(
    `Custo Real: ${formatCurrency(op.realCost || 0, company?.currency || 'BRL')}`,
    141,
    64,
  );
  doc.text(
    `Arte: ${linkedOrder?.artApproved ? 'APROVADA' : artCandidate ? 'ENVIADA / CONFERIR' : 'PADRÃO'}`,
    141,
    69.5,
  );

  // Items table if linked order has items
  let cursorY = 80;
  const orderItemsList = linkedOrder?.items ?? [];
  if (orderItemsList.length > 0) {
    autoTable(doc, {
      startY: cursorY,
      head: [['SKU', 'Produto / Serviço', 'Personalização / Variação', 'Qtd']],
      body: orderItemsList.map((i) => {
        const cust = parseJsonSafe<{ variation?: string; text?: string }>(i.customizationJson, {});
        const customText = [cust.variation, cust.text].filter(Boolean).join(' · ') || 'Padrão';
        return [i.sku || '—', i.productName, customText, String(i.quantity)];
      }),
      headStyles: { fillColor: [15, 20, 30], textColor: 255, fontSize: 8 },
      bodyStyles: { fontSize: 8.2 },
      columnStyles: { 3: { halign: 'center', cellWidth: 16, fontStyle: 'bold' } },
    });
    cursorY = ((doc as any).lastAutoTable?.finalY ?? cursorY + 26) + 8;
  }

  // Instructions + Art Preview side by side
  const blockH = artPng ? 62 : 34;
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(14, cursorY, artPng ? 114 : 182, blockH, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(brandRgb[0], brandRgb[1], brandRgb[2]);
  doc.text('INSTRUÇÕES TÉCNICAS & PERSONALIZAÇÃO', 17, cursorY + 6);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.4);
  doc.setTextColor(30, 41, 59);
  const consumed = parseJsonSafe<Array<{ material?: string; qty?: number; unit?: string }>>(
    op.materialsConsumedJson,
    [],
  );
  const specText = [
    linkedOrder?.artInstructions ? `Instruções do Cliente: ${linkedOrder.artInstructions}` : '',
    op.notes ? `Observações da Produção: ${op.notes}` : '',
    consumed.length > 0
      ? `Insumos previstos/baixados: ${consumed.map((c) => `${c.material} (${c.qty} ${c.unit})`).join(', ')}`
      : '',
    !linkedOrder?.artInstructions && !op.notes && consumed.length === 0
      ? 'Seguir especificação padrão de corte, sangria (3mm), perfil de cor CMYK e controle de qualidade.'
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');
  doc.text(specText, 17, cursorY + 12, { maxWidth: artPng ? 108 : 176 });

  if (artPng) {
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(132, cursorY, 64, blockH, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(100, 116, 139);
    doc.text('PRÉVIA DA ARTE ANEXADA', 164, cursorY + 5.5, { align: 'center' });
    try {
      const fmt = artPng.includes('image/png') ? 'PNG' : 'JPEG';
      doc.addImage(artPng, fmt, 137, cursorY + 8, 54, 50);
    } catch {
      // Skip if image fails
    }
  }

  cursorY += blockH + 8;

  // Shop-floor checklist + QR code
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(14, cursorY, 134, 48, 1.5, 1.5, 'FD');
  doc.roundedRect(152, cursorY, 44, 48, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  doc.text('CHECKLIST DE CHÃO DE FÁBRICA', 18, cursorY + 6.5);

  const checks = [
    'Conferência de medidas, sangria e resolução (300 DPI)',
    'Aprovação da prova digital / calibração de cores',
    'Impressão / gravação executada sem falhas',
    'Corte, dobra, laminação e acabamento final',
    'Controle de qualidade e conferência de quantidade',
    'Embalagem protegida e liberação para expedição',
  ];
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(51, 65, 85);
  checks.forEach((label, idx) => {
    const y = cursorY + 13 + idx * 5.8;
    doc.rect(18, y - 2.8, 3, 3);
    doc.text(label, 23.5, y);
  });

  // QR Code for fast mobile lookup
  try {
    const qrPayload = buildTenantUrl(company?.id ?? 1);
    const qrUrl = await generatePixQrDataUrl(qrPayload, 140);
    if (qrUrl) {
      doc.addImage(qrUrl, 'PNG', 158, cursorY + 5, 32, 32);
    }
  } catch {
    // Optional QR
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  doc.setTextColor(71, 85, 105);
  doc.text('ACESSO RÁPIDO', 174, cursorY + 41.5, { align: 'center' });
  doc.setFont('courier', 'normal');
  doc.text(op.opNumber, 174, cursorY + 45.5, { align: 'center' });

  // Operator signatures
  const sigY = Math.min(274, cursorY + 64);
  doc.setDrawColor(148, 163, 184);
  doc.line(18, sigY, 92, sigY);
  doc.line(118, sigY, 192, sigY);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('Operador / Produção', 55, sigY + 4.5, { align: 'center' });
  doc.text('Conferência / Controle de Qualidade', 155, sigY + 4.5, { align: 'center' });

  doc.save(`Ficha-Producao-${op.opNumber}.pdf`);
}

export async function generateReportPdf(
  company: Company | null,
  title: string,
  periodLabel: string,
  columns: string[],
  rows: Record<string, any>[],
) {
  const doc = new jsPDF({ orientation: columns.length > 6 ? 'landscape' : 'portrait' });
  const logoPng = await resolveCompanyLogoPng(company);
  drawCompanyHeader(doc, company, title.slice(0, 42), `Período: ${periodLabel}`, logoPng);

  autoTable(doc, {
    startY: 42,
    head: [columns],
    body: rows.map((r) =>
      columns.map((col) => {
        const val = r[col];
        if (typeof val === 'number' && ['Total', 'Valor', 'CustoUnit', 'ValorEstoque', 'CustoReal'].includes(col)) {
          return formatCurrency(val, company?.currency);
        }
        return val === null || val === undefined ? '—' : String(val);
      }),
    ),
    headStyles: { fillColor: [15, 20, 30], textColor: 255 },
    styles: { fontSize: 8.5 },
  });

  doc.save(`relatorio-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pdf`);
}

function escapeXmlCell(value: unknown): string {
  let str = value === null || value === undefined ? '' : String(value);
  // Neutralize spreadsheet formula injection when exporting user-authored text
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function exportToExcel(filename: string, rows: Record<string, any>[]) {
  if (!rows || rows.length === 0) return;
  const headers = Object.keys(rows[0]);
  const headerXml = headers
    .map((h) => `<Cell><Data ss:Type="String">${escapeXmlCell(h)}</Data></Cell>`)
    .join('');

  const bodyXml = rows
    .map((row) => {
      const cells = headers
        .map((h) => {
          const val = row[h];
          if (typeof val === 'number' && Number.isFinite(val)) {
            return `<Cell><Data ss:Type="Number">${val}</Data></Cell>`;
          }
          return `<Cell><Data ss:Type="String">${escapeXmlCell(val)}</Data></Cell>`;
        })
        .join('');
      return `<Row>${cells}</Row>`;
    })
    .join('');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Worksheet ss:Name="Relatorio">
  <Table>
   <Row>${headerXml}</Row>
   ${bodyXml}
  </Table>
 </Worksheet>
</Workbook>`;

  const blob = new Blob([xml], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${filename}.xls`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
