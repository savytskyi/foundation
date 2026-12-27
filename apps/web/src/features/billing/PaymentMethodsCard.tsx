import type { PaymentMethod } from '../../api/types';
import { EmptyState, SectionCard } from '../../components/ui';

type PaymentMethodsCardProps = {
  paymentMethods: PaymentMethod[];
  /** The action that is running, if any. Everything waits for it. */
  busyKey: string | null;
  onSetDefault: (paymentMethodId: string) => Promise<void>;
  onRemove: (paymentMethodId: string) => Promise<void>;
};

export function PaymentMethodsCard({ paymentMethods, busyKey, onSetDefault, onRemove }: PaymentMethodsCardProps) {
  return (
    <SectionCard
      title="Saved payment methods"
      description="The default card is used for purchases and subscriptions."
    >
      {paymentMethods.length > 0 ? (
        <div className="stack-list">
          {paymentMethods.map((paymentMethod) => (
            <div key={paymentMethod.id} className="list-item list-item-stretch">
              <div>
                <strong>
                  {paymentMethod.brand?.toUpperCase() ?? 'Card'} ending in {paymentMethod.last4 ?? '0000'}
                </strong>
                <p>
                  Expires {paymentMethod.expMonth ?? '--'}/{paymentMethod.expYear ?? '--'}
                  {paymentMethod.isDefault ? ' • Default' : ''}
                </p>
              </div>
              <div className="inline-actions">
                {!paymentMethod.isDefault ? (
                  <button
                    type="button"
                    className="ghost-button"
                    onClick={() => void onSetDefault(paymentMethod.id)}
                    disabled={busyKey !== null}
                  >
                    {busyKey === `default:${paymentMethod.id}` ? 'Saving...' : 'Make default'}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="ghost-button danger-text"
                  onClick={() => void onRemove(paymentMethod.id)}
                  disabled={busyKey !== null}
                >
                  {busyKey === `remove:${paymentMethod.id}` ? 'Removing...' : 'Remove'}
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <EmptyState
          title="No payment methods yet"
          description="Add a card to make purchases."
        />
      )}
    </SectionCard>
  );
}
