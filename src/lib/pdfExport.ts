import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type {
  CommissionStatementRow,
  CommissionStatementSummary,
  Company,
  DreReport,
  FinancialPerson,
  Order,
  ProductionOrder,
  PurchaseOrder,
  PurchaseOrderItem,
  Quote,
  Seller,
  Supplier,
} from '../types.ts';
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
  const shipping = parseJsonSafe<{
    cep?: string;
    address?: string;
    number?: string;
    complement?: string;
    neighborhood?: string;
    city?: string;
    state?: string;
  }>(order.shippingAddressJson, {});
  const channelLabel =
    order.salesChannel ||
    (order.source === 'store' ? 'Loja Virtual' : order.source === 'quote' ? 'Orçamento Convertido' : 'ERP / Direto');
  const priorityTag =
    order.priority === 'vip' ? ' · PRIORIDADE VIP' : order.priority === 'urgent' ? ' · URGENTE' : '';

  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(14, 40, 92, 40, 1.5, 1.5, 'FD');
  doc.roundedRect(110, 40, 86, 40, 1.5, 1.5, 'FD');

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
  doc.setFontSize(7.8);
  doc.setTextColor(71, 85, 105);
  const custMeta = [
    order.customerDocument ? `CPF/CNPJ: ${order.customerDocument}` : null,
    order.customerWhatsapp || order.customerPhone ? `Tel: ${order.customerWhatsapp || order.customerPhone}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  let custY = 55.8;
  if (custMeta) {
    doc.text(custMeta, 17, custY, { maxWidth: 86 });
    custY += 4.6;
  }
  if (order.customerEmail) {
    doc.text(`E-mail: ${order.customerEmail}`, 17, custY, { maxWidth: 86 });
    custY += 4.6;
  }
  const fullAddrParts = [
    shipping.address,
    shipping.number ? `nº ${shipping.number}` : null,
    shipping.complement || null,
    shipping.neighborhood || null,
    shipping.city ? `${shipping.city}${shipping.state ? `/${shipping.state}` : ''}` : null,
    shipping.cep ? `CEP ${shipping.cep}` : null,
  ].filter(Boolean);
  const addrText =
    fullAddrParts.length > 0
      ? `Entrega: ${fullAddrParts.join(', ')}`
      : 'Entrega: Retirada / Digital conforme itens';
  doc.text(addrText, 17, custY, { maxWidth: 86 });

  // Right box: Condições do Pedido
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(brandRgb[0], brandRgb[1], brandRgb[2]);
  doc.text(`DADOS COMERCIAIS & LOGÍSTICA${priorityTag}`, 113, 45.5);

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.text(
    `Data: ${formatDate(order.createdAt)} · Canal: ${channelLabel}${order.externalOrderId ? ` (#${order.externalOrderId})` : ''}`,
    113,
    51,
    { maxWidth: 80 },
  );
  doc.text(
    `Vendedor: ${order.sellerName || 'Venda Direta'}${order.invoiceNumber ? ` · NF-e: ${order.invoiceNumber}` : ''}`,
    113,
    55.8,
    { maxWidth: 80 },
  );
  doc.text(
    `Pagamento: ${order.paymentMethod}${order.installments > 1 ? ` (${order.installments}x)` : ''}${order.paymentConditions ? ` · ${order.paymentConditions}` : ''}`,
    113,
    60.6,
    { maxWidth: 80 },
  );
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(
    order.paymentStatus === 'confirmed' ? 21 : 180,
    order.paymentStatus === 'confirmed' ? 128 : 83,
    order.paymentStatus === 'confirmed' ? 61 : 9,
  );
  doc.text(
    `Financeiro: ${order.paymentStatus === 'confirmed' ? 'PAGAMENTO CONFIRMADO' : 'AGUARDANDO PAGAMENTO'}`,
    113,
    65.4,
  );
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(71, 85, 105);
  const logLine = order.trackingCode
    ? `${order.shippingMethod || order.carrier || 'Envio'}: ${order.carrier ? `${order.carrier} · ` : ''}Rastreio ${order.trackingCode}`
    : `${order.shippingMethod || 'Envio padrão'} · ${order.shippingDeadline ? `Prazo postagem: ${formatDate(order.shippingDeadline)}` : `Previsão: ${order.estimatedDelivery ? formatDate(order.estimatedDelivery) : 'A confirmar'}`}`;
  doc.text(logLine, 113, 70.6, { maxWidth: 80 });

  // Items table
  const items = order.items ?? [];
  autoTable(doc, {
    startY: 85,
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

const PO_STATUS_PT: Record<string, string> = {
  requisition: 'Requisição Interna',
  quoting: 'Em Cotação',
  approved: 'Aprovado',
  ordered: 'Pedido Enviado',
  in_transit: 'Em Trânsito',
  received: 'Entregue / Recebido',
  cancelled: 'Cancelado',
};

export async function generatePurchaseOrderPdf(
  company: Company | null,
  po: PurchaseOrder,
  supplier?: Supplier | null,
) {
  const doc = new jsPDF();
  const brandRgb = hexToRgb(company?.primaryColor || '#1D4ED8');
  const logoPng = await resolveCompanyLogoPng(company);
  const statusLabel = PO_STATUS_PT[po.status] || po.status;
  const currency = company?.currency;

  drawCompanyHeader(
    doc,
    company,
    `PEDIDO DE COMPRA ${po.poNumber}`,
    `Emissão: ${formatDate(po.createdAt)} · Status: ${statusLabel}`,
    logoPng,
  );

  // Two side-by-side info boxes: Supplier (left) & Commercial / Logistics (right)
  const boxY = 39;
  const boxH = 38;
  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(14, boxY, 89, boxH, 2.5, 2.5, 'FD');
  doc.roundedRect(107, boxY, 89, boxH, 2.5, 2.5, 'FD');

  // Left Box: Fornecedor
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(brandRgb[0], brandRgb[1], brandRgb[2]);
  doc.text('DADOS DO FORNECEDOR', 17.5, boxY + 5.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text(String(supplier?.tradeName || po.supplierName || 'Fornecedor'), 17.5, boxY + 11, { maxWidth: 82 });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(51, 65, 85);
  const supLegal = supplier?.legalName && supplier.legalName !== supplier.tradeName ? supplier.legalName : '';
  const supCnpj = supplier?.cnpj || po.supplierCnpj || 'Não informado';
  const supContact = [supplier?.commercialContact, supplier?.whatsapp || po.supplierWhatsapp]
    .filter(Boolean)
    .join(' · ');
  const supEmail = supplier?.email || po.supplierEmail || '';
  const supPay = supplier?.pixKey ? `PIX: ${supplier.pixKey}` : supplier?.bankInfo || '';

  let ly = boxY + 15.8;
  if (supLegal) {
    doc.text(`Razão: ${supLegal}`, 17.5, ly, { maxWidth: 82 });
    ly += 4.3;
  }
  doc.text(`CNPJ: ${supCnpj}${supplier?.stateRegistration ? ` · IE: ${supplier.stateRegistration}` : ''}`, 17.5, ly, {
    maxWidth: 82,
  });
  ly += 4.3;
  if (supContact) {
    doc.text(`Contato: ${supContact}`, 17.5, ly, { maxWidth: 82 });
    ly += 4.3;
  }
  if (supEmail) {
    doc.text(`E-mail: ${supEmail}`, 17.5, ly, { maxWidth: 82 });
    ly += 4.3;
  }
  if (supPay && ly <= boxY + boxH - 2) {
    doc.text(supPay, 17.5, ly, { maxWidth: 82 });
  }

  // Right Box: Condições Comerciais & Logística
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(brandRgb[0], brandRgb[1], brandRgb[2]);
  doc.text('CONDIÇÕES COMERCIAIS & ENTREGA', 110.5, boxY + 5.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(51, 65, 85);
  const installments = Math.max(1, Number(po.installments || 1));
  const payMethod = po.paymentMethod || 'Boleto Bancário';
  const freightType = po.freightType || 'CIF';
  const rightLines: string[] = [
    `Pagamento: ${payMethod} (${installments}x) · ${po.paymentTerms || '30 dias'}`,
    po.firstDueDate ? `1º Vencimento: ${formatDate(po.firstDueDate)}` : `Previsão de Entrega: ${formatDate(po.expectedDate)}`,
    `Previsão Entrega: ${formatDate(po.expectedDate)} · Frete: ${freightType}${po.carrier ? ` (${po.carrier})` : ''}`,
    `Comprador: ${po.buyerName || 'Setor de Compras'}${po.costCenter ? ` · CC: ${po.costCenter}` : ''}`,
    po.invoiceNumber
      ? `NF-e: ${po.invoiceNumber} · ${po.deliveredConfirmed || po.status === 'received' ? `Entregue em ${formatDate(po.receivedAt)}` : 'Aguardando entrega'}`
      : `Entrega: ${po.deliveredConfirmed || po.status === 'received' ? `Confirmada em ${formatDate(po.receivedAt)}` : 'Aguardando confirmação'}`,
  ];

  let ry = boxY + 11;
  rightLines.forEach((line) => {
    doc.text(line, 110.5, ry, { maxWidth: 82 });
    ry += 5;
  });

  // Delivery address strip (if set)
  let tableStartY = boxY + boxH + 6;
  const deliveryAddr =
    po.deliveryAddress ||
    [company?.address, company?.city, company?.state, company?.cep].filter(Boolean).join(', ');
  if (deliveryAddr) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text('Local de Entrega:', 14, tableStartY);
    doc.setFont('helvetica', 'normal');
    doc.text(deliveryAddr, 40, tableStartY, { maxWidth: 156 });
    tableStartY += 6;
  }

  // Itemized table
  const items = parseJsonSafe<PurchaseOrderItem[]>(po.itemsJson, []);
  autoTable(doc, {
    startY: tableStartY,
    head: [['#', 'Item / Descrição', 'Un.', 'Qtd', 'Vlr. Unit.', 'Desc.', 'Subtotal']],
    body: items.map((item, idx) => {
      const qty = Number(item.quantity || 1);
      const unitCost = Number(item.unitCost || 0);
      const itemDiscount = Number(item.discount || 0);
      const lineTotal = Number(item.total ?? Math.max(0, qty * unitCost - itemDiscount));
      const descLabel = item.sku ? `[${item.sku}] ${item.description}` : String(item.description || 'Insumo');
      return [
        String(idx + 1),
        descLabel,
        String(item.unit || 'UN'),
        String(qty),
        formatCurrency(unitCost, currency),
        itemDiscount > 0 ? `- ${formatCurrency(itemDiscount, currency)}` : '—',
        formatCurrency(lineTotal, currency),
      ];
    }),
    headStyles: { fillColor: brandRgb, textColor: 255, fontSize: 8 },
    styles: { fontSize: 8.2, cellPadding: 2.8 },
    columnStyles: {
      0: { halign: 'center', cellWidth: 10 },
      2: { halign: 'center', cellWidth: 14 },
      3: { halign: 'right', cellWidth: 16 },
      4: { halign: 'right', cellWidth: 26 },
      5: { halign: 'right', cellWidth: 22 },
      6: { halign: 'right', cellWidth: 28, fontStyle: 'bold' },
    },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });

  let y = ((doc as any).lastAutoTable?.finalY ?? 120) + 7;
  if (y > 232) {
    doc.addPage();
    y = 22;
  }

  // Notes (left) + Financial Summary box (right)
  const summaryX = 124;
  const summaryW = 72;
  const summaryRows: Array<{ label: string; value: string; bold?: boolean }> = [
    { label: 'Subtotal dos Itens', value: formatCurrency(Number(po.subtotal || 0), currency) },
  ];
  if (Number(po.discount || 0) > 0) {
    summaryRows.push({ label: 'Desconto Comercial', value: `- ${formatCurrency(Number(po.discount), currency)}` });
  }
  summaryRows.push({
    label: `Frete (${freightType})`,
    value: formatCurrency(Number(po.freight || 0), currency),
  });
  if (Number(po.taxAmount || 0) > 0) {
    summaryRows.push({ label: 'Impostos / Outros', value: formatCurrency(Number(po.taxAmount), currency) });
  }

  const summaryBoxH = 12 + summaryRows.length * 5.2 + 8;
  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(summaryX, y, summaryW, summaryBoxH, 2.5, 2.5, 'FD');

  let sy = y + 6.5;
  doc.setFontSize(8);
  summaryRows.forEach((row) => {
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(71, 85, 105);
    doc.text(row.label, summaryX + 4, sy);
    doc.setTextColor(15, 23, 42);
    doc.text(row.value, summaryX + summaryW - 4, sy, { align: 'right' });
    sy += 5.2;
  });

  doc.setDrawColor(203, 213, 225);
  doc.line(summaryX + 4, sy - 1.2, summaryX + summaryW - 4, sy - 1.2);
  sy += 5.2;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(brandRgb[0], brandRgb[1], brandRgb[2]);
  doc.text('TOTAL DA COMPRA', summaryX + 4, sy);
  doc.text(formatCurrency(Number(po.total || 0), currency), summaryX + summaryW - 4, sy, { align: 'right' });

  // Left: Observations & Delivery confirmation info
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  doc.text('OBSERVAÇÕES & CONFERÊNCIA', 14, y + 5.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(71, 85, 105);
  const obsParts: string[] = [];
  if (po.notes) obsParts.push(po.notes);
  if (po.deliveredConfirmed || po.status === 'received') {
    obsParts.push(
      `Entrega confirmada em ${formatDate(po.receivedAt)}${po.deliveredBy ? ` por ${po.deliveredBy}` : ''}${po.invoiceNumber ? ` · NF-e ${po.invoiceNumber}` : ''}.`,
    );
  }
  if (po.deliveryNotes) obsParts.push(`Obs. recebimento: ${po.deliveryNotes}`);
  if (po.financialGenerated) {
    obsParts.push(`Lançado no módulo Financeiro (${installments} parcela${installments > 1 ? 's' : ''}).`);
  }
  if (obsParts.length === 0) {
    obsParts.push(
      'Favor mencionar o número deste Pedido de Compra na Nota Fiscal e confirmar o prazo de entrega junto ao setor de compras.',
    );
  }
  doc.text(obsParts.join('\n'), 14, y + 10.5, { maxWidth: 104 });

  // Signature block
  const sigY = Math.max(y + summaryBoxH + 16, 255);
  if (sigY < 282) {
    doc.setDrawColor(148, 163, 184);
    doc.line(18, sigY, 92, sigY);
    doc.line(118, sigY, 192, sigY);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text(po.buyerName || 'Responsável de Compras', 55, sigY + 4.5, { align: 'center' });
    doc.text(company?.tradeName || 'Autorização / Diretoria', 155, sigY + 4.5, { align: 'center' });
  }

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

export async function generateDrePdf(company: Company | null, dre: DreReport) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const logoPng = await resolveCompanyLogoPng(company);
  const currency = company?.currency || 'BRL';
  const regimeLabel = dre.regime === 'caixa' ? 'Regime de Caixa' : 'Regime de Competência';

  drawCompanyHeader(
    doc,
    company,
    'DRE GERENCIAL',
    `${dre.periodLabel} · ${regimeLabel}`,
    logoPng,
  );

  // Executive KPI Strip
  const kpis = [
    { label: 'Receita Bruta', value: formatCurrency(dre.grossRevenue, currency) },
    { label: 'Margem Bruta', value: `${dre.grossMarginPercent.toFixed(1)}%` },
    { label: 'EBITDA', value: `${formatCurrency(dre.ebitda, currency)} (${dre.ebitdaMarginPercent.toFixed(1)}%)` },
    { label: 'Lucro Líquido', value: `${formatCurrency(dre.netProfit, currency)} (${dre.netMarginPercent.toFixed(1)}%)` },
  ];

  const boxW = 43.5;
  kpis.forEach((k, idx) => {
    const x = 14 + idx * (boxW + 2.6);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, 40, boxW, 17, 2, 2, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.4);
    doc.setTextColor(100, 116, 139);
    doc.text(k.label, x + 3, 45.5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(15, 23, 42);
    doc.text(k.value, x + 3, 52.5);
  });

  autoTable(doc, {
    startY: 62,
    head: [['Cód.', 'Estrutura do Demonstrativo (DRE)', 'Valor', 'AV %']],
    body: dre.lines.map((line) => [
      line.code,
      line.label,
      formatCurrency(line.amount, currency),
      `${line.verticalPercent.toFixed(1)}%`,
    ]),
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 8.5 },
    styles: { fontSize: 8.5, cellPadding: 2.6 },
    columnStyles: {
      0: { cellWidth: 14, halign: 'center' },
      1: { cellWidth: 112 },
      2: { cellWidth: 36, halign: 'right', fontStyle: 'bold' },
      3: { cellWidth: 20, halign: 'right' },
    },
    didParseCell(data) {
      if (data.section !== 'body') return;
      const line = dre.lines[data.row.index];
      if (!line) return;
      if (line.kind === 'subtotal') {
        data.cell.styles.fillColor = [241, 245, 249];
        data.cell.styles.fontStyle = 'bold';
      } else if (line.kind === 'result') {
        data.cell.styles.fillColor = [226, 232, 240];
        data.cell.styles.fontStyle = 'bold';
        data.cell.styles.textColor = line.amount >= 0 ? [6, 95, 70] : [185, 28, 28];
      }
    },
  });

  const finalY = (doc as any).lastAutoTable?.finalY || 180;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(14, finalY + 8, 182, 24, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text('Análise de Ponto de Equilíbrio (Break-Even)', 18, finalY + 15);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Custos Fixos no Período: ${formatCurrency(dre.fixedCostsTotal, currency)}   ·   Custos Variáveis: ${formatCurrency(dre.variableCostsTotal, currency)}`,
    18,
    finalY + 21,
  );
  doc.text(
    `Margem de Contribuição: ${dre.contributionMarginPercent.toFixed(1)}%   ·   Faturamento de Equilíbrio: ${formatCurrency(dre.breakEvenRevenue, currency)}`,
    18,
    finalY + 26.8,
  );

  doc.save(`dre-gerencial-${dre.regime}-${new Date().toISOString().slice(0, 10)}.pdf`);
}

export async function generatePaySlipPdf(
  company: Company | null,
  person: FinancialPerson,
  competenceMonth: string,
) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const logoPng = await resolveCompanyLogoPng(company);
  const currency = company?.currency || 'BRL';
  const isSocio = person.personType === 'socio';
  const compBr = /^\d{4}-\d{2}$/.test(competenceMonth)
    ? `${competenceMonth.slice(5, 7)}/${competenceMonth.slice(0, 4)}`
    : competenceMonth;

  const base = Number(person.baseAmount || 0);
  const benefits = Number(person.benefitsAmount || 0);
  const inss = Math.round(((base * Number(person.inssPercent || 0)) / 100) * 100) / 100;
  const irrf = Number(person.irrfAmount || 0);
  const otherDed = Number(person.otherDeductions || 0);
  const totalProventos = base + benefits;
  const totalDescontos = inss + irrf + otherDed;
  const liquido = Math.max(0, totalProventos - totalDescontos);
  const fgtsEstimate = person.contractType === 'CLT' ? Math.round(base * 0.08 * 100) / 100 : 0;

  drawCompanyHeader(
    doc,
    company,
    isSocio ? 'RECIBO DE PRÓ-LABORE' : 'DEMONSTRATIVO DE PAGAMENTO',
    `Competência ${compBr} · ${person.contractType}`,
    logoPng,
  );

  // Beneficiary block
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(14, 40, 182, 28, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(person.name, 18, 47);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `${isSocio ? 'Sócio / Administrador' : 'Colaborador'}: ${person.roleTitle || '—'}   ·   Centro de Custo: ${person.department || '—'}`,
    18,
    53,
  );
  doc.text(
    `CPF/CNPJ: ${person.document || 'Não informado'}   ·   Regime: ${person.contractType}${isSocio && person.equityPercent ? `   ·   Cotas: ${person.equityPercent}%` : ''}`,
    18,
    58.5,
  );
  doc.text(
    `Chave PIX: ${person.pixKey || '—'}   ·   Dados Bancários: ${person.bankInfo || '—'}`,
    18,
    64,
  );

  const tableRows: Array<[string, string, string, string, string]> = [
    [
      '001',
      isSocio ? 'Pró-Labore Mensal (Retirada de Sócio)' : 'Salário Base / Honorários Mensais',
      '30d',
      formatCurrency(base, currency),
      '',
    ],
  ];

  if (benefits > 0) {
    tableRows.push(['002', 'Benefícios / Auxílios (VT, VR, Saúde)', '—', formatCurrency(benefits, currency), '']);
  }
  if (inss > 0) {
    tableRows.push([
      '101',
      `INSS Retido (${Number(person.inssPercent || 0).toFixed(1)}%)`,
      `${Number(person.inssPercent || 0).toFixed(1)}%`,
      '',
      formatCurrency(inss, currency),
    ]);
  }
  if (irrf > 0) {
    tableRows.push(['102', 'IRRF — Imposto de Renda Retido na Fonte', '—', '', formatCurrency(irrf, currency)]);
  }
  if (otherDed > 0) {
    tableRows.push(['103', 'Outros Descontos / Adiantamentos', '—', '', formatCurrency(otherDed, currency)]);
  }

  autoTable(doc, {
    startY: 74,
    head: [['Cód.', 'Descrição do Evento', 'Ref.', 'Proventos', 'Descontos']],
    body: tableRows,
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 8.5 },
    styles: { fontSize: 8.5, cellPadding: 2.8 },
    columnStyles: {
      0: { cellWidth: 16, halign: 'center' },
      1: { cellWidth: 92 },
      2: { cellWidth: 18, halign: 'center' },
      3: { cellWidth: 28, halign: 'right' },
      4: { cellWidth: 28, halign: 'right' },
    },
  });

  const endY = (doc as any).lastAutoTable?.finalY || 130;

  // Totals box
  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(14, endY + 6, 182, 24, 2, 2, 'FD');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(71, 85, 105);
  doc.text(`Total de Proventos: ${formatCurrency(totalProventos, currency)}`, 18, endY + 13);
  doc.text(`Total de Descontos: ${formatCurrency(totalDescontos, currency)}`, 18, endY + 19.5);
  if (fgtsEstimate > 0) {
    doc.text(`FGTS Estimado do Mês (8%): ${formatCurrency(fgtsEstimate, currency)}`, 18, endY + 25.5);
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(6, 95, 70);
  doc.text(`VALOR LÍQUIDO: ${formatCurrency(liquido, currency)}`, 192, endY + 19, { align: 'right' });

  // Declaration & Signature
  const sigY = endY + 42;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Declaro ter recebido de ${company?.legalName || company?.tradeName || 'empresa empregadora'} a importância líquida discriminada acima, referente à competência ${compBr}.`,
    14,
    sigY,
    { maxWidth: 182 },
  );

  doc.setDrawColor(148, 163, 184);
  doc.line(14, sigY + 24, 96, sigY + 24);
  doc.line(114, sigY + 24, 196, sigY + 24);

  doc.setFontSize(7.8);
  doc.text(`${company?.tradeName || 'Empregador / Empresa'}`, 55, sigY + 29, { align: 'center' });
  doc.text(`${person.name} (${person.document || 'Assinatura'})`, 155, sigY + 29, { align: 'center' });

  const safeName = person.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  doc.save(`${isSocio ? 'recibo-pro-labore' : 'holerite'}-${safeName}-${competenceMonth}.pdf`);
}

/**
 * ETIQUETA DE ENVIO + DECLARAÇÃO DE CONTEÚDO — Padrão E-commerce / Marketplace
 */
export async function generateShippingLabelPdf(company: Company | null, order: Order) {
  const doc = new jsPDF();
  const logoPng = await resolveCompanyLogoPng(company);
  const currency = company?.currency || 'BRL';
  const shipping = parseJsonSafe<{
    cep?: string;
    address?: string;
    number?: string;
    complement?: string;
    neighborhood?: string;
    city?: string;
    state?: string;
  }>(order.shippingAddressJson, {});

  // Cut frame for shipping label (top half of A4 — 105 x 148 style centered block)
  const lx = 14;
  const ly = 12;
  const lw = 182;
  const lh = 122;

  doc.setDrawColor(100, 116, 139);
  doc.setLineDashPattern([2, 2], 0);
  doc.rect(lx, ly, lw, lh);
  doc.setLineDashPattern([], 0);

  // Label top banner
  doc.setFillColor(15, 23, 42);
  doc.rect(lx, ly, lw, 20, 'F');
  let titleX = lx + 5;
  if (logoPng && /^data:image\/(png|jpeg|jpg);base64,/i.test(logoPng)) {
    try {
      const fmt = logoPng.includes('image/png') ? 'PNG' : 'JPEG';
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(lx + 4, ly + 3, 14, 14, 1.5, 1.5, 'F');
      doc.addImage(logoPng, fmt, lx + 5, ly + 4, 12, 12);
      titleX = lx + 22;
    } catch {
      titleX = lx + 5;
    }
  }
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('ETIQUETA DE EXPEDIÇÃO', titleX, ly + 9.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `${order.salesChannel || 'Venda Direta'}${order.externalOrderId ? ` · Ref. #${order.externalOrderId}` : ''} · ${order.shippingMethod || order.carrier || 'Entrega Padrão'}`,
    titleX,
    ly + 15.2,
  );

  doc.setTextColor(255, 255, 255);
  doc.setFont('courier', 'bold');
  doc.setFontSize(11);
  doc.text(order.orderNumber, lx + lw - 5, ly + 9.5, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.text(
    order.invoiceNumber ? `NF-e: ${order.invoiceNumber}` : `Emissão: ${formatDate(order.createdAt)}`,
    lx + lw - 5,
    ly + 15.2,
    { align: 'right' },
  );

  // Barcode & Tracking row
  const bcY = ly + 23;
  const trackingSeed = order.trackingCode || order.orderNumber;
  drawVectorBarcode(doc, trackingSeed, lx + 6, bcY, 102, 16);
  doc.setFont('courier', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(order.trackingCode || order.orderNumber, lx + 57, bcY + 21, { align: 'center' });

  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(lx + 114, bcY, 62, 22, 1.5, 1.5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(71, 85, 105);
  doc.text('TRANSPORTADORA / ENVIO', lx + 117, bcY + 5);
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(order.carrier || order.shippingMethod || 'Envio Padrão', lx + 117, bcY + 11, { maxWidth: 56 });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    order.priority === 'vip'
      ? 'PRIORIDADE: VIP'
      : order.priority === 'urgent'
        ? 'PRIORIDADE: URGENTE'
        : `Postagem até: ${order.shippingDeadline ? formatDate(order.shippingDeadline) : 'Imediata'}`,
    lx + 117,
    bcY + 17.5,
  );

  // Destinatário (highlighted large box)
  const destY = bcY + 26;
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.5);
  doc.rect(lx + 6, destY, lw - 12, 42);
  doc.setLineWidth(0.25);

  doc.setFillColor(15, 23, 42);
  doc.rect(lx + 6, destY, 36, 6.5, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text('DESTINATÁRIO', lx + 24, destY + 4.5, { align: 'center' });

  const destCep = shipping.cep || '00000-000';
  doc.setTextColor(15, 23, 42);
  doc.setFont('courier', 'bold');
  doc.setFontSize(13);
  doc.text(`CEP: ${destCep}`, lx + lw - 10, destY + 6.5, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(order.customerName || 'Destinatário não informado', lx + 10, destY + 14.5, { maxWidth: lw - 24 });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(30, 41, 59);
  const streetLine = [
    shipping.address || 'Endereço conforme cadastro / Retirada',
    shipping.number ? `nº ${shipping.number}` : null,
    shipping.complement || null,
  ]
    .filter(Boolean)
    .join(', ');
  doc.text(streetLine, lx + 10, destY + 21.5, { maxWidth: lw - 24 });

  const cityLine = [
    shipping.neighborhood || null,
    shipping.city || order.customerCity || null,
    shipping.state || order.customerState || null,
  ]
    .filter(Boolean)
    .join(' — ');
  if (cityLine) {
    doc.setFont('helvetica', 'bold');
    doc.text(cityLine, lx + 10, destY + 28, { maxWidth: lw - 24 });
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(
    [
      order.customerWhatsapp || order.customerPhone ? `Tel: ${order.customerWhatsapp || order.customerPhone}` : null,
      order.customerDocument ? `Doc: ${order.customerDocument}` : null,
    ]
      .filter(Boolean)
      .join(' · ') || 'Contato registrado no sistema',
    lx + 10,
    destY + 36,
  );

  // Remetente compact strip
  const remY = destY + 45;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.rect(lx + 6, remY, lw - 12, 22, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(71, 85, 105);
  doc.text('REMETENTE', lx + 9, remY + 5);
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(8.5);
  doc.text(company?.tradeName || company?.legalName || 'Empresa Remetente', lx + 9, remY + 10.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(51, 65, 85);
  doc.text(
    `${company?.address || ''}${company?.city ? ` · ${company.city}/${company.state || ''}` : ''}${company?.cep ? ` · CEP ${company.cep}` : ''}`,
    lx + 9,
    remY + 15.5,
    { maxWidth: lw - 20 },
  );
  doc.text(
    [company?.cnpj ? `CNPJ: ${company.cnpj}` : null, company?.whatsapp || company?.phone ? `Tel: ${company.whatsapp || company.phone}` : null]
      .filter(Boolean)
      .join(' · '),
    lx + 9,
    remY + 19.8,
  );

  // Content Declaration / Packing Slip (bottom half of A4)
  const declY = ly + lh + 12;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(`ROMANEIO / DECLARAÇÃO DE CONTEÚDO — ${order.orderNumber}`, 14, declY);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Destinatário: ${order.customerName} · Total de volumes: 1 · Vendedor: ${order.sellerName || 'Direto'}`,
    14,
    declY + 5,
  );

  const items = order.items ?? [];
  autoTable(doc, {
    startY: declY + 9,
    head: [['#', 'SKU', 'Descrição do Item', 'Qtd', 'Valor Decl.']],
    body: items.map((item, idx) => [
      String(idx + 1).padStart(2, '0'),
      item.sku || '—',
      item.productName,
      String(item.quantity),
      formatCurrency(item.totalPrice, currency),
    ]),
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 8 },
    bodyStyles: { fontSize: 8 },
    columnStyles: {
      0: { cellWidth: 10, halign: 'center' },
      1: { cellWidth: 28 },
      3: { cellWidth: 15, halign: 'center', fontStyle: 'bold' },
      4: { cellWidth: 28, halign: 'right' },
    },
  });

  const endY = ((doc as any).lastAutoTable?.finalY ?? declY + 50) + 7;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(
    `Valor Total Declarado: ${formatCurrency(order.total, currency)}   ·   Conferido por: ____________________________`,
    14,
    Math.min(282, endY),
  );

  doc.save(`Etiqueta-Envio-${order.orderNumber}.pdf`);
}

const COMMISSION_STATUS_PT: Record<string, string> = {
  pending: 'Pendente',
  approved: 'Aprovada',
  paid: 'Paga',
  cancelled: 'Cancelada',
};

const COMMISSION_BASE_PT: Record<string, string> = {
  net_products: 'Produtos Líquidos (Subtotal - Desconto)',
  order_total: 'Total do Pedido (com Frete)',
  gross_profit: 'Margem Bruta (Venda - Custo)',
};

/**
 * EXTRATO OFICIAL DE COMISSÕES DE VENDAS DO VENDEDOR
 */
export async function generateCommissionStatementPdf(
  company: Company | null,
  seller: Seller | null,
  periodLabel: string,
  summary: CommissionStatementSummary,
  rows: CommissionStatementRow[],
) {
  const doc = new jsPDF();
  const brandRgb = hexToRgb(company?.primaryColor || '#1D4ED8');
  const currency = company?.currency || 'BRL';
  const logoPng = await resolveCompanyLogoPng(company);

  drawCompanyHeader(
    doc,
    company,
    'EXTRATO DE COMISSÕES DE VENDAS',
    `Período: ${periodLabel}`,
    logoPng,
  );

  // Seller identification box
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(14, 39, 182, 26, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(brandRgb[0], brandRgb[1], brandRgb[2]);
  doc.text(seller ? 'IDENTIFICAÇÃO DO VENDEDOR / REPRESENTANTE' : 'CONSOLIDADO DA EQUIPE COMERCIAL', 18, 44.5);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(10.5);
  doc.text(
    seller ? `${seller.name}${seller.code ? ` (${seller.code})` : ''}` : 'Todos os Vendedores',
    18,
    50.5,
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  if (seller) {
    doc.text(
      `CPF/CNPJ: ${seller.document || '—'} · Cargo: ${seller.roleTitle || 'Consultor Comercial'}${seller.team ? ` · Equipe: ${seller.team}` : ''}`,
      18,
      56,
    );
    doc.text(
      `Comissão Padrão: ${Number(seller.defaultCommissionRate || 0).toFixed(2)}% · Base: ${COMMISSION_BASE_PT[seller.commissionBase] || seller.commissionBase}`,
      18,
      61,
    );
    doc.text(
      seller.pixKey ? `PIX: ${seller.pixKey}` : seller.bankInfo ? `Banco: ${seller.bankInfo}` : `E-mail: ${seller.email || '—'}`,
      192,
      56,
      { align: 'right' },
    );
    doc.text(
      seller.monthlyGoal > 0
        ? `Meta Mensal: ${formatCurrency(seller.monthlyGoal, currency)} (${summary.goalProgressPercent.toFixed(0)}%)`
        : `WhatsApp: ${seller.whatsapp || seller.phone || '—'}`,
      192,
      61,
      { align: 'right' },
    );
  } else {
    doc.text(
      `Extrato gerencial consolidado de todas as comissões registradas no período ${periodLabel}.`,
      18,
      56.5,
    );
    doc.text(`Pedidos comissionados: ${summary.ordersCount} · Ticket médio: ${formatCurrency(summary.avgTicket, currency)}`, 18, 61.5);
  }

  // 4-Metric KPI Strip
  const kpiY = 69;
  const kpiW = 43.5;
  const kpis = [
    { label: 'TOTAL VENDIDO', value: formatCurrency(summary.totalSold, currency), sub: `${summary.ordersCount} pedido(s)` },
    { label: 'BASE COMISSIONÁVEL', value: formatCurrency(summary.totalCommissionBase, currency), sub: `Média ${summary.avgCommissionRate.toFixed(2)}%` },
    { label: 'TOTAL COMISSÕES', value: formatCurrency(summary.totalCommission, currency), sub: `Aprov.: ${formatCurrency(summary.approvedCommission, currency)}` },
    { label: 'PENDENTE / PAGO', value: formatCurrency(summary.pendingCommission + summary.approvedCommission, currency), sub: `Pago: ${formatCurrency(summary.paidCommission, currency)}` },
  ];

  kpis.forEach((k, idx) => {
    const x = 14 + idx * (kpiW + 2.66);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, kpiY, kpiW, 19, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.4);
    doc.setTextColor(100, 116, 139);
    doc.text(k.label, x + 3, kpiY + 5);
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text(k.value, x + 3, kpiY + 11.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(100, 116, 139);
    doc.text(k.sub, x + 3, kpiY + 16.5);
  });

  // Itemized Commissions Table
  autoTable(doc, {
    startY: kpiY + 24,
    head: [['Pedido', 'Data', 'Cliente', 'Canal', 'Total Venda', 'Base Com.', '%', 'Comissão', 'Status']],
    body: rows.map((r) => [
      r.orderNumber,
      formatDate(r.createdAt),
      r.customerName,
      r.salesChannel || 'ERP',
      formatCurrency(r.total, currency),
      formatCurrency(r.commissionBaseAmount, currency),
      `${Number(r.commissionRate || 0).toFixed(1)}%`,
      formatCurrency(r.commissionAmount, currency),
      COMMISSION_STATUS_PT[r.commissionStatus] || r.commissionStatus,
    ]),
    headStyles: { fillColor: brandRgb, textColor: 255, fontSize: 7.4 },
    bodyStyles: { fontSize: 7.4, textColor: [30, 41, 59] },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { cellWidth: 23, fontStyle: 'bold' },
      1: { cellWidth: 18 },
      3: { cellWidth: 20 },
      4: { halign: 'right', cellWidth: 22 },
      5: { halign: 'right', cellWidth: 22 },
      6: { halign: 'right', cellWidth: 11 },
      7: { halign: 'right', cellWidth: 22, fontStyle: 'bold' },
      8: { halign: 'center', cellWidth: 18 },
    },
  });

  let endY = ((doc as any).lastAutoTable?.finalY ?? 150) + 8;
  if (endY > 246) {
    doc.addPage();
    endY = 24;
  }

  // Settlement Summary Box
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(14, endY, 182, 20, 2, 2, 'FD');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(71, 85, 105);
  doc.text(`Pendente: ${formatCurrency(summary.pendingCommission, currency)}`, 18, endY + 7);
  doc.text(`Aprovada (a pagar): ${formatCurrency(summary.approvedCommission, currency)}`, 18, endY + 13.5);
  doc.text(`Já Paga no Período: ${formatCurrency(summary.paidCommission, currency)}`, 92, endY + 7);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(6, 95, 70);
  doc.text(
    `TOTAL COMISSÕES: ${formatCurrency(summary.totalCommission, currency)}`,
    192,
    endY + 12.5,
    { align: 'right' },
  );

  // Formal Signatures
  const sigY = Math.min(272, endY + 38);
  doc.setDrawColor(148, 163, 184);
  doc.line(18, sigY, 94, sigY);
  doc.line(116, sigY, 192, sigY);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(71, 85, 105);
  doc.text(seller ? `Vendedor: ${seller.name}` : 'Gerência Comercial', 56, sigY + 4.5, { align: 'center' });
  doc.text(`Financeiro / Diretoria — ${company?.tradeName || ''}`, 154, sigY + 4.5, { align: 'center' });

  const slug = seller ? seller.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') : 'equipe-geral';
  doc.save(`Extrato-Comissoes-${slug}-${new Date().toISOString().slice(0, 10)}.pdf`);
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
