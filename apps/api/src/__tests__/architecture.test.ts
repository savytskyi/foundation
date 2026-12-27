import fs from 'fs';
import path from 'path';

/** The direction of dependencies from docs/ARCHITECTURE.md. */
const FORBIDDEN: Record<string, string[]> = {
  services: ['controllers', 'routes', 'middleware'],
  middleware: ['controllers', 'routes'],
  controllers: ['routes'],
  lib: ['controllers', 'routes', 'middleware', 'services'],
  utils: ['controllers', 'routes', 'middleware', 'services'],
};
const root = path.join(__dirname, '..');

const sourceFiles = (folder: string) => fs.readdirSync(path.join(root, folder), { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.ts'))
  .map((file) => path.join(folder, file));

const importsOf = (file: string) => [...fs.readFileSync(path.join(root, file), 'utf8')
  .matchAll(/(?:from|import|require\()\s*['"](\.[^'"]+)['"]/g)]
  .map(([, target]) => path.relative(root, path.resolve(root, path.dirname(file), target)));

describe('architecture', () => {
  it.each(Object.entries(FORBIDDEN))('%s does not depend on the layers above', (layer, above) => {
    const files = sourceFiles(layer);
    const wrong = files.flatMap((file) => importsOf(file)
      .filter((target) => above.includes(target.split(path.sep)[0]))
      .map((target) => `${file} -> ${target}`));

    expect(files.length).toBeGreaterThan(0);
    expect(wrong).toEqual([]);
  });

  it('logs through the logger, so that request IDs and redaction apply', () => {
    const direct = ['controllers', 'middleware', 'services', 'utils', 'bootstrap', 'routes'].flatMap(sourceFiles)
      .filter((file) => /\bconsole\.\w+\(/.test(fs.readFileSync(path.join(root, file), 'utf8')));

    expect(direct).toEqual([]);
  });
});
