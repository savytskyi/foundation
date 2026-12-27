import type { Product } from '../../api/types';
import { getAdminProducts } from '../../api/catalog';
import { usePermissions } from '../../app/usePermissions';
import { DataTable } from '../../components/DataTable';
import { Feedback } from '../../components/Feedback';
import { Field } from '../../components/Field';
import { LoadError } from '../../components/LoadError';
import { PageHeader } from '../../components/PageHeader';
import { SectionCard } from '../../components/SectionCard';
import { parseCatalogFields, parseCatalogInteger } from '../../utils/catalogForm';
import { formatMaybe, formatMoney, stringifyMetadata } from '../../utils/format';
import { CatalogEditorCard } from './CatalogEditorCard';
import { useCatalogEditor, type CatalogDefinition, type CatalogForm } from './useCatalogEditor';

type ProductForm = CatalogForm & {
  isConsumable: boolean;
  value: string;
  purchaseEffect: 'draft' | 'credits' | 'premium_pack' | 'feature' | 'legacy';
  effectKey: string;
  metadata: string;
  stripeProductId: string;
};

function parseMetadata(value: string): Record<string, unknown> | null {
  if (!value.trim()) return null;
  let metadata: unknown;
  try {
    metadata = JSON.parse(value);
  } catch {
    throw new Error('Metadata must be valid JSON.');
  }
  if (typeof metadata !== 'object' || metadata === null || Array.isArray(metadata)) {
    throw new Error('Metadata must be a JSON object.');
  }
  return metadata as Record<string, unknown>;
}

function effectOf(product: Product): { kind?: ProductForm['purchaseEffect']; key?: string } {
  const effect = product.metadata?.purchaseEffect;
  if (effect && typeof effect === 'object') return effect as { kind?: ProductForm['purchaseEffect']; key?: string };
  return {};
}

const productCatalog: CatalogDefinition<Product, ProductForm> = {
  path: '/api/admin/products',
  loadItems: getAdminProducts,
  singular: 'product',
  plural: 'products',
  patchFields: { purchaseEffect: ['purchaseEffect', 'isConsumable'], effectKey: ['purchaseEffect'] },
  emptyForm: {
    name: '',
    description: '',
    priceCents: '0',
    currency: 'USD',
    isConsumable: true,
    value: '0',
    purchaseEffect: 'draft',
    effectKey: '',
    metadata: '',
    stripeProductId: '',
    appleProductId: '',
    googleProductId: '',
    mfaCode: '',
  },
  toForm: (product) => ({
    name: product.name,
    description: product.description ?? '',
    priceCents: String(product.priceCents),
    currency: product.currency,
    isConsumable: product.isConsumable,
    value: String(product.value),
    purchaseEffect: effectOf(product).kind
      ?? ((product.isGrantable ?? Boolean(product.stripeProductId || product.appleProductId || product.googleProductId)) ? 'legacy' : 'draft'),
    effectKey: effectOf(product).key ?? '',
    metadata: stringifyMetadata(product.metadata),
    stripeProductId: product.stripeProductId ?? '',
    appleProductId: product.appleProductId ?? '',
    googleProductId: product.googleProductId ?? '',
    mfaCode: '',
  }),
  toPayload: (form) => {
    const kind = form.purchaseEffect;
    const value = parseCatalogInteger(form.value, 'Value');
    const metadata = parseMetadata(form.metadata);
    const key = form.effectKey.trim();
    if (kind === 'credits' && value <= 0) throw new Error('Enter a credit quantity greater than zero.');
    if (kind === 'feature' && !/^[a-z][a-z0-9_-]{0,63}$/.test(key)) throw new Error('Enter a feature key such as report_exports.');
    if (kind === 'draft' && [form.stripeProductId, form.appleProductId, form.googleProductId].some((id) => id.trim())) {
      throw new Error('Choose a purchase effect before adding a payment provider.');
    }
    return {
      ...parseCatalogFields(form),
      isConsumable: kind === 'credits' || (['legacy', 'draft'].includes(kind) && form.isConsumable),
      value,
      ...(metadata !== null ? { metadata } : {}),
      ...(kind === 'legacy' ? {} : { purchaseEffect: kind === 'draft' ? null : { kind, ...(kind === 'feature' && { key }) } }),
      stripeProductId: form.stripeProductId || null,
    };
  },
};

export function ProductsPage() {
  const editor = useCatalogEditor(productCatalog);
  const { canManageBilling } = usePermissions();
  const { form, isLoading, items, updateForm } = editor;

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Catalog"
        title="Products"
        description="Manage one-time purchase definitions, including provider IDs and metadata."
      />

      <Feedback message={editor.feedback} onDismiss={editor.dismissFeedback} />
      {editor.loadError ? <LoadError message={editor.loadError} onRetry={editor.reload} /> : null}

      <div className="two-column-grid">
        <CatalogEditorCard
          editor={editor}
          noun={{ singular: 'product', plural: 'products' }}
          description="Choose the benefit a purchase grants. Drafts have no payment provider or grant."
          priceHelp="Enter the price in the smallest unit: 999 is $9.99 in USD, but ¥999 in JPY. Card payments charge this amount. App Store and Google Play prices are set in those stores."
        >
          <Field label="Value">
            <input type="number" min="0" value={form.value} onChange={(event) => updateForm({ value: event.target.value })} />
          </Field>
          <Field label="Purchase effect">
            <select value={form.purchaseEffect} onChange={(event) => updateForm({
              purchaseEffect: event.target.value as ProductForm['purchaseEffect'],
            })}>
              <option value="draft">Draft</option>
              {form.purchaseEffect === 'legacy' ? <option value="legacy">Existing legacy effect</option> : null}
              <option value="credits">Credits</option>
              <option value="premium_pack">Premium pack</option>
              <option value="feature">Permanent feature unlock</option>
            </select>
          </Field>
          {form.purchaseEffect === 'feature' ? (
            <Field label="Feature key">
              <input value={form.effectKey} onChange={(event) => updateForm({ effectKey: event.target.value })} />
            </Field>
          ) : null}
          <Field label="Metadata JSON" isWide>
            <textarea value={form.metadata} rows={3}
              onChange={(event) => updateForm({ metadata: event.target.value })} />
          </Field>
          <Field label="Stripe Product ID" isWide>
            <input value={form.stripeProductId} onChange={(event) => updateForm({ stripeProductId: event.target.value })} />
          </Field>
        </CatalogEditorCard>

        <SectionCard title="Current products" description="What users can buy once.">
          <DataTable
            label="Current products"
            columns={['Name', 'Price', 'Metadata', 'Actions']}
            message={
              isLoading
                ? 'Loading products...'
                : !editor.hasLoaded
                  ? 'The products could not be loaded.'
                  : items.length === 0
                    ? 'No products yet.'
                    : null
            }
          >
            {items.map((product) => (
              <tr key={product.id}>
                <td>
                  {product.name}
                  <div className="table__meta">{formatMaybe(product.description)}</div>
                  <div className="table__meta">{product.isGrantable === false ? 'Draft' : product.isConsumable ? 'Consumable' : 'Non-consumable'}</div>
                </td>
                <td>
                  {formatMoney(product.priceCents, product.currency)}
                  <div className="table__meta">Value: {product.value}</div>
                </td>
                <td>
                  <div className="metadata-preview">{stringifyMetadata(product.metadata) || 'No metadata'}</div>
                </td>
                <td>
                  {canManageBilling ? (
                    <button type="button" className="button button--ghost" aria-label={`Edit ${product.name}`} disabled={editor.isSaving} onClick={() => editor.edit(product)}>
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
