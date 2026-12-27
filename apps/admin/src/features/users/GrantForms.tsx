import { useState, type PropsWithChildren } from 'react';
import type { Product, SubscriptionPlan } from '../../api/types';
import { MfaCodeField } from '../../components/AdminMfa';
import type { FeedbackMessage } from '../../components/Feedback';
import { Field } from '../../components/Field';
import { SectionCard } from '../../components/SectionCard';
import { formatMoney } from '../../utils/format';
import { parseRequiredInteger } from '../../utils/number';
import { useGrant } from './useGrant';

const MAX_SUBSCRIPTION_GRANT_HOURS = 24 * 365;
const MAX_PURCHASE_QUANTITY = 100;

export type GrantFormProps = {
  userPath: string;
  onGranted: (message: string) => Promise<void>;
  onFeedback: (message: FeedbackMessage | null) => void;
};

export function GrantSubscriptionForm({ userPath, plans, onGranted, onFeedback }: GrantFormProps & { plans: SubscriptionPlan[] }) {
  const [planId, setPlanId] = useState(plans[0]?.id ?? '');
  const [hours, setHours] = useState('24');
  const selectedPlan = plans.find((plan) => plan.id === planId);
  const grant = useGrant({
    path: `${userPath}/subscriptions`,
    successMessage: 'Subscription updated.',
    fallbackError: 'Unable to update subscription',
    onGranted,
    onFeedback,
  });

  return (
    <GrantCard
      title="Grant Subscription"
      description="Create or extend the selected plan by a number of hours."
      submitLabel={grant.isGranting ? 'Applying...' : 'Apply subscription'}
      grant={grant}
      isDisabled={!selectedPlan}
      readGrant={() => ({ planId, hours: parseRequiredInteger(hours, 'Hours to add', 1, MAX_SUBSCRIPTION_GRANT_HOURS) })}
      help={selectedPlan ? `Selected plan: ${selectedPlan.name}` : 'There is no plan to grant. Create one first.'}
    >
      <Field label="Plan">
        <select value={planId} onChange={(event) => setPlanId(event.target.value)}>
          {plans.map((plan) => (
            <option key={plan.id} value={plan.id}>
              {plan.name} ({formatMoney(plan.priceCents, plan.currency)}/{plan.interval.toLowerCase()})
            </option>
          ))}
        </select>
      </Field>
      <Field label="Hours to add">
        <input type="number" min="1" max={MAX_SUBSCRIPTION_GRANT_HOURS} value={hours} onChange={(event) => setHours(event.target.value)} />
      </Field>
    </GrantCard>
  );
}

export function GrantPurchaseForm({ userPath, products, onGranted, onFeedback }: GrantFormProps & { products: Product[] }) {
  const grantable = products.filter((product) => product.isGrantable !== false);
  const [productId, setProductId] = useState(grantable[0]?.id ?? '');
  const [quantity, setQuantity] = useState('1');
  const selectedProduct = grantable.find((product) => product.id === productId);
  const grant = useGrant({
    path: `${userPath}/purchases`,
    successMessage: 'Purchase granted.',
    fallbackError: 'Unable to grant purchase',
    onGranted,
    onFeedback,
  });

  return (
    <GrantCard
      title="Grant Purchase"
      description="Create one or more successful purchase records for the selected product."
      submitLabel={grant.isGranting ? 'Granting...' : 'Grant purchase'}
      grant={grant}
      isDisabled={!selectedProduct}
      readGrant={() => ({ productId, quantity: parseRequiredInteger(quantity, 'Quantity', 1, MAX_PURCHASE_QUANTITY) })}
      help={
        selectedProduct
          ? `Selected product: ${selectedProduct.name} • Value ${selectedProduct.value}`
          : 'There is no product to grant. Create one first.'
      }
    >
      <Field label="Product">
        <select value={productId} onChange={(event) => setProductId(event.target.value)}>
          {grantable.map((product) => (
            <option key={product.id} value={product.id}>
              {product.name} ({formatMoney(product.priceCents, product.currency)})
            </option>
          ))}
        </select>
      </Field>
      <Field label="Quantity">
        <input type="number" min="1" max={MAX_PURCHASE_QUANTITY} value={quantity} onChange={(event) => setQuantity(event.target.value)} />
      </Field>
    </GrantCard>
  );
}

type GrantCardProps = PropsWithChildren<{
  title: string;
  description: string;
  submitLabel: string;
  help: string;
  isDisabled: boolean;
  grant: ReturnType<typeof useGrant>;
  readGrant: () => Record<string, unknown>;
}>;

function GrantCard({ title, description, submitLabel, help, isDisabled, grant, readGrant, children }: GrantCardProps) {
  return (
    <SectionCard title={title} description={description}>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void grant.submit(readGrant);
        }}
      >
        <fieldset className="form-fields" disabled={grant.isGranting}>
          <div className="form-grid">
            {children}
            <MfaCodeField value={grant.mfaCode} onChange={grant.setMfaCode} />
          </div>
          <div className="helper-text">{help}</div>
          <div className="card-actions">
            <button type="submit" className="button button--primary" disabled={isDisabled}>
              {submitLabel}
            </button>
            <button type="button" className="button" disabled={isDisabled} onClick={() => grant.startNew(readGrant)}>
              Start a new grant
            </button>
          </div>
        </fieldset>
      </form>
    </SectionCard>
  );
}
