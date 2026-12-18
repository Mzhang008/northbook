import { useSearchParams } from 'react-router-dom';
import { PageHeader } from '@/components/ui/feedback';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/primitives';
import { BusinessSettings } from './business-settings';
import { CategoriesSettings, TaxRatesSettings } from './lists-settings';
import { CurrencySettings } from './currency-settings';
import { PreferencesSettings } from './preferences-settings';
import { DataSettings } from './data-settings';

const TABS = [
  { id: 'business', label: 'Business' },
  { id: 'invoicing', label: 'Invoicing & tax' },
  { id: 'taxes', label: 'Tax rates' },
  { id: 'categories', label: 'Categories' },
  { id: 'currency', label: 'Currency & rates' },
  { id: 'preferences', label: 'Preferences' },
  { id: 'data', label: 'Data' },
] as const;

export function SettingsPage() {
  const [params, setParams] = useSearchParams();
  const tab = TABS.some((t) => t.id === params.get('tab')) ? (params.get('tab') as string) : 'business';
  return (
    <div className="max-w-4xl">
      <PageHeader title="Settings" description="Everything is stored on this device. Back up regularly from the Data tab." />
      <Tabs value={tab} onValueChange={(v) => setParams({ tab: v })}>
        <TabsList>
          {TABS.map((t) => (
            <TabsTrigger key={t.id} value={t.id}>
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="business">
          <BusinessSettings section="business" />
        </TabsContent>
        <TabsContent value="invoicing">
          <BusinessSettings section="invoicing" />
        </TabsContent>
        <TabsContent value="taxes">
          <TaxRatesSettings />
        </TabsContent>
        <TabsContent value="categories">
          <CategoriesSettings />
        </TabsContent>
        <TabsContent value="currency">
          <CurrencySettings />
        </TabsContent>
        <TabsContent value="preferences">
          <PreferencesSettings />
        </TabsContent>
        <TabsContent value="data">
          <DataSettings />
        </TabsContent>
      </Tabs>
    </div>
  );
}
