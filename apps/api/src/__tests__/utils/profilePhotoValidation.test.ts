import { BadRequestError } from '../../lib/errors';
import { validateProfilePhotoBase64 } from '../../utils/profilePhotoValidation';

const validJpegBase64 = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAv/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCdABmX/9k=';
const validPngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=';

function createPngLikeBuffer(options: {
  width?: number;
  height?: number;
  includeIdat?: boolean;
} = {}): Buffer {
  const width = options.width ?? 1;
  const height = options.height ?? 1;
  const includeIdat = options.includeIdat ?? true;
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(width, 0);
  ihdrData.writeUInt32BE(height, 4);
  ihdrData[8] = 8;
  ihdrData[9] = 6;

  const ihdr = createPngChunk('IHDR', ihdrData);
  const idat = includeIdat ? createPngChunk('IDAT', Buffer.from([0x78, 0x9c])) : Buffer.alloc(0);
  const iend = createPngChunk('IEND', Buffer.alloc(0));

  return Buffer.concat([signature, ihdr, idat, iend]);
}

function createPngWithChunks(chunks: Buffer[]): Buffer {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  return Buffer.concat([signature, ...chunks]);
}

function createPngChunk(type: string, data: Buffer): Buffer {
  const chunk = Buffer.alloc(12 + data.length);
  chunk.writeUInt32BE(data.length, 0);
  chunk.write(type, 4, 4, 'ascii');
  data.copy(chunk, 8);
  return chunk;
}

function createJpegWithoutScanBase64(): string {
  const startOfImage = Buffer.from([0xff, 0xd8]);
  const startOfFrame = Buffer.from([
    0xff,
    0xc0,
    0x00,
    0x0b,
    0x08,
    0x00,
    0x01,
    0x00,
    0x01,
    0x01,
    0x01,
    0x11,
    0x00,
  ]);
  const endOfImage = Buffer.from([0xff, 0xd9]);

  return Buffer.concat([startOfImage, startOfFrame, endOfImage]).toString('base64');
}

function createJpegWithRestartMarkerBase64(): string {
  const startOfImage = Buffer.from([0xff, 0xd8]);
  const restartMarker = Buffer.from([0xff, 0xd0]);
  const startOfFrame = Buffer.from([
    0xff,
    0xc0,
    0x00,
    0x0b,
    0x08,
    0x00,
    0x01,
    0x00,
    0x01,
    0x01,
    0x01,
    0x11,
    0x00,
  ]);
  const startOfScan = Buffer.from([0xff, 0xda]);
  const endOfImage = Buffer.from([0xff, 0xd9]);

  return Buffer.concat([startOfImage, restartMarker, startOfFrame, startOfScan, endOfImage])
    .toString('base64');
}

function createMalformedJpegBase64(bytes: number[]): string {
  return Buffer.from(bytes).toString('base64');
}

describe('validateProfilePhotoBase64', () => {
  it('accepts valid JPEG data URLs', () => {
    const result = validateProfilePhotoBase64(`data:image/jpeg;base64,${validJpegBase64}`);

    expect(result.contentType).toBe('image/jpeg');
    expect(result.extension).toBe('jpg');
    expect(result.buffer.length).toBeGreaterThan(0);
  });

  it('accepts image/jpg data URLs as JPEG images', () => {
    const result = validateProfilePhotoBase64(`data:image/jpg;base64,${validJpegBase64}`);

    expect(result.contentType).toBe('image/jpeg');
    expect(result.extension).toBe('jpg');
  });

  it('accepts valid raw PNG base64 data', () => {
    const result = validateProfilePhotoBase64(validPngBase64);

    expect(result.contentType).toBe('image/png');
    expect(result.extension).toBe('png');
    expect(result.buffer.length).toBeGreaterThan(0);
  });

  it('accepts valid PNG data URLs', () => {
    const result = validateProfilePhotoBase64(`data:image/png;base64,${validPngBase64}`);

    expect(result.contentType).toBe('image/png');
    expect(result.extension).toBe('png');
  });

  it('rejects mismatched data URL content types', () => {
    expect(() => validateProfilePhotoBase64(`data:image/jpeg;base64,${validPngBase64}`))
      .toThrow(BadRequestError);
    expect(() => validateProfilePhotoBase64(`data:image/jpeg;base64,${validPngBase64}`))
      .toThrow('content type does not match');
  });

  it('rejects missing and non-string inputs', () => {
    expect(() => validateProfilePhotoBase64(undefined))
      .toThrow('No image provided');
    expect(() => validateProfilePhotoBase64('   '))
      .toThrow('No image provided');
  });

  it('rejects malformed and unsupported data URLs', () => {
    expect(() => validateProfilePhotoBase64(`data:image/png,${validPngBase64}`))
      .toThrow('Invalid image data URL');
    expect(() => validateProfilePhotoBase64(`data:image/gif;base64,${validPngBase64}`))
      .toThrow('Unsupported image type');
  });

  it('rejects invalid or non-canonical base64 payloads', () => {
    expect(() => validateProfilePhotoBase64('not image data'))
      .toThrow('Invalid image data');
    expect(() => validateProfilePhotoBase64('A'))
      .toThrow('Invalid image data');
    expect(() => validateProfilePhotoBase64('AB'))
      .toThrow('Invalid image data');
  });

  it('rejects decoded image data over 2 MB', () => {
    const oversizedBase64 = Buffer.alloc((2 * 1024 * 1024) + 1).toString('base64');

    expect(() => validateProfilePhotoBase64(oversizedBase64))
      .toThrow('Profile photo must be 2 MB or smaller');
  });

  it('rejects PNG-like data without image data chunks', () => {
    const pngWithoutIdat = createPngLikeBuffer({ includeIdat: false }).toString('base64');

    expect(() => validateProfilePhotoBase64(pngWithoutIdat))
      .toThrow('Unsupported image type');
  });

  it('rejects PNG data whose first chunk is not IHDR', () => {
    const pngWithTextFirst = createPngWithChunks([
      createPngChunk('tEXt', Buffer.from('caption')),
      createPngChunk('IEND', Buffer.alloc(0)),
    ]).toString('base64');

    expect(() => validateProfilePhotoBase64(pngWithTextFirst))
      .toThrow('Unsupported image type');
  });

  it('rejects PNG data with duplicate IHDR chunks', () => {
    const pngWithDuplicateHeaders = createPngWithChunks([
      createPngChunk('IHDR', Buffer.alloc(13)),
      createPngChunk('IHDR', Buffer.alloc(13)),
      createPngChunk('IDAT', Buffer.from([0x78, 0x9c])),
      createPngChunk('IEND', Buffer.alloc(0)),
    ]).toString('base64');

    expect(() => validateProfilePhotoBase64(pngWithDuplicateHeaders))
      .toThrow('Unsupported image type');
  });

  it('rejects truncated PNG chunk data', () => {
    const truncatedPng = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.from([0x00, 0x00, 0x00, 0x20]),
      Buffer.from('IHDR', 'ascii'),
      Buffer.alloc(4),
    ]).toString('base64');

    expect(() => validateProfilePhotoBase64(truncatedPng))
      .toThrow('Unsupported image type');
  });

  it('rejects PNG chunk lengths that overrun an otherwise long enough buffer', () => {
    const truncatedPng = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.from([0x00, 0x00, 0x00, 0x20]),
      Buffer.from('IHDR', 'ascii'),
      Buffer.alloc(21),
    ]).toString('base64');

    expect(() => validateProfilePhotoBase64(truncatedPng))
      .toThrow('Unsupported image type');
  });

  it('accepts JPEGs that contain restart markers before image metadata', () => {
    const result = validateProfilePhotoBase64(createJpegWithRestartMarkerBase64());

    expect(result.contentType).toBe('image/jpeg');
    expect(result.extension).toBe('jpg');
  });

  it.each([
    [[0xff, 0xd8, 0x00, 0xff, 0xd9], 'a segment that does not start with a marker'],
    [[0xff, 0xd8, 0xff, 0xd9], 'an end marker before metadata'],
    [[0xff, 0xd8, 0xff, 0xe0, 0x00, 0x01, 0xff, 0xd9], 'an invalid segment length'],
    [[0xff, 0xd8, 0xff, 0xe0, 0x00, 0x08, 0x00, 0xff, 0xd9], 'a segment that overruns the buffer'],
    [[0xff, 0xd8, 0xff, 0xc0, 0x00, 0x06, 0x08, 0x00, 0xff, 0xd9], 'a short start-of-frame segment'],
    [[0xff, 0xd8, 0xff, 0xe0, 0x00, 0x06, 0x00, 0x00, 0xff, 0xd9], 'a segment that consumes the buffer before metadata'],
  ])('rejects JPEG data with %s', (bytes) => {
    expect(() => validateProfilePhotoBase64(createMalformedJpegBase64(bytes)))
      .toThrow('Unsupported image type');
  });

  it('rejects PNG data that ends before an IEND chunk', () => {
    const pngWithoutEnd = createPngWithChunks([
      createPngChunk('IHDR', Buffer.alloc(13)),
      createPngChunk('IDAT', Buffer.from([0x78, 0x9c])),
    ]).toString('base64');

    expect(() => validateProfilePhotoBase64(pngWithoutEnd))
      .toThrow('Unsupported image type');
  });

  it('rejects JPEG-like data without scan data', () => {
    expect(() => validateProfilePhotoBase64(createJpegWithoutScanBase64()))
      .toThrow('Unsupported image type');
  });

  it('rejects images with dimensions over 2048 pixels', () => {
    const largePng = createPngLikeBuffer({ width: 2049, height: 1 }).toString('base64');

    expect(() => validateProfilePhotoBase64(largePng))
      .toThrow('Profile photo dimensions must be 2048x2048 pixels or smaller');
  });

  it('rejects images with zero dimensions', () => {
    const zeroWidthPng = createPngLikeBuffer({ width: 0, height: 1 }).toString('base64');

    expect(() => validateProfilePhotoBase64(zeroWidthPng))
      .toThrow('Profile photo dimensions must be 2048x2048 pixels or smaller');
  });
});
