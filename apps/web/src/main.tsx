import React from 'react';
import * as Sentry from '@sentry/react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { initializeAnalytics } from './analytics/client';
import { App } from './app/App';
import { preloadPage } from './app/pages';
import { AuthProvider } from './session/AuthProvider';
import { appEnv } from './config/env';
import { initializeSentry, SentryRouteTracker } from './sentry';
import './styles.css';

document.title = appEnv.appName;
initializeSentry();
initializeAnalytics();
void preloadPage(window.location.pathname);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <SentryRouteTracker />
      <Sentry.ErrorBoundary
        fallback={<div className="boot-screen">We hit an unexpected error. Please reload the page.</div>}
      >
        <AuthProvider>
          <App />
        </AuthProvider>
      </Sentry.ErrorBoundary>
    </BrowserRouter>
  </React.StrictMode>,
);
