import { loadPdf, lastTableY, pdfText } from '@/lib/pdf';
import { formatMoney, formatNumber } from '@/domain/money';
import { formatDate } from '@/domain/dates';
import { INVOICE_STATUS_LABEL, termsLabel } from '@/domain/invoice';
import { countryName } from '@/lib/countries';
import type { InvoiceView } from '@/domain/ledger';
import type { BusinessProfile, TaxRate, Discount } from '@/domain/types';

function discountLabel(d: Discount | null, currency: string, locale: string): string {
  if (!d || !d.value) return '';
  return d.kind === 'percent' ? `${formatNumber(d.value, locale)}%` : formatMoney(d.value, currency, { locale });
}

/** Branded, print-ready invoice PDF built from the business profile. */
export async function buildInvoicePdf(v: InvoiceView, profile: BusinessProfile, taxRates: TaxRate[]) {
  const { jsPDF, autoTable } = await loadPdf();
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 48;
  const loc = profile.locale;
  const cur = v.invoice.currency;
  const money = (m: number) => pdfText(formatMoney(m, cur, { locale: loc }));
  const accent: [number, number, number] = [79, 79, 205];

  doc.setFillColor(...accent);
  doc.rect(0, 0, W, 6, 'F');

  let y = 56;
  if (profile.logoDataUrl) {
    try {
      const fmt = profile.logoDataUrl.startsWith('data:image/png') ? 'PNG' : 'JPEG';
      const props = doc.getImageProperties(profile.logoDataUrl);
      const h = 40;
      const w = Math.min(140, (props.width / props.height) * h);
      doc.addImage(profile.logoDataUrl, fmt, M, y - 16, w, h);
      y += 36;
    } catch {
      // Unsupported image: fall back to the text header.
    }
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(20);
  doc.text(pdfText(profile.legalName || profile.name), M, y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(90);
  const fromLines = [...profile.address.split('\n'), profile.email, profile.phone, profile.website, profile.taxId ? `Tax ID: ${profile.taxId}` : ''].filter(Boolean).map(pdfText);
  doc.text(fromLines, M, y + 16);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(24);
  doc.setTextColor(20);
  doc.text('INVOICE', W - M, 62, { align: 'right' });
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  const meta: [string, string][] = [
    ['Invoice no.', v.invoice.number],
    ['Issue date', formatDate(v.invoice.issueDate, loc)],
    ['Due date', formatDate(v.invoice.dueDate, loc)],
    ['Terms', v.client ? termsLabel(v.client.paymentTerms) : ''],
    ['Currency', cur],
  ];
  meta.forEach(([k, val], i) => {
    doc.setTextColor(120);
    doc.text(k, W - M - 110, 84 + i * 13);
    doc.setTextColor(20);
    doc.text(pdfText(val), W - M, 84 + i * 13, { align: 'right' });
  });
  if (v.status === 'paid' || v.status === 'void' || v.status === 'overdue') {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    const col: [number, number, number] = v.status === 'paid' ? [21, 128, 61] : v.status === 'void' ? [120, 120, 120] : [196, 30, 58];
    doc.setTextColor(...col);
    doc.text(INVOICE_STATUS_LABEL[v.status].toUpperCase(), W - M, 84 + meta.length * 13 + 6, { align: 'right' });
    doc.setFont('helvetica', 'normal');
  }

  let by = Math.max(y + 16 + fromLines.length * 11 + 22, 170);
  doc.setFontSize(8);
  doc.setTextColor(120);
  doc.text('BILL TO', M, by);
  doc.setFontSize(10);
  doc.setTextColor(20);
  doc.setFont('helvetica', 'bold');
  const c = v.client;
  doc.text(pdfText(c?.company || c?.name || 'Client'), M, by + 14);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(90);
  const toLines = [...(c?.address.split('\n') ?? []), c ? countryName(c.country) : '', c?.email ?? '', c?.taxId ? `VAT/Tax ID: ${c.taxId}` : ''].filter(Boolean).map(pdfText);
  doc.text(toLines, M, by + 27);
  by += 27 + toLines.length * 11 + 16;

  const taxName = (ids: string[]) => ids.map((id) => taxRates.find((t) => t.id === id)).filter(Boolean).map((t) => `${t!.rate}%`).join(' + ');
  autoTable(doc, {
    startY: by,
    head: [['Description', 'Qty', 'Unit', 'Rate', 'Discount', 'Tax', 'Amount']],
    body: v.lines.map((l, i) => [
      pdfText(l.description),
      formatNumber(l.quantity, loc, 3),
      pdfText(l.unit),
      money(l.rate),
      pdfText(discountLabel(l.discount, cur, loc)),
      taxName(l.taxRateIds),
      money(v.totals.lines[i]?.net ?? 0),
    ]),
    theme: 'plain',
    styles: { font: 'helvetica', fontSize: 9, cellPadding: { top: 6, bottom: 6, left: 4, right: 4 }, textColor: 30 },
    headStyles: { fontStyle: 'bold', textColor: 110, fontSize: 8, lineWidth: { bottom: 0.75 }, lineColor: 200 },
    bodyStyles: { lineWidth: { bottom: 0.25 }, lineColor: 225 },
    columnStyles: { 0: { cellWidth: 'auto' }, 1: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right' }, 6: { halign: 'right' } },
    margin: { left: M, right: M },
  });

  let ty = lastTableY(doc, by) + 18;
  const rows: [string, string, boolean?][] = [['Subtotal', money(v.totals.subtotal)]];
  if (v.totals.invoiceDiscount) rows.push([`Discount${v.invoice.discount?.kind === 'percent' ? ` (${formatNumber(v.invoice.discount.value, loc)}%)` : ''}`, money(-v.totals.invoiceDiscount)]);
  if (v.invoice.taxMode === 'inclusive' && v.totals.taxTotal) rows.push(['Net (excl. tax)', money(v.totals.netTotal)]);
  for (const t of v.totals.taxes) rows.push([`${t.name} ${formatNumber(t.rate, loc)}%${v.invoice.taxMode === 'inclusive' ? ' (included)' : ''}`, money(t.amount)]);
  rows.push(['Total', money(v.totals.total), true]);
  if (v.paid) {
    rows.push(['Paid', money(-v.paid)]);
    rows.push(['Balance due', money(v.balance), true]);
  }
  if (ty > H - 200) {
    doc.addPage();
    ty = 60;
  }
  rows.forEach(([k, val, strong]) => {
    doc.setFont('helvetica', strong ? 'bold' : 'normal');
    doc.setFontSize(strong ? 11 : 9);
    doc.setTextColor(strong ? 20 : 90);
    doc.text(pdfText(k), W - M - 200, ty);
    doc.setTextColor(20);
    doc.text(val, W - M, ty, { align: 'right' });
    ty += strong ? 18 : 14;
  });

  let ny = ty + 14;
  const block = (title: string, text: string) => {
    if (!text.trim()) return;
    const lines = doc.splitTextToSize(pdfText(text), W - 2 * M) as string[];
    if (ny + 14 + lines.length * 11 > H - 50) {
      doc.addPage();
      ny = 60;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(120);
    doc.text(title.toUpperCase(), M, ny);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(60);
    doc.text(lines, M, ny + 13);
    ny += 13 + lines.length * 11 + 12;
  };
  if (v.invoice.reverseCharge) block('Reverse charge', profile.reverseChargeNote);
  block('Notes', v.invoice.notes);
  block('Payment details', profile.paymentDetails);
  block('Terms', v.invoice.terms);

  doc.setFontSize(8);
  doc.setTextColor(150);
  doc.text(pdfText(`${profile.legalName || profile.name} · ${v.invoice.number}`), M, H - 28);
  return doc;
}

export async function downloadInvoicePdf(v: InvoiceView, profile: BusinessProfile, taxRates: TaxRate[]): Promise<void> {
  const doc = await buildInvoicePdf(v, profile, taxRates);
  doc.save(`${v.invoice.number}.pdf`);
}
