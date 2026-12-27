# Troubleshooting

**`ports are not available` or `port is already allocated` when starting the services.** Another program uses 5432 (PostgreSQL)
or 6379 (Redis). Set `POSTGRES_PORT=5532` and `REDIS_PORT=6479` in `apps/api/.env`, change the port in `DATABASE_URL`, and run
`npm run services:up` again. The test database always uses 5433.

**`User was denied access on the database`.** Usually the same cause: `DATABASE_URL` leads to another PostgreSQL on your computer.

**`Startup failed` from the API.** The message lists every setting that is missing or unsafe. Locally, check that
`apps/api/.env` exists.

**`The table … does not exist`.** Run `npm run db:deploy` against the intended database. Run `npm run db:seed` afterwards if you want demo data.

**The browser reports a CORS error.** The API accepts exactly `FRONTEND_URL` and `ADMIN_FRONTEND_URL`. They must match the address
in the browser, including the port; `localhost` and `127.0.0.1` are different.

**Port 5173 is in use.** The panel does not move to another port, because the API would refuse it. Free the port, or run
`npm run dev -w apps/admin -- --port 5183` with `ADMIN_FRONTEND_URL=http://localhost:5183` for the API.

**`VITE_API_BASE_URL must be set` during a build.** This is deliberate: a build contains the address of the API. Set it in the
`.env` of the application or before the command.

**`admin:create` refuses to run.** An admin exists already. It adds further staff in the panel.

**The panel or the web app signs out on every reload.** It does not share a domain with the API (`localhost` and `127.0.0.1` are
two different ones), or the API is not reached over HTTPS in production.

**No confirmation e-mail or SMS arrives.** No provider is configured. Use the [API sandbox](../apps/api/README.md#sandbox), which prints e-mails and accepts the code `123456`.

**Purchases are missing or fail.** Without Stripe keys the web app offers none. With keys, use the publishable and secret key of the
same account and mode, and keep `stripe listen` running.

**The mobile app cannot reach the API.** On a real device, `localhost` is the phone. Set `API_BASE_URL` to the address of your
computer, such as `http://192.168.1.5:3000`.

**The mobile release configuration rejects the API address.** Flutter reports a compile-time error when `API_BASE_URL` is missing. React Native requires an HTTPS `API_BASE_URL` and explicit platform identifiers for `APP_VARIANT=production`. See [Flutter configuration](../apps/mobile/docs/CONFIGURATION.md#api-address) or [React Native configuration](../apps/mobile-react-native/README.md#configure-a-deployment).

**`No test database server`.** Run `npm run test:db`.

**`Executable doesn't exist` from Playwright.** Run `npx playwright install chromium` in the folder of the tests: `apps/web`,
`apps/admin` or `tests/integration`.

**`npm install` changed many lines of `package-lock.json`.** Use `npm ci` to install, and
`npm install <package> -w apps/<name>` to add a dependency. Do not run `npm dedupe`: the applications keep separate versions on
purpose.
