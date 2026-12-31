# Contributing

Follow the [quick start](README.md#run-it-locally) to install the locked dependencies and generate the Prisma client. Keep a pull request to one subject and say why the change is needed.

Before you open it, run the checks of what you changed:

| Changed | Run |
|---|---|
| API, web, admin or landing | `npm run lint && npm run typecheck && npm test` |
| `apps/api` | also `npm run test:db && npm run test:api-integration` |
| Routes or validation of the API | also `npm run docs:api -w apps/api` |
| `packages/contracts`, or anything clients send or read | also `npm run test:contracts && npm run test:db && npm run test:journeys` |
| `apps/landing` | also `npm run test:build -w apps/landing` |
| `apps/mobile` | [Flutter formatting, analysis, tests and API journeys](apps/mobile/README.md#test-and-build). |
| `apps/mobile-react-native` | [React Native lint, format, types, coverage and API journeys](apps/mobile-react-native/README.md#test-and-build). |

- Fix a bug together with a test that fails without the fix. In the API, use an integration test for anything that involves
  transactions, constraints, permissions or requests that overlap.
- Do not delete, skip or loosen a test to make a change pass. If behaviour changes on purpose, say so.
- Installed mobile apps cannot be updated at once. Adding a field to an answer is fine; renaming or removing one, changing a
  status code, or requiring a new field breaks them. See [packages/contracts](packages/contracts/README.md).
- Review the [mobile parity checklist](apps/mobile-react-native/PARITY.md) for shared mobile flows. Run both mobile suites for a change that affects both templates.
- Database changes are new migrations. Never edit one that was released.
- Optional providers stay optional: every application must start without their keys.
- Payments and access are decided by the API, never by a client.
- Add an abstraction for the second use, not for the first. Code moves to `packages/` when two applications really share it.
- Do not commit `.env` files, keys, real customer data, or pictures and texts that you may not redistribute.

See the [integration test guide](tests/integration/README.md) for production-mode and mobile journeys and the [deployment guide](docs/DEPLOYMENT.md#ci) for CI.

## Contribution licensing

By submitting original work for inclusion in this project, you confirm that you have the necessary rights to submit it and agree to license your contribution under the [MIT License](LICENSE).

You retain ownership of your original contribution.

Anyone, including MOVA.IO d.o.o., may use, modify, distribute, sublicense and incorporate contributions into commercial and proprietary products under the MIT License, including hosted services, unrelated applications and client projects. The applicable copyright and permission notices must be preserved as required by the MIT License.

Identify any third-party material in your contribution and provide its source, applicable license and required notices.
