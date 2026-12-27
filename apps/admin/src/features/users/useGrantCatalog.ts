import { useCallback } from 'react';
import type { Product, SubscriptionPlan } from '../../api/types';
import { useAuth } from '../../app/AuthProvider';
import { useResource } from '../../app/useResource';
import { getAdminProducts } from '../../api/catalog';

type GrantCatalog = { plans: SubscriptionPlan[]; products: Product[] };

/** What can be granted. Admins who cannot grant anything do not load it. */
export function useGrantCatalog(canGrant: boolean) {
  const { apiFetch } = useAuth();
  const load = useCallback(async (): Promise<GrantCatalog> => {
    if (!canGrant) {
      return { plans: [], products: [] };
    }

    const [plans, products] = await Promise.all([
      apiFetch<SubscriptionPlan[]>('/api/admin/subscription-plans'),
      getAdminProducts(apiFetch),
    ]);

    return { plans, products };
  }, [apiFetch, canGrant]);

  return useResource(load, 'Unable to load plans and products');
}
