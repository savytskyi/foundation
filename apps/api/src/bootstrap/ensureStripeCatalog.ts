import { logger } from '../lib/logger';
import { SubscriptionInterval } from '../lib/prisma';
import prisma from '../lib/database';
import { subscriptionPlans, iapProducts } from '../scripts/seedIAPs';
import { StripeService } from '../services/stripeService';

function mapStripeInterval(interval: SubscriptionInterval): 'month' | 'year' {
  return interval === SubscriptionInterval.YEAR ? 'year' : 'month';
}

function getStripeSubscriptionProductId(planId: string): string {
  return `sub_plan_${planId.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
}

export async function ensureStripeCatalog(): Promise<void> {
  const stripeService = new StripeService();
  if (!stripeService.isConfigured()) {
    logger.info('Stripe not configured - skipping Stripe catalog sync');
    return;
  }

  logger.info('Checking Stripe catalog...');

  const [products, plans] = await Promise.all([
    prisma.product.findMany({
      where: {
        id: {
          in: iapProducts.map((product) => product.id),
        },
      },
    }),
    prisma.subscriptionPlan.findMany({
      where: {
        id: {
          in: subscriptionPlans.map((plan) => plan.id),
        },
      },
    }),
  ]);

  const productMap = new Map(products.map((product) => [product.id, product]));
  const planMap = new Map(plans.map((plan) => [plan.id, plan]));

  for (const productConfig of iapProducts) {
    const product = productMap.get(productConfig.id);
    if (!product) {
      throw new Error(`Missing required product in database: ${productConfig.id}`);
    }

    if (product.stripeProductId && product.stripeProductId !== productConfig.stripeProductId) continue;

    const stripeProduct = await stripeService.ensureProduct({
      currentId: product.stripeProductId,
      desiredId: productConfig.stripeProductId,
      name: product.name,
      description: product.description,
      type: 'good',
      metadata: {
        catalogType: 'one_time_product',
        appProductId: product.id,
      },
    });

    if (product.stripeProductId !== stripeProduct.id) {
      await prisma.product.update({
        where: { id: product.id },
        data: { stripeProductId: stripeProduct.id },
      });
    }
  }

  for (const planConfig of subscriptionPlans) {
    const plan = planMap.get(planConfig.id);
    if (!plan) {
      throw new Error(`Missing required subscription plan in database: ${planConfig.id}`);
    }

    if (plan.stripePriceId) continue;

    const stripeProductId = getStripeSubscriptionProductId(plan.id);

    const stripeProduct = await stripeService.ensureProduct({
      currentId: stripeProductId,
      desiredId: stripeProductId,
      name: plan.name,
      description: plan.description,
      type: 'service',
      metadata: {
        catalogType: 'subscription_plan',
        appPlanId: plan.id,
      },
    });

    const stripePrice = await stripeService.ensureRecurringPrice({
      currentId: plan.stripePriceId,
      productId: stripeProduct.id,
      lookupKey: planConfig.id,
      amountCents: plan.priceCents,
      currency: plan.currency,
      interval: mapStripeInterval(plan.interval),
      nickname: plan.name,
      metadata: {
        catalogType: 'subscription_price',
        appPlanId: plan.id,
      },
    });

    if (plan.stripePriceId !== stripePrice.id) {
      await prisma.subscriptionPlan.updateMany({
        where: { id: plan.id, stripePriceId: null, priceCents: plan.priceCents, currency: plan.currency, interval: plan.interval },
        data: { stripePriceId: stripePrice.id },
      });
    }
  }

  logger.info('Stripe catalog ready');
}
