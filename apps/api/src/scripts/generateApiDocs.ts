import fs from 'fs';
import path from 'path';
import { buildOpenApiDocument } from '../docs/openapi';

const file = path.join(__dirname, '../../../../packages/contracts/openapi.json');
fs.writeFileSync(file, `${JSON.stringify(buildOpenApiDocument(), null, 2)}\n`);
console.log(`Wrote ${file}`);
process.exit(0); // the routes hold a database pool
