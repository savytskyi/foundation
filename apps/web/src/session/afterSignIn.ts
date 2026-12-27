import type { Location } from 'react-router-dom';
import { appEnv } from '../config/env';

const CATALOG_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

function readCatalogId(params: URLSearchParams, name: string): string | null {
  const value = params.get(name) ?? '';
  return CATALOG_ID_PATTERN.test(value) ? value : null;
}

/** `?plan=` or `?product=` as sent by pricing links. It only preselects; it never starts a purchase. */
export function getCatalogSelection(search: string): { plan: string | null; product: string | null } {
  const params = new URLSearchParams(search);
  return { plan: readCatalogId(params, 'plan'), product: readCatalogId(params, 'product') };
}

/** The part of the query string that must survive moving between the sign-in pages. */
export function keepSelection(search: string): string {
  const { plan, product } = getCatalogSelection(search);
  return plan ? `?plan=${plan}` : product ? `?product=${product}` : '';
}

/** Where a visitor continues once signed in: their selection, the page they were sent away from, or home. */
export function getAfterSignInPath(location: Pick<Location, 'search' | 'state'>): string {
  const { plan, product } = getCatalogSelection(location.search);

  if (plan && appEnv.features.subscriptions) {
    return `/billing?plan=${plan}`;
  }

  if (product && appEnv.features.store) {
    return `/store?product=${product}`;
  }

  return (location.state as { from?: string } | null)?.from ?? '/dashboard';
}
