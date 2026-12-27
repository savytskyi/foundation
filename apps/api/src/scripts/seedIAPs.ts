// src/scripts/seedIAPs.ts
import prisma from '../lib/database';
import type { SubscriptionInterval } from '../lib/prisma';
import demoCatalog from './demo-catalog.json';

export const iapProducts = demoCatalog.products;
export const subscriptionPlans = demoCatalog.plans.map((plan) => ({
  ...plan,
  interval: plan.interval as SubscriptionInterval,
}));

async function insertMissingIAPCatalog(): Promise<void> {
  await prisma.product.createMany({ data: iapProducts, skipDuplicates: true });
  await prisma.subscriptionPlan.createMany({ data: subscriptionPlans, skipDuplicates: true });
}

/** `npm run db:seed`: adds missing demo entries without changing prices edited in the admin panel. */
export async function seedIAPs(): Promise<void> {
  await insertMissingIAPCatalog();
  console.log('Products and subscription plans seeded');
}
