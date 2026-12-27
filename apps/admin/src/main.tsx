import React from 'react';
import * as Sentry from '@sentry/react';
import ReactDOM from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { AuthProvider } from './app/AuthProvider';
import { App } from './app/App';
import { UnsavedChangesGuard } from './app/UnsavedChanges';
import { APP_NAME } from './branding';
import { initializeSentry, SentryRouteTracker } from './sentry';
import './styles.css';

document.title = APP_NAME;
initializeSentry();

const router = createBrowserRouter([
  {
    path: '*',
    element: (
      <>
        <SentryRouteTracker />
        <Sentry.ErrorBoundary
          fallback={<div className="login-layout">We hit an unexpected error. Please reload the page.</div>}
        >
          <AuthProvider>
            <UnsavedChangesGuard>
              <App />
            </UnsavedChangesGuard>
          </AuthProvider>
        </Sentry.ErrorBoundary>
      </>
    ),
  },
]);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <RouterProvider router={router} />
  </React.StrictMode>,
);
