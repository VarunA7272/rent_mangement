import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { SupabaseService } from './supabase.service';

/**
 * A landlord with no rooms yet must finish the building setup wizard
 * before using the rest of the app. Existing landlords pass straight
 * through. On a network error we let them in rather than lock them out.
 */
export const setupGuard: CanActivateFn = async (_route, state) => {
  if (state.url.startsWith('/setup')) return true;
  const sb = inject(SupabaseService);
  const router = inject(Router);
  try {
    return (await sb.hasUnits()) ? true : router.createUrlTree(['/setup']);
  } catch {
    return true;
  }
};
