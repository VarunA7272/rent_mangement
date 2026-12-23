import { Routes } from '@angular/router';
import { authGuard } from './core/auth.guard';
import { setupGuard } from './core/setup.guard';
import { Dashboard } from './features/dashboard/dashboard';
import { Login } from './features/login/login';
import { Payments } from './features/payments/payments';
import { Requests } from './features/requests/requests';
import { RoomDetail } from './features/rooms/room-detail';
import { TenantPortal } from './features/tenant-portal/tenant-portal';
import { ManageRooms } from './features/rooms/manage-rooms';
import { Rooms } from './features/rooms/rooms';
import { Setup } from './features/setup/setup';
import { Shell } from './shell/shell';

export const routes: Routes = [
  { path: 'login', component: Login },
  { path: 't/:token', component: TenantPortal },
  {
    path: '',
    component: Shell,
    canActivate: [authGuard, setupGuard],
    children: [
      { path: 'setup', component: Setup },
      { path: 'rooms/manage', component: ManageRooms },
      { path: 'rooms/:unitId', component: RoomDetail },
      { path: 'rooms', component: Rooms },
      { path: 'payments', component: Payments },
      { path: 'requests', component: Requests },
      { path: 'dashboard', component: Dashboard },
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
    ],
  },
  { path: '**', redirectTo: '' },
];
