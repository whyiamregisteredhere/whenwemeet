import { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineBanner } from './components/OfflineBanner';
import { initAnalytics, trackPageView } from './lib/analytics';

const CreateEventPage = lazy(() => import('./pages/CreateEventPage').then((module) => ({ default: module.CreateEventPage })));
const EventPage = lazy(() => import('./pages/EventPage').then((module) => ({ default: module.EventPage })));
const PrivacyPage = lazy(() => import('./pages/PrivacyPage').then((module) => ({ default: module.PrivacyPage })));
const WhyWhenWeMeetPage = lazy(() => import('./pages/WhyWhenWeMeetPage').then((module) => ({ default: module.WhyWhenWeMeetPage })));
const OrganizerRestorePage = lazy(() => import('./pages/OrganizerRestorePage').then((module) => ({ default: module.OrganizerRestorePage })));
const ShareRedirectPage = lazy(() => import('./pages/ShareRedirectPage').then((module) => ({ default: module.ShareRedirectPage })));
const SeoContentPage = lazy(() => import('./pages/SeoContentPage').then((module) => ({ default: module.SeoContentPage })));
const GroupPage = lazy(() => import('./pages/GroupPage').then((module) => ({ default: module.GroupPage })));

function scheduleIdleWork(task: () => void): () => void {
  const browserWindow = typeof window === 'undefined' ? null : window;
  if (!browserWindow) {
    return () => undefined;
  }
  if ('requestIdleCallback' in browserWindow) {
    const id = browserWindow.requestIdleCallback(task, { timeout: 1500 });
    return () => browserWindow.cancelIdleCallback(id);
  }
  const id = globalThis.setTimeout(task, 1200);
  return () => globalThis.clearTimeout(id);
}

function AnalyticsTracker() {
  const location = useLocation();

  useEffect(() => {
    return scheduleIdleWork(() => {
      trackPageView(`${location.pathname}${location.search}`);
    });
  }, [location.pathname, location.search]);

  return null;
}

function AppRoutes() {
  useEffect(() => {
    return scheduleIdleWork(() => {
      initAnalytics();
    });
  }, []);

  return (
    <>
      <OfflineBanner />
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-accent focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white focus:shadow-lg"
      >
        Skip to main content
      </a>
      <AnalyticsTracker />
      <Suspense fallback={
        <main id="main-content" className="min-h-screen bg-canvas">
          <div className="mx-auto max-w-2xl px-4 pt-16">
            <div className="animate-pulse space-y-4">
              <div className="h-8 w-48 rounded-lg bg-slate-200" />
              <div className="h-4 w-full rounded bg-slate-200" />
              <div className="h-4 w-3/4 rounded bg-slate-200" />
              <div className="mt-6 h-64 rounded-2xl bg-slate-200" />
            </div>
          </div>
        </main>
      }>
        <Routes>
          <Route path="/" element={<CreateEventPage />} />
          <Route path="/why-whenwemeet" element={<WhyWhenWeMeetPage />} />
          <Route path="/about" element={<Navigate to="/why-whenwemeet" replace />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/alternatives/:slug" element={<SeoContentPage />} />
          <Route path="/guides/:slug" element={<SeoContentPage />} />
          <Route path="/s/:slug" element={<ShareRedirectPage />} />
          <Route path="/restore/:slug" element={<OrganizerRestorePage />} />
          <Route path="/e/:slug" element={<EventPage />} />
          <Route path="/g/:group_slug" element={<GroupPage />} />
        </Routes>
      </Suspense>
    </>
  );
}

export default function App() {
  return (
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <ErrorBoundary>
        <AppRoutes />
      </ErrorBoundary>
    </BrowserRouter>
  );
}
