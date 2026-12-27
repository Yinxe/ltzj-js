// The routes of the console. A new page goes here, under the AppShell route so that it gets the
// header and the navigation.

import { AppShell } from '@/components/layout/AppShell';
import { Events } from '@/pages/Events';
import { AccountDetail } from '@/pages/game/AccountDetail';
import { Accounts } from '@/pages/game/Accounts';
import { Login } from '@/pages/Login';
import { NotFound } from '@/pages/NotFound';
import { Overview } from '@/pages/Overview';
import { Register } from '@/pages/Register';
import { Users } from '@/pages/admin/Users';
import { Zones } from '@/pages/Zones';
import { Route, Routes } from 'react-router';

export function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<Overview />} />
        <Route path="game" element={<Accounts />} />
        <Route path="game/accounts/:id" element={<AccountDetail />} />
        <Route path="zones" element={<Zones />} />
        <Route path="events" element={<Events />} />
        <Route path="login" element={<Login />} />
        <Route path="register" element={<Register />} />
        <Route path="admin/users" element={<Users />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
