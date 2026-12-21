import { Routes } from '@angular/router';
import { authGuard } from './core/auth.guard';
import { Dashboard } from './features/dashboard/dashboard';
import { Login } from './features/login/login';
import { Payments } from './features/payments/payments';
import { RoomDetail } from './features/rooms/room-detail';
import { Rooms } from './features/rooms/rooms';
import { Shell } from './shell/shell';

export const routes: Routes = [
  { path: 'login', component: Login },
  {
    path: '',
    component: Shell,
    canActivate: [authGuard],
    children: [
      { path: 'rooms/:unitId', component: RoomDetail },
      { path: 'rooms', component: Rooms },
      { path: 'payments', component: Payments },
      { path: 'dashboard', component: Dashboard },
      { path: '', pathMatch: 'full', redirectTo: 'rooms' },
    ],
  },
  { path: '**', redirectTo: '' },
];
