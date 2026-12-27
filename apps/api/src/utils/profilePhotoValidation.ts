import { BadRequestError } from '../lib/errors';

const MAX_PROFILE_PHOTO_BYTES = 2 * 1024 * 1024;
const MAX_PROFILE_PHOTO_WIDTH = 2048;
const MAX_PROFILE_PHOTO_HEIGHT = 2048;

export type ProfilePhotoContentType = 'image/jpeg' | 'image/png';
export type ProfilePhotoExtension = 'jpg' | 'png';

interface ImageMetadata {
  contentType: ProfilePhotoContentType;
  extension: ProfilePhotoExtension;
  width: number;
  height: number;
}

export interface ValidatedProfilePhoto {
  buffer: Buffer;
  contentType: ProfilePhotoContentType;
  extension: ProfilePhotoExtension;
}

const base64Pattern = /^[A-Za-z0-9+/]+={0,2}$/;

function normalizeDeclaredContentType(contentType: string): ProfilePhotoContentType | null {
  const normalized = contentType.toLowerCase();

  if (normalized === 'image/jpeg' || normalized === 'image/jpg') {
    return 'image/jpeg';
  }

  if (normalized === 'image/png') {
    return 'image/png';
  }

  return null;
}

function decodeBase64Image(imageBase64: string): {
  buffer: Buffer;
  declaredContentType?: ProfilePhotoContentType;
} {
  const trimmedImage = imageBase64.trim();
  let base64Data = trimmedImage;
  let declaredContentType: ProfilePhotoContentType | undefined;

  if (trimmedImage.startsWith('data:')) {
    const dataUrlMatch = /^data:([^;,]+);base64,(.+)$/i.exec(trimmedImage);

    if (!dataUrlMatch) {
      throw new BadRequestError('Invalid image data URL');
    }

    const contentType = normalizeDeclaredContentType(dataUrlMatch[1]);
    if (!contentType) {
      throw new BadRequestError('Unsupported image type. Use JPEG or PNG.');
    }

    declaredContentType = contentType;
    base64Data = dataUrlMatch[2];
  }

  if (
    !base64Data ||
    !base64Pattern.test(base64Data) ||
    (base64Data.includes('=') && !/=+$/.test(base64Data)) ||
    base64Data.length % 4 === 1
  ) {
    throw new BadRequestError('Invalid image data');
  }

  const paddingLength = base64Data.endsWith('==') ? 2 : base64Data.endsWith('=') ? 1 : 0;
  const estimatedBytes = Math.floor((base64Data.length * 3) / 4) - paddingLength;

  if (estimatedBytes > MAX_PROFILE_PHOTO_BYTES) {
    throw new BadRequestError('Profile photo must be 2 MB or smaller');
  }

  const paddedBase64 = base64Data.padEnd(Math.ceil(base64Data.length / 4) * 4, '=');
  const buffer = Buffer.from(paddedBase64, 'base64');
  const canonicalBase64 = buffer.toString('base64').replace(/=+$/, '');
  const normalizedBase64 = base64Data.replace(/=+$/, '');

  if (!buffer.length || canonicalBase64 !== normalizedBase64) {
    throw new BadRequestError('Invalid image data');
  }

  return { buffer, declaredContentType };
}

function isJpegSofMarker(marker: number): boolean {
  return (
    (marker >= 0xc0 && marker <= 0xc3) ||
    (marker >= 0xc5 && marker <= 0xc7) ||
    (marker >= 0xc9 && marker <= 0xcb) ||
    (marker >= 0xcd && marker <= 0xcf)
  );
}

function readJpegMetadata(buffer: Buffer): ImageMetadata | null {
  if (
    buffer.length < 4 ||
    buffer[0] !== 0xff ||
    buffer[1] !== 0xd8 ||
    buffer[buffer.length - 2] !== 0xff ||
    buffer[buffer.length - 1] !== 0xd9
  ) {
    return null;
  }

  let offset = 2;
  let metadata: ImageMetadata | null = null;

  while (offset < buffer.length) {
    if (buffer[offset] !== 0xff) {
      return null;
    }

    while (offset < buffer.length && buffer[offset] === 0xff) {
      offset += 1;
    }

    const marker = buffer[offset];
    offset += 1;

    if (marker === 0xd9) {
      return null;
    }

    if (marker === 0xda) {
      return metadata;
    }

    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      continue;
    }

    const segmentLength = buffer.readUInt16BE(offset);
    if (segmentLength < 2 || offset + segmentLength > buffer.length) {
      return null;
    }

    if (isJpegSofMarker(marker)) {
      if (segmentLength < 7) {
        return null;
      }

      metadata = {
        contentType: 'image/jpeg',
        extension: 'jpg',
        height: buffer.readUInt16BE(offset + 3),
        width: buffer.readUInt16BE(offset + 5),
      };
    }

    offset += segmentLength;
  }

  return null;
}

function readPngMetadata(buffer: Buffer): ImageMetadata | null {
  const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  if (buffer.length < 33 || !buffer.subarray(0, 8).equals(pngSignature)) {
    return null;
  }

  let offset = 8;
  let metadata: ImageMetadata | null = null;
  let hasImageData = false;

  while (offset + 12 <= buffer.length) {
    const chunkLength = buffer.readUInt32BE(offset);
    const chunkType = buffer.toString('ascii', offset + 4, offset + 8);
    const nextOffset = offset + 12 + chunkLength;

    if (nextOffset > buffer.length) {
      return null;
    }

    if (!metadata && chunkType !== 'IHDR') {
      return null;
    }

    if (chunkType === 'IHDR') {
      if (metadata || chunkLength !== 13) {
        return null;
      }

      metadata = {
        contentType: 'image/png',
        extension: 'png',
        width: buffer.readUInt32BE(offset + 8),
        height: buffer.readUInt32BE(offset + 12),
      };
    }

    if (chunkType === 'IDAT' && chunkLength > 0) {
      hasImageData = true;
    }

    if (chunkType === 'IEND') {
      return chunkLength === 0 && hasImageData && nextOffset === buffer.length ? metadata : null;
    }

    offset = nextOffset;
  }

  return null;
}

function readImageMetadata(buffer: Buffer): ImageMetadata | null {
  return readJpegMetadata(buffer) ?? readPngMetadata(buffer);
}

export function validateProfilePhotoBase64(imageBase64: unknown): ValidatedProfilePhoto {
  if (typeof imageBase64 !== 'string' || imageBase64.trim().length === 0) {
    throw new BadRequestError('No image provided');
  }

  const { buffer, declaredContentType } = decodeBase64Image(imageBase64);
  const metadata = readImageMetadata(buffer);

  if (!metadata) {
    throw new BadRequestError('Unsupported image type. Use JPEG or PNG.');
  }

  if (declaredContentType && declaredContentType !== metadata.contentType) {
    throw new BadRequestError('Image data URL content type does not match the image data');
  }

  if (
    metadata.width < 1 ||
    metadata.height < 1 ||
    metadata.width > MAX_PROFILE_PHOTO_WIDTH ||
    metadata.height > MAX_PROFILE_PHOTO_HEIGHT
  ) {
    throw new BadRequestError('Profile photo dimensions must be 2048x2048 pixels or smaller');
  }

  return {
    buffer,
    contentType: metadata.contentType,
    extension: metadata.extension,
  };
}
