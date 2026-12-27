import type { ReactNode } from 'react';
import { usePermissions } from '../../app/usePermissions';
import { MfaCodeField, MfaEnrollmentHelp } from '../../components/AdminMfa';
import { Field } from '../../components/Field';
import { SectionCard } from '../../components/SectionCard';
import type { CatalogEditor } from './useCatalogEditor';

type CatalogEditorCardProps = {
  editor: CatalogEditor;
  /** What the entries are called in running text. */
  noun: { singular: string; plural: string };
  description: string;
  priceHelp: string;
  /** Fields that only this kind of entry has. */
  children: ReactNode;
};

/** The form for plans or products, or the reason why this admin cannot use it. */
export function CatalogEditorCard({ editor, noun, description, priceHelp, children }: CatalogEditorCardProps) {
  const permissions = usePermissions();
  const { form, isEditing, isSaving, updateForm } = editor;

  if (permissions.needsMfaEnrollment) {
    return (
      <SectionCard title="Admin MFA Required" description="Catalog changes affect billing and require an enrolled authenticator.">
        <MfaEnrollmentHelp action={`creating or editing ${noun.plural}`} />
      </SectionCard>
    );
  }

  if (!permissions.canManageBilling) {
    return (
      <SectionCard title="Read only" description={`Creating or editing ${noun.plural} requires a billing or super admin role.`}>
        <div className="helper-text">You can view the {noun.plural}, but cannot change them with your current admin role.</div>
      </SectionCard>
    );
  }

  return (
    <SectionCard title={`${isEditing ? 'Edit' : 'Create'} ${noun.singular}`} description={description}>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void editor.save();
        }}
      >
        {/* Disabled while saving, because the form is reset afterwards. */}
        <fieldset className="form-fields" disabled={isSaving}>
          <div className="form-grid">
            <Field label="Name">
              <input value={form.name} onChange={(event) => updateForm({ name: event.target.value })} />
            </Field>
            <Field label="Currency">
              <input value={form.currency} onChange={(event) => updateForm({ currency: event.target.value.toUpperCase() })} />
            </Field>
            <Field label="Price (smallest currency unit)">
              <input type="number" min="0" value={form.priceCents} onChange={(event) => updateForm({ priceCents: event.target.value })} />
            </Field>
            <Field label="Description" isWide>
              <textarea value={form.description} onChange={(event) => updateForm({ description: event.target.value })} rows={3} />
            </Field>
            {children}
            <Field label="Apple Product ID">
              <input value={form.appleProductId} onChange={(event) => updateForm({ appleProductId: event.target.value })} />
            </Field>
            <Field label="Google Product ID">
              <input value={form.googleProductId} onChange={(event) => updateForm({ googleProductId: event.target.value })} />
            </Field>
            <div className="helper-text">{priceHelp}</div>
            <MfaCodeField value={form.mfaCode} onChange={(mfaCode) => updateForm({ mfaCode })} />
          </div>

          <div className="card-actions">
            <button type="submit" className="button button--primary">
              {isSaving ? 'Saving...' : isEditing ? 'Save changes' : `Create ${noun.singular}`}
            </button>
            {isEditing ? (
              <button type="button" className="button button--ghost" onClick={editor.cancelEdit}>
                Cancel edit
              </button>
            ) : null}
          </div>
        </fieldset>
      </form>
    </SectionCard>
  );
}
