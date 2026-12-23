import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { SupabaseService } from './supabase.service';

/**
 * Only approved landlords (and the admin) may use the app.
 * Pending / rejected / missing profile -> /pending screen.
 * On a network/database error we let the user in rather than lock
 * out an existing landlord (e.g. app deployed before the approval
 * migration is applied); the database RLS gate is the real lock
 * once the migration is in.
 */
export const approvalGuard: CanActivateFn = async () => {
  const sb = inject(SupabaseService);
  const router = inject(Router);
  await sb.ready;
  if (!sb.session()) return router.createUrlTree(['/login']);
  try {
    const profile = await sb.getMyProfile();
    return profile && (profile.status === 'approved' || profile.is_admin)
      ? true
      : router.createUrlTree(['/pending']);
  } catch {
    return true;
  }
};

/** Admin screen: only the approver (Varun) may open it. */
export const adminGuard: CanActivateFn = async () => {
  const sb = inject(SupabaseService);
  const router = inject(Router);
  try {
    const profile = await sb.getMyProfile();
    return profile?.is_admin ? true : router.createUrlTree(['/dashboard']);
  } catch {
    return router.createUrlTree(['/dashboard']);
  }
};
