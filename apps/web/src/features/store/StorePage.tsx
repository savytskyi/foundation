import { useStripe } from '@stripe/react-stripe-js';
import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { getPaymentMethods } from '../../api/billing';
import { getCredits, getPremiumPackStatus, getProducts, getPurchases } from '../../api/store';
import { ApiError, describeError } from '../../api/http';
import type { Product } from '../../api/types';
import {
  EmptyState,
  Notice,
  PageHeader,
  SectionCard,
  StatCard,
  type Feedback,
} from '../../components/ui';
import { ResourceStatus } from '../../components/ResourceStatus';
import { appEnv } from '../../config/env';
import { findReusableCard } from '../../payments/cards';
import { usePurchaseAttempts } from '../../payments/purchaseAttempt';
import { getCatalogSelection } from '../../session/afterSignIn';
import { useAuth } from '../../session/AuthProvider';
import { useApiData } from '../../session/useApiData';
import { formatCurrency } from '../../utils/format';
import { buyProduct, recoverOpenPurchases } from './purchase';

export function StorePage() {
  const { apiFetch, user } = useAuth();
  const stripe = useStripe();
  const location = useLocation();
  const attempts = usePurchaseAttempts('store', user?.id);
  const [isRecovered, setIsRecovered] = useState(false);
  const [needsReconciliation, setNeedsReconciliation] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [purchasingId, setPurchasingId] = useState<string | null>(null);
  const selectedProductId = getCatalogSelection(location.search).product;

  const products = useApiData(getProducts, 'Unable to load store products.');
  const cards = useApiData(getPaymentMethods, 'Unable to load saved cards.');
  // Read balances after resuming recorded payment attempts.
  const credits = useApiData(getCredits, 'Unable to load credits.', { enabled: isRecovered });
  const premium = useApiData(getPremiumPackStatus, 'Unable to load premium status.', { enabled: isRecovered });
  const needsLegacyOwnership = products.data?.some((product) => typeof product.isOwned !== 'boolean') === true;
  const purchases = useApiData(getPurchases, 'Unable to load purchase history.', { enabled: isRecovered && needsLegacyOwnership });
  const checkoutAvailable = isRecovered && cards.data !== null && !cards.error
    && (!needsLegacyOwnership || (purchases.data !== null && !purchases.error));

  const reloadBalances = () => Promise.all([
    credits.reload(), premium.reload(), needsLegacyOwnership ? purchases.reload() : products.reload(),
  ]);

  useEffect(() => {
    let isActive = true;
    const hasQuarantinedAttempts = attempts.quarantineMalformedAttempts();

    void recoverOpenPurchases(apiFetch, attempts).then((outcome) => {
      if (!isActive) {
        return;
      }

      if (outcome) {
        setFeedback(
          outcome === 'fulfilled'
            ? { tone: 'success', message: 'Your last payment went through and your purchase was added.' }
            : { tone: 'info', message: 'Your last payment is not finished. Choose the same item again to continue it.' },
        );
      }
      setNeedsReconciliation(hasQuarantinedAttempts);
      setIsRecovered(true);
    });

    return () => {
      isActive = false;
    };
  }, [apiFetch, attempts]);

  const checkoutCardId = findReusableCard(cards.data ?? undefined)?.stripePaymentMethodId;

  async function handlePurchase(product: Product) {
    setFeedback(null);

    if (!appEnv.stripePublishableKey || !stripe) {
      setFeedback({ tone: 'danger', message: 'Card payments are not available right now.' });
      return;
    }

    const cardId = checkoutCardId;
    if (!cardId) {
      setFeedback({ tone: 'danger', message: 'Add a payment method in billing before purchasing store items.' });
      return;
    }

    const savedInputs = attempts.storeInputs(product.id, cardId);
    const stripeProductId = product.stripeProductId ?? savedInputs?.[1];
    if (!stripeProductId) {
      setFeedback({ tone: 'danger', message: 'This item is no longer available for web checkout.' });
      return;
    }

    setPurchasingId(product.id);

    try {
      const outcome = await buyProduct({ request: apiFetch, stripe, attempts }, { ...product, stripeProductId }, cardId);

      setFeedback(
        outcome === 'fulfilled'
          ? { tone: 'success', message: `${product.name} purchased successfully.` }
          : {
              tone: 'info',
              message: outcome === 'awaiting_fulfillment'
                ? `Payment received for ${product.name}. The purchased benefit is awaiting confirmation.`
                : `Your payment for ${product.name} is still being processed. It will be added as soon as it completes.`,
            },
      );
      await reloadBalances();
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        await reloadBalances();
        if (error.code === 'OFFER_CHANGED' && needsLegacyOwnership) await products.reload();
      }

      setFeedback({ tone: 'danger', message: describeError(error, 'Unable to complete your purchase.') });
    } finally {
      setPurchasingId(null);
    }
  }

  const ownedProductIds = new Set(
    purchases.data?.filter((purchase) => purchase.status === 'SUCCEEDED' && !purchase.paymentAccessRevoked && !purchase.awaitingFulfillment).map((purchase) => purchase.product.id),
  );

  return (
    <div className="page-stack">
      <PageHeader featured eyebrow="Store" title="One-time purchases" description="Buy credits and permanent upgrades." />

      {feedback ? <Notice tone={feedback.tone}>{feedback.message}</Notice> : null}
      {needsReconciliation ? (
        <Notice tone="info">
          A saved purchase could not be recovered. Check your purchase history and any card charge before paying
          again. If a charge is missing from your history, contact support.
          {' '}
          <button type="button" className="secondary-button" onClick={() => {
            attempts.dismissReconciliation();
            setNeedsReconciliation(false);
          }}>Dismiss purchase notice</button>
        </Notice>
      ) : null}

      <div className="stats-grid compact-grid">
        {credits.data && !credits.error
          ? <StatCard label="Available credits" value={String(credits.data.credits)} />
          : <ResourceStatus error={credits.error} label="Loading credits..." onRetry={credits.reload} />}
        {premium.data && !premium.error
          ? <StatCard label="Premium pack" value={premium.data.hasPremiumPack ? 'Unlocked' : 'Not owned'} />
          : <ResourceStatus error={premium.error} label="Loading premium status..." onRetry={premium.reload} />}
        {cards.data && !cards.error
          ? <StatCard label="Saved cards" value={String(cards.data.length)} />
          : <ResourceStatus error={cards.error} label="Loading saved cards..." onRetry={cards.reload} />}
      </div>
      {needsLegacyOwnership && (!purchases.data || purchases.error)
        ? <ResourceStatus error={purchases.error} label="Loading purchase history..." onRetry={purchases.reload} />
        : null}

      {cards.data?.length === 0 && !cards.error ? (
        <Notice tone="info">
          Add a card in <Link to="/billing">billing</Link> before making a purchase.
        </Notice>
      ) : null}

      <SectionCard title="Catalog">
        {!products.data || products.error ? (
          <ResourceStatus error={products.error} label="Loading store products..." onRetry={products.reload} />
        ) : products.data.length > 0 ? (
          <div className="product-grid">
            {products.data.map((product) => {
              const isOwned = !product.isConsumable && (product.isOwned ?? ownedProductIds.has(product.id));
              const isSelected = product.id === selectedProductId;
              const hasAttempt = Boolean(checkoutCardId && attempts.storeInputs(product.id, checkoutCardId));

              return (
                <article
                  key={product.id}
                  className={`product-card${isSelected ? ' product-card-selected' : ''}`}
                  aria-current={isSelected || undefined}
                >
                  <div className="product-card-top">
                    <span className="product-badge">{product.isConsumable ? 'Consumable' : 'Permanent unlock'}</span>
                    <strong>{formatCurrency(product.priceCents, product.currency)}</strong>
                  </div>
                  <h3>{product.name}</h3>
                  {product.description ? <p>{product.description}</p> : null}
                  <div className="product-card-footer">
                    <button
                      type="button"
                      className="primary-button"
                      onClick={() => void handlePurchase(product)}
                      disabled={!checkoutAvailable || isOwned || purchasingId !== null || (!product.stripeProductId && !hasAttempt)}
                    >
                      {isOwned
                        ? 'Owned'
                        : purchasingId === product.id
                          ? 'Processing...'
                          : product.stripeProductId
                            ? 'Buy now'
                            : hasAttempt ? 'Continue payment' : 'Not available on the web'}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <EmptyState title="Nothing for sale yet" description="Please check back later." />
        )}
      </SectionCard>
    </div>
  );
}
