import { useState, type FormEvent } from 'react';
import { updateProfileDetails, uploadProfilePhoto } from '../../api/profile';
import { describeError } from '../../api/http';
import { Notice, PageHeader, SectionCard } from '../../components/ui';
import { useAuth } from '../../session/AuthProvider';
import { formatCalendarDate } from '../../utils/format';

// Keep in step with the backend's profile photo validation.
const PHOTO_TYPES = ['image/jpeg', 'image/png'];
const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
const MAX_PHOTO_SIDE = 2048;

type PendingPhoto = {
  fileName: string;
  dataUrl: string;
};

function formatBirthdateInput(value: string | null) {
  if (!value) {
    return '';
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '';
  }

  return date.toISOString().slice(0, 10);
}

function readFileAsDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Unable to read the selected image.'));
    reader.readAsDataURL(file);
  });
}

async function isPhotoTooLarge(file: File) {
  if (typeof createImageBitmap !== 'function') {
    return false; // The server still checks.
  }

  const image = await createImageBitmap(file);
  const isTooLarge = image.width > MAX_PHOTO_SIDE || image.height > MAX_PHOTO_SIDE;
  image.close();
  return isTooLarge;
}

export function ProfilePage() {
  const { user, apiFetch, refreshProfile } = useAuth();
  // Only what was edited. Everything else follows the account, also when it changes in another tab.
  const [edits, setEdits] = useState<{ name?: string; bio?: string; birthdate?: string }>({});
  const name = edits.name ?? user?.name ?? '';
  const bio = edits.bio ?? user?.bio ?? '';
  const birthdate = edits.birthdate ?? formatBirthdateInput(user?.birthdate ?? null);
  const [pendingPhoto, setPendingPhoto] = useState<PendingPhoto | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const previewImage = pendingPhoto?.dataUrl ?? user?.profilePhotoUrl ?? '';

  async function handlePhotoChange(file: File | null) {
    setErrorMessage(null);
    setSuccessMessage(null);

    if (!file) {
      setPendingPhoto(null);
      return;
    }

    if (!PHOTO_TYPES.includes(file.type)) {
      setErrorMessage('Profile photos must be JPEG or PNG images.');
      return;
    }

    if (file.size > MAX_PHOTO_BYTES) {
      setErrorMessage('Profile photos must be 2 MB or smaller.');
      return;
    }

    try {
      if (await isPhotoTooLarge(file)) {
        setErrorMessage('Profile photos must be 2048 x 2048 pixels or smaller.');
        return;
      }

      const dataUrl = await readFileAsDataUrl(file);
      setPendingPhoto({ fileName: file.name, dataUrl });
    } catch {
      setErrorMessage('Unable to read the selected image.');
    }
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (!name.trim()) {
      setErrorMessage('Your profile needs a name.');
      return;
    }

    setIsSaving(true);

    try {
      if (pendingPhoto) {
        await uploadProfilePhoto(apiFetch, pendingPhoto.dataUrl);
        setPendingPhoto(null); // Saved, even if the details below are refused.
      }

      await updateProfileDetails(apiFetch, {
        name: name.trim(),
        bio: bio.trim(),
        birthdate: birthdate || null,
      });

      if (await refreshProfile()) {
        setEdits({});
      }
      setSuccessMessage('Profile updated successfully.');
    } catch (error) {
      setErrorMessage(describeError(error, 'Unable to save your profile changes.'));
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Profile"
        title="Your profile"
      />

      {errorMessage ? <Notice tone="danger">{errorMessage}</Notice> : null}
      {successMessage ? <Notice tone="success">{successMessage}</Notice> : null}

      <div className="two-column-grid">
        <SectionCard title="Profile details">
          <form className="form-stack" onSubmit={(event) => void handleSave(event)}>
            <label className="field">
              <span>Full name</span>
              <input value={name} maxLength={100} onChange={(event) => setEdits({ ...edits, name: event.target.value })} placeholder="Jane Developer" />
            </label>

            <label className="field">
              <span>Bio</span>
              <textarea value={bio} maxLength={500} onChange={(event) => setEdits({ ...edits, bio: event.target.value })} rows={4} placeholder="Tell users a little about yourself." />
            </label>

            <label className="field">
              <span>Birthdate</span>
              <input type="date" max={new Date().toISOString().slice(0, 10)} value={birthdate} onChange={(event) => setEdits({ ...edits, birthdate: event.target.value })} />
            </label>

            <button type="submit" className="primary-button" disabled={isSaving}>
              {isSaving ? 'Saving changes...' : 'Save profile'}
            </button>
          </form>
        </SectionCard>

        <SectionCard title="Photo and account info">
          <div className="profile-preview">
            {previewImage ? (
              <img src={previewImage} alt="Profile preview" className="profile-avatar-preview" />
            ) : (
              <div className="profile-avatar-fallback">{user?.name?.slice(0, 1).toUpperCase() ?? '?'}</div>
            )}

            <div className="detail-list">
              <div className="detail-row"><span>Email</span><strong>{user?.email ?? 'Not linked'}</strong></div>
              <div className="detail-row"><span>Phone</span><strong>{user?.phoneNumber ?? 'Not linked'}</strong></div>
              <div className="detail-row"><span>Email verified</span><strong>{user?.emailVerified ? 'Yes' : 'No'}</strong></div>
              <div className="detail-row"><span>Birthdate</span><strong>{formatCalendarDate(user?.birthdate)}</strong></div>
            </div>
          </div>

          <label className="field">
            <span>Upload a new image</span>
            <input type="file" accept="image/jpeg,image/png" onChange={(event) => void handlePhotoChange(event.target.files?.[0] ?? null)} />
          </label>

          <p className="helper-copy">JPEG or PNG, up to 2 MB and 2048 x 2048 pixels.</p>
          {pendingPhoto ? <p className="helper-copy">Ready to upload: {pendingPhoto.fileName}</p> : null}
        </SectionCard>
      </div>
    </div>
  );
}
