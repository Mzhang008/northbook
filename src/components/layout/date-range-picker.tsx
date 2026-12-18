import { useState } from 'react';
import { CalendarRange } from 'lucide-react';
import { useApp } from '@/app/context';
import { RANGE_PRESET_LABELS, formatDate, type RangePreset } from '@/domain/dates';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/primitives';
import { Button } from '../ui/button';
import { Input, Label } from '../ui/input';
import { cn } from '@/lib/cn';

const PRESETS: RangePreset[] = ['this_month', 'last_month', 'this_quarter', 'last_quarter', 'ytd', 'this_fy', 'last_12m', 'last_year', 'all'];

export function DateRangePicker() {
  const { range, preset, setPreset, profile } = useApp();
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(range.from);
  const [to, setTo] = useState(range.to);
  const invalid = !from || !to || from > to;
  const locale = profile?.locale ?? 'en-US';
  const label = preset === 'custom' ? `${formatDate(range.from, locale)} – ${formatDate(range.to, locale)}` : RANGE_PRESET_LABELS[preset];

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setFrom(range.from);
          setTo(range.to);
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button size="sm" variant="outline" aria-label={`Date range: ${label}`}>
          <CalendarRange />
          <span className="hidden max-w-[180px] truncate sm:inline">{label}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[min(92vw,420px)] p-0" align="end">
        <div className="flex flex-col sm:flex-row">
          <ul className="grid grid-cols-2 gap-0.5 border-b border-border p-1.5 sm:w-40 sm:grid-cols-1 sm:border-b-0 sm:border-r" aria-label="Presets">
            {PRESETS.map((p) => (
              <li key={p}>
                <button
                  className={cn('w-full rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-surface-2', preset === p && 'bg-surface-2 font-medium text-fg')}
                  onClick={() => {
                    setPreset(p);
                    setOpen(false);
                  }}
                >
                  {RANGE_PRESET_LABELS[p]}
                </button>
              </li>
            ))}
          </ul>
          <form
            className="flex flex-1 flex-col gap-3 p-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (invalid) return;
              setPreset('custom', { from, to });
              setOpen(false);
            }}
          >
            <div className="text-xs font-medium text-subtle">Custom range</div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="range-from">From</Label>
              <Input id="range-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="range-to">To</Label>
              <Input id="range-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-invalid={invalid || undefined} aria-describedby={invalid ? 'range-error' : undefined} />
              {invalid && (
                <p id="range-error" className="text-xs text-negative">
                  End date must be on or after the start date.
                </p>
              )}
            </div>
            <Button type="submit" variant="primary" size="sm" disabled={invalid}>
              Apply
            </Button>
          </form>
        </div>
      </PopoverContent>
    </Popover>
  );
}
