import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';

// Not signed in -> go to login, and come back to the page afterwards
export const authGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  if (auth.isLoggedIn()) return true;
  return inject(Router).createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
};

export const adminGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (!auth.isLoggedIn()) return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
  return auth.isAdmin() ? true : router.createUrlTree(['/']);
};

// Admin pages that an accountant may use when the admin ticked the matching permission (route data: { perms: [...] })
export const permGuard: CanActivateFn = (route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (!auth.isLoggedIn()) return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
  const perms = (route.data['perms'] as string[]) ?? [];
  if (auth.can(...perms)) return true;
  return router.createUrlTree([auth.isAccountant() ? auth.firstPage() : '/']);
};

// The owner's read-only attendance page
export const ownerGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (!auth.isLoggedIn()) return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
  return auth.isOwner() ? true : router.createUrlTree([auth.isAdmin() ? '/admin/dashboard' : '/']);
};

// Pages for employees (Today, History, Leave): an admin account does not check in, so it goes to the admin Dashboard
export const staffGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (!auth.isLoggedIn()) return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
  if (auth.isOwner()) return router.createUrlTree(['/owner']);
  if (auth.isAccountant()) return router.createUrlTree([auth.firstPage()]);
  return auth.isAdmin() ? router.createUrlTree(['/admin/dashboard']) : true;
};
