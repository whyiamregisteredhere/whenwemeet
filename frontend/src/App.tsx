import { useEffect } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';

import { initAnalytics, trackPageView } from './lib/analytics';
import { AboutPage } from './pages/AboutPage';
import { CreateEventPage } from './pages/CreateEventPage';
import { EventPage } from './pages/EventPage';
import { GroupPage } from './pages/GroupPage';
import { OrganizerRestorePage } from './pages/OrganizerRestorePage';
import { SeoContentPage } from './pages/SeoContentPage';
import { ShareRedirectPage } from './pages/ShareRedirectPage';

function AnalyticsTracker() {
  const location = useLocation();

  useEffect(() => {
    trackPageView(`${location.pathname}${location.search}`);
  }, [location.pathname, location.search]);

  return null;
}

function AppRoutes() {
  useEffect(() => {
    initAnalytics();
  }, []);

  return (
    <>
      <AnalyticsTracker />
      <Routes>
        <Route path="/" element={<CreateEventPage />} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="/alternatives/:slug" element={<SeoContentPage />} />
        <Route path="/guides/:slug" element={<SeoContentPage />} />
        <Route path="/s/:slug" element={<ShareRedirectPage />} />
        <Route path="/restore/:slug" element={<OrganizerRestorePage />} />
        <Route path="/e/:slug" element={<EventPage />} />
        <Route path="/g/:group_slug" element={<GroupPage />} />
      </Routes>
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
