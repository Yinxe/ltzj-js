// The routes of the console. A new page goes here, under the AppShell route so that it gets the
// header and the navigation.

import { AppShell } from '@/components/layout/AppShell';
import { Events } from '@/pages/Events';
import { NotFound } from '@/pages/NotFound';
import { Overview } from '@/pages/Overview';
import { Zones } from '@/pages/Zones';
import { Route, Routes } from 'react-router';

export function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<Overview />} />
        <Route path="zones" element={<Zones />} />
        <Route path="events" element={<Events />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
