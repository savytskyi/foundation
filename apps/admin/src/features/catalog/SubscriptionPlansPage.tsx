import type { SubscriptionPlan } from '../../api/types';
import { usePermissions } from '../../app/usePermissions';
import { DataTable } from '../../components/DataTable';
import { Feedback } from '../../components/Feedback';
import { Field } from '../../components/Field';
import { LoadError } from '../../components/LoadError';
import { PageHeader } from '../../components/PageHeader';
import { SectionCard } from '../../components/SectionCard';
import { parseCatalogFields } from '../../utils/catalogForm';
import { formatMaybe, formatMoney } from '../../utils/format';
import { CatalogEditorCard } from './CatalogEditorCard';
import { useCatalogEditor, type CatalogDefinition, type CatalogForm } from './useCatalogEditor';

type PlanForm = CatalogForm & {
  interval: SubscriptionPlan['interval'];
  stripePriceId: string;
};

const planCatalog: CatalogDefinition<SubscriptionPlan, PlanForm> = {
  path: '/api/admin/subscription-plans',
  singular: 'subscription plan',
  plural: 'subscription plans',
  emptyForm: {
    name: '',
    description: '',
    priceCents: '0',
    currency: 'USD',
    interval: 'MONTH',
    stripePriceId: '',
    appleProductId: '',
    googleProductId: '',
    mfaCode: '',
  },
  toForm: (plan) => ({
    name: plan.name,
    description: plan.description ?? '',
    priceCents: String(plan.priceCents),
    currency: plan.currency,
    interval: plan.interval,
    stripePriceId: plan.stripePriceId ?? '',
    appleProductId: plan.appleProductId ?? '',
    googleProductId: plan.googleProductId ?? '',
    mfaCode: '',
  }),
  toPayload: (form) => ({
    ...parseCatalogFields(form),
    interval: form.interval,
    stripePriceId: form.stripePriceId || null,
  }),
};

export function SubscriptionPlansPage() {
  const editor = useCatalogEditor(planCatalog);
  const { canManageBilling } = usePermissions();
  const { form, isLoading, items, updateForm } = editor;

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Catalog"
        title="Subscription Plans"
        description="Manage the plan definitions that power Stripe and the mobile stores."
      />

      <Feedback message={editor.feedback} onDismiss={editor.dismissFeedback} />
      {editor.loadError ? <LoadError message={editor.loadError} onRetry={editor.reload} /> : null}

      <div className="two-column-grid">
        <CatalogEditorCard
          editor={editor}
          noun={{ singular: 'plan', plural: 'plans' }}
          description="Keep pricing and provider IDs editable from a single place."
          priceHelp="Enter the price in the smallest unit: 999 is $9.99 in USD, but ¥999 in JPY. Stripe checks the amount, currency, and interval. Create a replacement plan when changing terms for future Stripe subscribers."
        >
          <Field label="Interval">
            <select value={form.interval} onChange={(event) => updateForm({ interval: event.target.value as PlanForm['interval'] })}>
              <option value="MONTH">MONTH</option>
              <option value="YEAR">YEAR</option>
            </select>
          </Field>
          <Field label="Stripe Price ID" isWide>
            <input value={form.stripePriceId} onChange={(event) => updateForm({ stripePriceId: event.target.value })} />
          </Field>
        </CatalogEditorCard>

        <SectionCard title="Current plans" description="What users can subscribe to.">
          <DataTable
            label="Current plans"
            columns={['Name', 'Price', 'Provider IDs', 'Actions']}
            message={
              isLoading
                ? 'Loading plans...'
                : !editor.hasLoaded
                  ? 'The plans could not be loaded.'
                  : items.length === 0
                    ? 'No plans yet.'
                    : null
            }
          >
            {items.map((plan) => (
              <tr key={plan.id}>
                <td>
                  {plan.name}
                  <div className="table__meta">{formatMaybe(plan.description)}</div>
                </td>
                <td>
                  {formatMoney(plan.priceCents, plan.currency)}
                  <div className="table__meta">/{plan.interval.toLowerCase()}</div>
                </td>
                <td>
                  <div className="table__meta">Stripe: {formatMaybe(plan.stripePriceId)}</div>
                  <div className="table__meta">Apple: {formatMaybe(plan.appleProductId)}</div>
                  <div className="table__meta">Google: {formatMaybe(plan.googleProductId)}</div>
                </td>
                <td>
                  {canManageBilling ? (
                    <button type="button" className="button button--ghost" aria-label={`Edit ${plan.name}`} disabled={editor.isSaving} onClick={() => editor.edit(plan)}>
                      Edit
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
          </DataTable>
        </SectionCard>
      </div>
    </div>
  );
}
