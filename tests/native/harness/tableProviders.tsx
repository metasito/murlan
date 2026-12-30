import type { ReactNode } from 'react';
import { NotificationProvider } from '@/context/NotificationContext';
import { SettingsProvider } from '@/context/SettingsContext';

/** What the table's open settings sheet needs over it, for a table rendered without the app. */
export const TableProviders = ({ children }: { children: ReactNode }) => (
  <NotificationProvider>
    <SettingsProvider>{children}</SettingsProvider>
  </NotificationProvider>
);
