import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { User } from '../../api/types';
import { ProfilePage } from './ProfilePage';

const baseUser: Partial<User> = {
  name: 'Jane Developer',
  bio: 'Builder',
  birthdate: '2024-01-01T00:00:00.000Z',
  profilePhotoUrl: null,
  email: 'jane@example.com',
  phoneNumber: '+15551234567',
  emailVerified: true,
};

const mockAuth = {
  user: { ...baseUser },
  apiFetch: vi.fn(),
  refreshProfile: vi.fn().mockResolvedValue(undefined),
};

const updateProfileDetailsMock = vi.fn();
const uploadProfilePhotoMock = vi.fn();

vi.mock('../../session/AuthProvider', () => ({ useAuth: () => mockAuth }));
vi.mock('../../api/profile', () => ({
  updateProfileDetails: (...args: unknown[]) => updateProfileDetailsMock(...args),
  uploadProfilePhoto: (...args: unknown[]) => uploadProfilePhotoMock(...args),
}));

class FileReaderSuccessMock {
  result: string | null = 'data:image/png;base64,encoded';
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  readAsDataURL() {
    this.onload?.();
  }
}

class FileReaderErrorMock {
  result: string | null = null;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  readAsDataURL() {
    this.onerror?.();
  }
}

class FileReaderBlankResultMock {
  result: string | null = null;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  readAsDataURL() {
    this.onload?.();
  }
}

class FileReaderThrowsMock {
  constructor() {
    throw 'reader unavailable';
  }
}

function renderPage() {
  return render(<ProfilePage />);
}

function createImageFile(name = 'photo.png') {
  return new File(['image'], name, { type: 'image/png' });
}

function createOversizedImageFile() {
  const file = createImageFile('too-large.png');
  Object.defineProperty(file, 'size', {
    configurable: true,
    value: 2 * 1024 * 1024 + 1,
  });
  return file;
}

describe('ProfilePage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.user = { ...baseUser };
    vi.stubGlobal('FileReader', FileReaderSuccessMock);
    updateProfileDetailsMock.mockResolvedValue({});
    uploadProfilePhotoMock.mockResolvedValue({});
  });

  test('renders profile data and validates required fields', async () => {
    renderPage();

    expect(screen.getByDisplayValue('Jane Developer')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Builder')).toBeInTheDocument();
    expect(screen.getByDisplayValue('2024-01-01')).toBeInTheDocument();
    expect(screen.getByText('jane@example.com')).toBeInTheDocument();
    fireEvent.change(screen.getByDisplayValue('Jane Developer'), { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save profile' }));

    expect(await screen.findByText('Your profile needs a name.')).toBeInTheDocument();
    expect(updateProfileDetailsMock).not.toHaveBeenCalled();
  });

  test('normalizes invalid profile values for display', () => {
    mockAuth.user = {
      ...baseUser,
      birthdate: 'not-a-date',
      profilePhotoUrl: null,
      phoneNumber: null,
      emailVerified: false,
    };

    renderPage();

    expect(screen.getByLabelText('Birthdate')).toHaveValue('');
    expect(screen.getByText('J')).toBeInTheDocument();
    expect(screen.getByText('Not linked')).toBeInTheDocument();
    expect(screen.getByText('No')).toBeInTheDocument();
  });

  test('renders safe fallbacks when no profile data is loaded yet', () => {
    mockAuth.user = {
      ...baseUser,
      name: undefined,
      bio: null,
      birthdate: null,
      profilePhotoUrl: null,
      email: null,
      phoneNumber: null,
      emailVerified: false,
    };

    renderPage();

    expect(screen.getByLabelText('Birthdate')).toHaveValue('');
    expect(screen.getByText('?')).toBeInTheDocument();
    expect(screen.getAllByText('Not linked')).toHaveLength(2);
    expect(screen.getByText('No')).toBeInTheDocument();
  });

  test('validates photo file types, file sizes, and file reader failures', async () => {
    renderPage();

    const fileInput = screen.getByLabelText('Upload a new image');
    const badFile = new File(['oops'], 'not-image.txt', { type: 'text/plain' });
    fireEvent.change(fileInput, { target: { files: [badFile] } });
    expect(await screen.findByText('Profile photos must be JPEG or PNG images.')).toBeInTheDocument();

    fireEvent.change(fileInput, { target: { files: [createOversizedImageFile()] } });
    expect(await screen.findByText('Profile photos must be 2 MB or smaller.')).toBeInTheDocument();

    vi.stubGlobal('FileReader', FileReaderErrorMock);
    fireEvent.change(fileInput, { target: { files: [createImageFile('broken.png')] } });
    expect(await screen.findByText('Unable to read the selected image.')).toBeInTheDocument();

    vi.stubGlobal('FileReader', FileReaderThrowsMock);
    fireEvent.change(fileInput, { target: { files: [createImageFile('throws.png')] } });
    expect(await screen.findByText('Unable to read the selected image.')).toBeInTheDocument();
  });

  test('accepts image reads that complete without a data URL result', async () => {
    vi.stubGlobal('FileReader', FileReaderBlankResultMock);
    renderPage();

    fireEvent.change(screen.getByLabelText('Upload a new image'), {
      target: { files: [createImageFile('blank.png')] },
    });

    expect(await screen.findByText('Ready to upload: blank.png')).toBeInTheDocument();
  });

  test('clears pending photos and saves trimmed profile changes', async () => {
    renderPage();

    const fileInput = screen.getByLabelText('Upload a new image');
    fireEvent.change(fileInput, { target: { files: [createImageFile()] } });
    expect(await screen.findByText('Ready to upload: photo.png')).toBeInTheDocument();

    fireEvent.change(fileInput, { target: { files: [] } });
    await waitFor(() => expect(screen.queryByText('Ready to upload: photo.png')).not.toBeInTheDocument());

    fireEvent.change(fileInput, { target: { files: [createImageFile()] } });
    expect(await screen.findByText('Ready to upload: photo.png')).toBeInTheDocument();

    fireEvent.change(screen.getByDisplayValue('Jane Developer'), { target: { value: '  Jane Builder  ' } });
    fireEvent.change(screen.getByDisplayValue('Builder'), { target: { value: '  Still building  ' } });
    fireEvent.change(screen.getByLabelText('Birthdate'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save profile' }));

    await waitFor(() =>
      expect(uploadProfilePhotoMock).toHaveBeenCalledWith(mockAuth.apiFetch, 'data:image/png;base64,encoded'),
    );
    expect(updateProfileDetailsMock).toHaveBeenCalledWith(mockAuth.apiFetch, {
      name: 'Jane Builder',
      bio: 'Still building',
      birthdate: null,
    });
    expect(mockAuth.refreshProfile).toHaveBeenCalled();
    expect(await screen.findByText('Profile updated successfully.')).toBeInTheDocument();
    expect(screen.queryByText('Ready to upload: photo.png')).not.toBeInTheDocument();
  });

  test('saves profile details without uploading a photo when none is pending', async () => {
    renderPage();

    fireEvent.change(screen.getByDisplayValue('Jane Developer'), { target: { value: '  Jane Builder  ' } });
    fireEvent.change(screen.getByDisplayValue('Builder'), { target: { value: '  Still building  ' } });
    fireEvent.change(screen.getByLabelText('Birthdate'), { target: { value: '2024-02-03' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save profile' }));

    await waitFor(() =>
      expect(updateProfileDetailsMock).toHaveBeenCalledWith(mockAuth.apiFetch, {
        name: 'Jane Builder',
        bio: 'Still building',
        birthdate: '2024-02-03',
      }),
    );
    expect(uploadProfilePhotoMock).not.toHaveBeenCalled();
  });

  test('surfaces upload failures and restores the save button state', async () => {
    uploadProfilePhotoMock.mockRejectedValueOnce(new Error('Upload failed'));

    renderPage();
    fireEvent.change(screen.getByLabelText('Upload a new image'), {
      target: { files: [createImageFile()] },
    });

    expect(await screen.findByText('Ready to upload: photo.png')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save profile' }));

    expect(await screen.findByText('Upload failed')).toBeInTheDocument();
    expect(updateProfileDetailsMock).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save profile' })).toBeEnabled());
  });

  test('uses the fallback save error for non-error failures', async () => {
    updateProfileDetailsMock.mockRejectedValueOnce('nope');

    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Save profile' }));

    expect(await screen.findByText('Unable to save your profile changes.')).toBeInTheDocument();
  });

  test.each(['image/gif', 'image/webp', 'image/svg+xml'])('rejects %s photos the backend would refuse', async (type) => {
    renderPage();
    const input = screen.getByLabelText('Upload a new image');
    expect(input).toHaveAttribute('accept', 'image/jpeg,image/png');

    fireEvent.change(input, { target: { files: [new File(['x'], 'photo', { type })] } });

    expect(await screen.findByText('Profile photos must be JPEG or PNG images.')).toBeInTheDocument();
    expect(screen.queryByText(/Ready to upload/)).not.toBeInTheDocument();
  });

  test('rejects photos larger than the backend dimensions', async () => {
    const close = vi.fn();
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 2049, height: 10, close }));
    renderPage();

    fireEvent.change(screen.getByLabelText('Upload a new image'), { target: { files: [createImageFile()] } });

    expect(await screen.findByText('Profile photos must be 2048 x 2048 pixels or smaller.')).toBeInTheDocument();
    expect(close).toHaveBeenCalled();
    vi.stubGlobal('createImageBitmap', undefined);
  });

  test('rejects images that are too tall', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 10, height: 2049, close: vi.fn() }));
    renderPage();
    fireEvent.change(screen.getByLabelText('Upload a new image'), { target: { files: [createImageFile()] } });
    expect(await screen.findByText('Profile photos must be 2048 x 2048 pixels or smaller.')).toBeInTheDocument();
    vi.stubGlobal('createImageBitmap', undefined);
  });

  test('keeps unsaved edits when the account changes in another tab', () => {
    const view = renderPage();
    fireEvent.change(screen.getByLabelText('Bio'), { target: { value: 'Half-written' } });

    mockAuth.user = { ...baseUser, name: 'Renamed Elsewhere' };
    view.rerender(<ProfilePage />);

    expect(screen.getByLabelText('Bio')).toHaveValue('Half-written');
    expect(screen.getByLabelText('Full name')).toHaveValue('Renamed Elsewhere');
  });

  test('shows what the server stored after saving', async () => {
    mockAuth.refreshProfile.mockImplementationOnce(async () => {
      mockAuth.user = { ...baseUser, name: 'Jane' };
      return mockAuth.user;
    });
    renderPage();
    fireEvent.change(screen.getByLabelText('Full name'), { target: { value: '  Jane  ' } });
    fireEvent.submit(screen.getByLabelText('Full name').closest('form')!);

    expect(await screen.findByText('Profile updated successfully.')).toBeInTheDocument();
    expect(screen.getByLabelText('Full name')).toHaveValue('Jane');
  });
});
