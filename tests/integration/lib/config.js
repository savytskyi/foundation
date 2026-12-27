// Where the applications are, and which ports the suite uses. The ports differ from the
// documented development ports, so that the suite can run next to a development environment.
const path = require('node:path');

const root = path.resolve(process.env.ECO_ROOT || path.join(__dirname, '../../..'));
const port = (name, fallback) => Number(process.env[name]) || fallback;

const apps = {
  api: path.join(root, 'apps/api'),
  web: path.join(root, 'apps/web'),
  admin: path.join(root, 'apps/admin'),
  landing: path.join(root, 'apps/landing'),
  mobile: path.join(root, 'apps/mobile'),
};
const ports = {
  api: port('ECO_API_PORT', 3210),
  control: port('ECO_CONTROL_PORT', 3211),
  web: port('ECO_WEB_PORT', 5274),
  admin: port('ECO_ADMIN_PORT', 5273),
  landing: port('ECO_LANDING_PORT', 4421),
};
const urls = Object.fromEntries(Object.entries(ports).map(([name, value]) => [name, `http://localhost:${value}`]));

module.exports = { root, apps, ports, urls };
