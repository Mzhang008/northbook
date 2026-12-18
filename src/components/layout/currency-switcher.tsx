import { Coins } from 'lucide-react';
import { useApp } from '@/app/context';
import { SUPPORTED_CURRENCIES, currencyName } from '@/domain/money';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '../ui/primitives';
import { Button } from '../ui/button';
import { Check } from 'lucide-react';

export function CurrencySwitcher() {
  const { displayCurrency, setDisplayCurrency, profile } = useApp();
  const base = profile?.baseCurrency ?? 'USD';
  const common = ['USD', 'EUR', 'GBP', 'JPY', 'CAD', 'AUD'];
  const others = SUPPORTED_CURRENCIES.filter((c) => !common.includes(c));
  const item = (c: string) => (
    <DropdownMenuItem key={c} onSelect={() => setDisplayCurrency(c === base ? null : c)}>
      <span className="w-9 font-medium tabular-nums text-fg">{c}</span>
      <span className="flex-1 truncate text-muted">{currencyName(c)}</span>
      {c === displayCurrency && <Check className="!text-accent" />}
    </DropdownMenuItem>
  );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="outline" aria-label={`Reporting currency: ${displayCurrency}`}>
          <Coins />
          <span className="tabular-nums">{displayCurrency}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="max-h-[60vh] w-64 overflow-y-auto">
        <DropdownMenuLabel>Show figures in · base {base}</DropdownMenuLabel>
        {common.map(item)}
        <DropdownMenuSeparator />
        {others.map(item)}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
