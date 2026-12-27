import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

type UploadResult = {
  uploaded: boolean;
  deleted: number;
  reason?: string;
};

type ExecCall = {
  command: string;
  args: string[];
  options: { cwd: string; stdio: string };
};

type SentrySourcemapsModule = {
  hasRequiredUploadConfig: (env?: NodeJS.ProcessEnv) => boolean;
  shouldKeepSourcemaps: (env?: NodeJS.ProcessEnv) => boolean;
  uploadSentrySourcemaps: (options: {
    rootDir?: string;
    distDir?: string;
    env?: NodeJS.ProcessEnv;
    execFileSync?: (command: string, args: string[], options: ExecCall['options']) => void;
    logger?: { log: (message: string) => void };
  }) => UploadResult;
};

const {
  hasRequiredUploadConfig,
  shouldKeepSourcemaps,
  uploadSentrySourcemaps,
} = require('../../../uploadSentrySourcemaps.js') as SentrySourcemapsModule;

function createBuildOutput() {
  const rootDir = mkdtempSync(join(tmpdir(), 'sentry-sourcemaps-'));
  const distDir = join(rootDir, 'dist');
  const nestedDir = join(distDir, 'assets');

  mkdirSync(nestedDir, { recursive: true });
  writeFileSync(join(distDir, 'index.js'), 'console.log("ok");');
  writeFileSync(join(distDir, 'index.js.map'), '{}');
  writeFileSync(join(nestedDir, 'chunk.js.map'), '{}');

  return { rootDir, distDir };
}

function createCommandRecorder() {
  const calls: ExecCall[] = [];
  const execFileSync = (command: string, args: string[], options: ExecCall['options']) => {
    calls.push({ command, args, options });
  };

  return { calls, execFileSync };
}

const sentryEnv: NodeJS.ProcessEnv = {
  SENTRY_AUTH_TOKEN: 'token',
  SENTRY_ORG: 'org',
  SENTRY_PROJECT: 'project',
};

describe('uploadSentrySourcemaps', () => {
  const tempDirs: string[] = [];
  const logger = { log: jest.fn() };

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }

    logger.log.mockClear();
  });

  it('requires every Sentry upload environment value', () => {
    expect(hasRequiredUploadConfig(sentryEnv)).toBe(true);
    expect(hasRequiredUploadConfig({ ...sentryEnv, SENTRY_PROJECT: '' })).toBe(false);
    expect(hasRequiredUploadConfig({ ...sentryEnv, SENTRY_ORG: '   ' })).toBe(false);
    expect(hasRequiredUploadConfig({ SENTRY_AUTH_TOKEN: 'token' })).toBe(false);
  });

  it('only keeps sourcemaps when explicitly requested', () => {
    expect(shouldKeepSourcemaps({ KEEP_SOURCEMAPS: 'true' })).toBe(true);
    expect(shouldKeepSourcemaps({ KEEP_SOURCEMAPS: ' TRUE ' })).toBe(true);
    expect(shouldKeepSourcemaps({ KEEP_SOURCEMAPS: 'false' })).toBe(false);
    expect(shouldKeepSourcemaps({})).toBe(false);
  });

  it('uploads sourcemaps to Sentry and deletes them after a successful upload', () => {
    const { rootDir, distDir } = createBuildOutput();
    tempDirs.push(rootDir);
    const { calls, execFileSync } = createCommandRecorder();

    const result = uploadSentrySourcemaps({
      rootDir,
      distDir,
      env: sentryEnv,
      execFileSync,
      logger,
    });

    expect(result).toEqual({ uploaded: true, deleted: 2 });
    expect(calls).toEqual([
      {
        command: 'npx',
        args: ['sentry-cli', 'sourcemaps', 'inject', 'dist'],
        options: { cwd: rootDir, stdio: 'inherit' },
      },
      {
        command: 'npx',
        args: ['sentry-cli', 'sourcemaps', 'upload', 'dist'],
        options: { cwd: rootDir, stdio: 'inherit' },
      },
    ]);
    expect(existsSync(join(distDir, 'index.js'))).toBe(true);
    expect(existsSync(join(distDir, 'index.js.map'))).toBe(false);
    expect(existsSync(join(distDir, 'assets', 'chunk.js.map'))).toBe(false);
  });

  it('deletes sourcemaps even when Sentry upload is not configured', () => {
    const { rootDir, distDir } = createBuildOutput();
    tempDirs.push(rootDir);
    const { calls, execFileSync } = createCommandRecorder();

    const result = uploadSentrySourcemaps({
      rootDir,
      distDir,
      env: {},
      execFileSync,
      logger,
    });

    expect(result).toEqual({ uploaded: false, deleted: 2, reason: 'missing-config' });
    expect(calls).toEqual([]);
    expect(existsSync(join(distDir, 'index.js.map'))).toBe(false);
    expect(existsSync(join(distDir, 'assets', 'chunk.js.map'))).toBe(false);
  });

  it('keeps sourcemaps after upload when explicitly requested', () => {
    const { rootDir, distDir } = createBuildOutput();
    tempDirs.push(rootDir);
    const { calls, execFileSync } = createCommandRecorder();

    const result = uploadSentrySourcemaps({
      rootDir,
      distDir,
      env: { ...sentryEnv, KEEP_SOURCEMAPS: 'true' },
      execFileSync,
      logger,
    });

    expect(result).toEqual({ uploaded: true, deleted: 0 });
    expect(calls).toHaveLength(2);
    expect(existsSync(join(distDir, 'index.js.map'))).toBe(true);
    expect(existsSync(join(distDir, 'assets', 'chunk.js.map'))).toBe(true);
  });

  it('does not delete sourcemaps when upload fails', () => {
    const { rootDir, distDir } = createBuildOutput();
    tempDirs.push(rootDir);
    const execFileSync = jest.fn(() => {
      throw new Error('upload failed');
    });

    expect(() => {
      uploadSentrySourcemaps({
        rootDir,
        distDir,
        env: sentryEnv,
        execFileSync,
        logger,
      });
    }).toThrow('upload failed');
    expect(existsSync(join(distDir, 'index.js.map'))).toBe(true);
    expect(existsSync(join(distDir, 'assets', 'chunk.js.map'))).toBe(true);
  });

  it('skips upload and cleanup when dist does not exist', () => {
    const rootDir = mkdtempSync(join(tmpdir(), 'sentry-sourcemaps-missing-'));
    tempDirs.push(rootDir);
    const { calls, execFileSync } = createCommandRecorder();

    const result = uploadSentrySourcemaps({
      rootDir,
      distDir: join(rootDir, 'dist'),
      env: sentryEnv,
      execFileSync,
      logger,
    });

    expect(result).toEqual({ uploaded: false, deleted: 0, reason: 'missing-dist' });
    expect(calls).toEqual([]);
  });
});
