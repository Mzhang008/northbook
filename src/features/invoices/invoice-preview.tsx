import { formatMoney, formatNumber } from '@/domain/money';
import { formatDate } from '@/domain/dates';
import { termsLabel, type InvoiceTotals } from '@/domain/invoice';
import { countryName } from '@/lib/countries';
import type { BusinessProfile, Client, Discount, TaxRate } from '@/domain/types';

export interface PreviewLine {
  description: string;
  quantity: number;
  unit: string;
  rate: number;
  discount: Discount | null;
  taxRateIds: string[];
}

export interface InvoicePreviewProps {
  profile: BusinessProfile;
  client: Client | undefined;
  number: string;
  issueDate: string;
  dueDate: string;
  currency: string;
  lines: PreviewLine[];
  totals: InvoiceTotals;
  taxRates: TaxRate[];
  invoiceDiscount: Discount | null;
  taxMode: 'exclusive' | 'inclusive';
  notes: string;
  terms: string;
  reverseCharge: boolean;
  paid?: number;
  balance?: number;
  statusLabel?: string;
}

/** Paper-style invoice preview. Always light so it matches the PDF. */
export function InvoicePreview(p: InvoicePreviewProps) {
  const loc = p.profile.locale;
  const m = (v: number) => formatMoney(v, p.currency, { locale: loc });
  const disc = (d: Discount | null) => (!d || !d.value ? '' : d.kind === 'percent' ? `−${formatNumber(d.value, loc)}%` : `−${m(d.value)}`);
  const taxLabel = (ids: string[]) =>
    ids
      .map((id) => p.taxRates.find((t) => t.id === id))
      .filter((t): t is TaxRate => !!t)
      .map((t) => `${formatNumber(t.rate, loc)}%`)
      .join(' + ');
  return (
    <article aria-label="Invoice preview" className="relative overflow-hidden rounded-lg border border-zinc-200 bg-white p-6 text-[12px] leading-5 text-zinc-900 shadow-sm sm:p-8" style={{ colorScheme: 'light' }}>
      <div className="absolute inset-x-0 top-0 h-1 bg-[#4f4fcd]" />
      <header className="flex flex-wrap justify-between gap-6">
        <div className="min-w-0">
          {p.profile.logoDataUrl && <img src={p.profile.logoDataUrl} alt="" className="mb-2 h-10 w-auto max-w-[160px] object-contain" />}
          <div className="text-[15px] font-semibold">{p.profile.legalName || p.profile.name}</div>
          <div className="whitespace-pre-line text-zinc-600">{[p.profile.address, p.profile.email, p.profile.taxId && `Tax ID: ${p.profile.taxId}`].filter(Boolean).join('\n')}</div>
        </div>
        <div className="text-right">
          <div className="text-2xl font-bold tracking-tight">INVOICE</div>
          <dl className="mt-2 grid grid-cols-[auto_auto] gap-x-4 text-right">
            <dt className="text-zinc-500">Invoice no.</dt>
            <dd className="font-medium">{p.number || '—'}</dd>
            <dt className="text-zinc-500">Issued</dt>
            <dd>{formatDate(p.issueDate, loc)}</dd>
            <dt className="text-zinc-500">Due</dt>
            <dd>{formatDate(p.dueDate, loc)}</dd>
            {p.client && (
              <>
                <dt className="text-zinc-500">Terms</dt>
                <dd>{termsLabel(p.client.paymentTerms)}</dd>
              </>
            )}
          </dl>
          {p.statusLabel && <div className="mt-1 text-[11px] font-semibold uppercase tracking-wide text-[#4f4fcd]">{p.statusLabel}</div>}
        </div>
      </header>
      <section className="mt-6">
        <div className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500">Bill to</div>
        {p.client ? (
          <>
            <div className="font-semibold">{p.client.company || p.client.name}</div>
            <div className="whitespace-pre-line text-zinc-600">{[p.client.address, countryName(p.client.country), p.client.taxId && `VAT/Tax ID: ${p.client.taxId}`].filter(Boolean).join('\n')}</div>
          </>
        ) : (
          <div className="text-zinc-400">Choose a client</div>
        )}
      </section>
      <table className="mt-6 w-full border-collapse">
        <thead>
          <tr className="border-b border-zinc-300 text-[10px] uppercase tracking-wide text-zinc-500">
            <th className="py-1.5 text-left font-semibold">Description</th>
            <th className="py-1.5 text-right font-semibold">Qty</th>
            <th className="py-1.5 text-right font-semibold">Rate</th>
            <th className="hidden py-1.5 text-right font-semibold sm:table-cell">Disc.</th>
            <th className="hidden py-1.5 text-right font-semibold sm:table-cell">Tax</th>
            <th className="py-1.5 text-right font-semibold">Amount</th>
          </tr>
        </thead>
        <tbody>
          {p.lines.map((l, i) => (
            <tr key={i} className="border-b border-zinc-100 align-top">
              <td className="py-2 pr-2">{l.description || <span className="text-zinc-400">Untitled item</span>}</td>
              <td className="num py-2">
                {formatNumber(l.quantity, loc, 3)} <span className="text-zinc-500">{l.unit}</span>
              </td>
              <td className="num py-2">{m(l.rate)}</td>
              <td className="num hidden py-2 text-zinc-500 sm:table-cell">{disc(l.discount)}</td>
              <td className="num hidden py-2 text-zinc-500 sm:table-cell">{taxLabel(l.taxRateIds)}</td>
              <td className="num py-2 font-medium">{m(p.totals.lines[i]?.net ?? 0)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="ml-auto mt-4 grid w-full max-w-[260px] grid-cols-[1fr_auto] gap-x-4 gap-y-1">
        <dt className="text-zinc-500">Subtotal</dt>
        <dd className="num">{m(p.totals.subtotal)}</dd>
        {p.totals.invoiceDiscount > 0 && (
          <>
            <dt className="text-zinc-500">Discount {p.invoiceDiscount?.kind === 'percent' ? `(${formatNumber(p.invoiceDiscount.value, loc)}%)` : ''}</dt>
            <dd className="num">{m(-p.totals.invoiceDiscount)}</dd>
          </>
        )}
        {p.taxMode === 'inclusive' && p.totals.taxTotal > 0 && (
          <>
            <dt className="text-zinc-500">Net (excl. tax)</dt>
            <dd className="num">{m(p.totals.netTotal)}</dd>
          </>
        )}
        {p.totals.taxes.map((t) => (
          <div key={t.taxRateId} className="contents">
            <dt className="text-zinc-500">
              {t.name} {formatNumber(t.rate, loc)}%{p.taxMode === 'inclusive' ? ' incl.' : ''}
            </dt>
            <dd className="num">{m(t.amount)}</dd>
          </div>
        ))}
        <dt className="border-t border-zinc-300 pt-1.5 text-[13px] font-semibold">Total {p.currency}</dt>
        <dd className="num border-t border-zinc-300 pt-1.5 text-[13px] font-semibold">{m(p.totals.total)}</dd>
        {!!p.paid && (
          <>
            <dt className="text-zinc-500">Paid</dt>
            <dd className="num">{m(-p.paid)}</dd>
            <dt className="font-semibold">Balance due</dt>
            <dd className="num font-semibold">{m(p.balance ?? 0)}</dd>
          </>
        )}
      </dl>
      <footer className="mt-6 space-y-3 text-zinc-600">
        {p.reverseCharge && (
          <p className="rounded border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-[11px]">
            <span className="font-semibold text-zinc-800">Reverse charge. </span>
            {p.profile.reverseChargeNote}
          </p>
        )}
        {p.notes && <Block title="Notes" text={p.notes} />}
        {p.profile.paymentDetails && <Block title="Payment details" text={p.profile.paymentDetails} />}
        {p.terms && <Block title="Terms" text={p.terms} />}
      </footer>
    </article>
  );
}

function Block({ title, text }: { title: string; text: string }) {
  return (
    <div>
      <div className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500">{title}</div>
      <p className="whitespace-pre-line text-[11px]">{text}</p>
    </div>
  );
}
