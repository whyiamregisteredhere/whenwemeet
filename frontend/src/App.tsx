import { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';

const CreateEventPage = lazy(() => import('./pages/CreateEventPage').then((module) => ({ default: module.CreateEventPage })));
const EventPage = lazy(() => import('./pages/EventPage').then((module) => ({ default: module.EventPage })));
const OrganizerRestorePage = lazy(() => import('./pages/OrganizerRestorePage').then((module) => ({ default: module.OrganizerRestorePage })));
const ShareRedirectPage = lazy(() => import('./pages/ShareRedirectPage').then((module) => ({ default: module.ShareRedirectPage })));

const WhyWhenWeMeetPage = lazy(() => import('./pages/WhyWhenWeMeetPage').then((module) => ({ default: module.WhyWhenWeMeetPage })));
const SeoContentPage = lazy(() => import('./pages/SeoContentPage').then((module) => ({ default: module.SeoContentPage })));
const GroupPage = lazy(() => import('./pages/GroupPage').then((module) => ({ default: module.GroupPage })));

function AnalyticsTracker() {
  const location = useLocation();

  useEffect(() => {
    void import('./lib/analytics').then(({ trackPageView }) => {
      trackPageView(`${location.pathname}${location.search}`);
    });
  }, [location.pathname, location.search]);

  return null;
}

function AppRoutes() {
  useEffect(() => {
    void import('./lib/analytics').then(({ initAnalytics }) => {
      initAnalytics();
    });
  }, []);

  return (
    <>
      <AnalyticsTracker />
      <Suspense fallback={<main className="min-h-screen bg-canvas" />}>
        <Routes>
          <Route path="/" element={<CreateEventPage />} />
          <Route path="/why-whenwemeet" element={<WhyWhenWeMeetPage />} />
          <Route path="/about" element={<Navigate to="/why-whenwemeet" replace />} />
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
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
