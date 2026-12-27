# Contracts

What the API promises its clients, as plain JSON. There is no code here, so TypeScript and Dart read the same files.

| File | Content | Written by |
|---|---|---|
| `client-contract.json` | The requests the clients send, the fields they read, error codes, enums and rules | Hand |
| `response-fixtures.json` | Representative responses exercised by the TypeScript and Dart clients | Hand |
| `openapi.json` | Every endpoint, OpenAPI 3.1, with its own API contract version | `npm run docs:api -w apps/api` |

These checks keep everybody honest. All run in CI:

| Check | Where |
|---|---|
| The real API answers each entry with the promised status and fields | `apps/api`, `contract.integration.test.ts` |
| Web, admin, Flutter and React Native exercise the contract and response fixtures | Client contract tests, including [Flutter](../../apps/mobile/test/contract_test.dart) and [React Native](../../apps/mobile-react-native/test/contracts.test.ts) |
| `openapi.json` matches the routes and validation | `apps/api`, `openapi.test.ts` |
| Error codes and enums match the API, and web, admin and Flutter API paths exist | `npm run test:contracts` |

## Changing it

1. Change `client-contract.json` first. Update the affected expectations in the API and client contract tests.
2. Change the API, then `npm run docs:api -w apps/api`.
3. Change the clients.

Installed mobile apps keep using the old contract. Add fields; do not rename, remove or newly require them.

Session, subscription, purchase and store synchronization responses use machine-readable schemas from
`apps/api/src/docs/responseSchemas.ts`. API integration tests validate responses from the running Express router,
and the shared fixtures exercise the handwritten clients.
