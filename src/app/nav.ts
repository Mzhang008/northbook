import { LayoutDashboard, Users, FileText, Receipt, Repeat, Target, BarChart3, Settings, type LucideIcon } from 'lucide-react';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  shortcut: string; // second key after "g"
}

export const NAV: NavItem[] = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, shortcut: 'd' },
  { to: '/clients', label: 'Clients', icon: Users, shortcut: 'c' },
  { to: '/invoices', label: 'Invoices', icon: FileText, shortcut: 'i' },
  { to: '/expenses', label: 'Expenses', icon: Receipt, shortcut: 'e' },
  { to: '/subscriptions', label: 'Subscriptions', icon: Repeat, shortcut: 's' },
  { to: '/goals', label: 'Goals', icon: Target, shortcut: 'o' },
  { to: '/reports', label: 'Reports', icon: BarChart3, shortcut: 'r' },
  { to: '/settings', label: 'Settings', icon: Settings, shortcut: ',' },
];
