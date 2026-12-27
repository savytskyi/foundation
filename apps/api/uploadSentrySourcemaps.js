const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const { join } = require('node:path');

const rootDir = __dirname;
const requiredEnvKeys = [
  'SENTRY_AUTH_TOKEN',
  'SENTRY_ORG',
  'SENTRY_PROJECT',
];

function hasRequiredUploadConfig(env = process.env) {
  return requiredEnvKeys.every((key) => Boolean(env[key]?.trim()));
}

function shouldKeepSourcemaps(env = process.env) {
  return env.KEEP_SOURCEMAPS?.trim().toLowerCase() === 'true';
}

function findSourcemapFiles(directory, fsApi = fs) {
  if (!fsApi.existsSync(directory)) {
    return [];
  }

  return fsApi.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = join(directory, entry.name);

    if (entry.isDirectory()) {
      return findSourcemapFiles(fullPath, fsApi);
    }

    return entry.isFile() && entry.name.endsWith('.map') ? [fullPath] : [];
  });
}

function deleteSourcemapFiles(directory, fsApi = fs) {
  const sourcemapFiles = findSourcemapFiles(directory, fsApi);

  for (const file of sourcemapFiles) {
    fsApi.rmSync(file, { force: true });
  }

  return sourcemapFiles.length;
}

function uploadSentrySourcemaps(options = {}) {
  const cwd = options.rootDir ?? rootDir;
  const buildDir = options.distDir ?? join(cwd, 'dist');
  const env = options.env ?? process.env;
  const fsApi = options.fs ?? fs;
  const runCommand = options.execFileSync ?? execFileSync;
  const logger = options.logger ?? console;

  if (!fsApi.existsSync(buildDir)) {
    logger.log('Skipping Sentry sourcemap upload because dist/ does not exist.');
    return { uploaded: false, deleted: 0, reason: 'missing-dist' };
  }

  const uploadEnabled = hasRequiredUploadConfig(env);

  if (uploadEnabled) {
    runCommand('npx', ['sentry-cli', 'sourcemaps', 'inject', 'dist'], {
      cwd,
      stdio: 'inherit',
    });

    runCommand('npx', ['sentry-cli', 'sourcemaps', 'upload', 'dist'], {
      cwd,
      stdio: 'inherit',
    });
  } else {
    logger.log(
      'Skipping Sentry sourcemap upload because SENTRY_AUTH_TOKEN, SENTRY_ORG, or SENTRY_PROJECT is missing.',
    );
  }

  if (shouldKeepSourcemaps(env)) {
    logger.log('Keeping sourcemap files because KEEP_SOURCEMAPS=true.');
    const result = { uploaded: uploadEnabled, deleted: 0 };
    if (!uploadEnabled) {
      result.reason = 'missing-config';
    }

    return result;
  }

  const deleted = deleteSourcemapFiles(buildDir, fsApi);

  if (deleted > 0) {
    logger.log(`Deleted ${deleted} sourcemap file(s) from dist/.`);
  }

  const result = { uploaded: uploadEnabled, deleted };
  if (!uploadEnabled) {
    result.reason = 'missing-config';
  }

  return result;
}

if (require.main === module) {
  uploadSentrySourcemaps();
}

module.exports = {
  deleteSourcemapFiles,
  findSourcemapFiles,
  hasRequiredUploadConfig,
  shouldKeepSourcemaps,
  uploadSentrySourcemaps,
};
