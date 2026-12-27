import { useRequestId } from '../users/useRequestId';
import { useCallback, useState } from 'react';
import { getMutationErrorMessage, hasErrorCode } from '../../api/http';
import type { AdminJsonRequest } from '../../api/catalog';
import { useAuth } from '../../app/AuthProvider';
import { confirmDiscard, useUnsavedChanges } from '../../app/UnsavedChanges';
import { useResource } from '../../app/useResource';
import type { FeedbackMessage } from '../../components/Feedback';
import { parseMfaCode } from '../../utils/adminMfa';

/** The fields that plans and products share. */
export type CatalogForm = {
  name: string;
  description: string;
  priceCents: string;
  currency: string;
  appleProductId: string;
  googleProductId: string;
  mfaCode: string;
};

export type CatalogDefinition<Item extends { id: string }, Form extends CatalogForm> = {
  path: string;
  singular: string;
  plural: string;
  emptyForm: Form;
  loadItems?: (request: AdminJsonRequest) => Promise<Item[]>;
  toForm: (item: Item) => Form;
  /** Validates the form. The keys must be the names of the form fields. */
  toPayload: (form: Form) => Record<string, unknown>;
  patchFields?: Partial<Record<keyof Form, string[]>>;
};

/** Loads, creates and edits one kind of catalog entry. */
export function useCatalogEditor<Item extends { id: string }, Form extends CatalogForm>(
  definition: CatalogDefinition<Item, Form>,
) {
  const { path, singular, plural, emptyForm, loadItems, toForm, toPayload, patchFields } = definition;
  const { apiFetch, user } = useAuth();
  const attempt = useRequestId(user?.id, path);
  const load = useCallback(() => loadItems ? loadItems(apiFetch) : apiFetch<Item[]>(path), [apiFetch, loadItems, path]);
  const catalog = useResource(load, `Unable to load ${plural}`);
  const [editedItem, setEditedItem] = useState<Item | null>(null);
  const [form, setForm] = useState<Form>(emptyForm);
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackMessage | null>(null);

  const originalForm: Form = editedItem ? toForm(editedItem) : emptyForm;
  const changedFields = (Object.keys(form) as (keyof Form)[]).filter(
    (field) => field !== 'mfaCode' && form[field] !== originalForm[field],
  );
  const hasChanges = changedFields.length > 0;

  useUnsavedChanges(hasChanges);

  const updateForm = (changes: Partial<Form>) => setForm((current) => ({ ...current, ...changes }));

  const showForm = (item: Item | null) => {
    setEditedItem(item);
    setForm(item ? toForm(item) : emptyForm);
  };

  const edit = (item: Item) => {
    if (!hasChanges || confirmDiscard()) {
      showForm(item);
    }
  };

  const save = async () => {
    setFeedback(null);

    if (editedItem && !hasChanges) {
      setFeedback({ tone: 'success', text: 'No changes to save.' });
      return;
    }

    setIsSaving(true);
    let creation: { payload: Record<string, unknown>; requestId: string } | undefined;

    try {
      const payload = toPayload(form);
      const mfaCode = parseMfaCode(form.mfaCode);

      if (editedItem) {
        // Only what was edited: the other fields may be outdated, and sending them
        // would undo a change that another admin made in the meantime.
        const fields = changedFields.flatMap((field) => patchFields?.[field] ?? [String(field)]);
        const changes = Object.fromEntries(fields.filter((field) => field in payload)
          .map((field) => [field, payload[field]]));

        await apiFetch(`${path}/${encodeURIComponent(editedItem.id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ ...changes, mfaCode }),
        });
      } else {
        const requestId = attempt.get(payload);
        creation = { payload, requestId };
        await apiFetch(path, {
          method: 'POST',
          body: JSON.stringify({ ...payload, mfaCode, requestId }),
        });
        attempt.finish(payload, requestId);
      }

      const label = `${singular[0].toUpperCase()}${singular.slice(1)}`;
      setFeedback({ tone: 'success', text: `${label} ${editedItem ? 'updated' : 'created'}.` });
      showForm(null);
      catalog.reload();
    } catch (error) {
      if (creation && hasErrorCode(error, 'REQUEST_ENDED')) attempt.finish(creation.payload, creation.requestId);
      if (hasErrorCode(error, 'ADMIN_MFA_INVALID_CODE')) {
        setForm((current) => ({ ...current, mfaCode: '' }));
      }

      setFeedback({ tone: 'error', text: getMutationErrorMessage(error, `Unable to save ${singular}`) });
    } finally {
      setIsSaving(false);
    }
  };

  return {
    items: catalog.data ?? [],
    isLoading: catalog.isLoading,
    /** False only if the catalog has never been loaded: an empty list is then not an empty catalog. */
    hasLoaded: catalog.data !== null,
    loadError: catalog.error,
    reload: catalog.reload,
    form,
    updateForm,
    isEditing: editedItem !== null,
    isSaving,
    edit,
    cancelEdit: () => showForm(null),
    save,
    feedback,
    dismissFeedback: () => setFeedback(null),
  };
}

export type CatalogEditor = Omit<ReturnType<typeof useCatalogEditor<{ id: string }, CatalogForm>>, 'items' | 'edit' | 'updateForm'> & {
  updateForm: (changes: Partial<CatalogForm>) => void;
};
