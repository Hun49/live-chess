import { Suspense, lazy } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Shell } from '@/components/Shell';
import { Spinner } from '@/components/common';
import HomePage from '@/pages/Home';

// Code-split heavier pages (especially Openings + 366 KB openings.json, Analyze, Train)
const AnalyzePage = lazy(() => import('@/pages/Analyze'));
const TrainPage = lazy(() => import('@/pages/Train'));
const DrillsPage = lazy(() => import('@/pages/Drills'));
const OpeningsPage = lazy(() => import('@/pages/Openings'));
const SetupPage = lazy(() => import('@/pages/Setup'));
const HistoryPage = lazy(() => import('@/pages/History'));
const SettingsPage = lazy(() => import('@/pages/Settings'));

function RouteFallback() {
  return (
    <div className="flex min-h-[45dvh] items-center justify-center gap-2 text-[12px] text-faint">
      <Spinner size={15} /> Loading…
    </div>
  );
}

export default function App() {
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route index element={<HomePage />} />
        <Route path="analyze" element={<Suspense fallback={<RouteFallback />}><AnalyzePage /></Suspense>} />
        <Route path="train" element={<Suspense fallback={<RouteFallback />}><TrainPage /></Suspense>} />
        <Route path="drills" element={<Suspense fallback={<RouteFallback />}><DrillsPage /></Suspense>} />
        <Route path="openings" element={<Suspense fallback={<RouteFallback />}><OpeningsPage /></Suspense>} />
        <Route path="setup" element={<Suspense fallback={<RouteFallback />}><SetupPage /></Suspense>} />
        <Route path="history" element={<Suspense fallback={<RouteFallback />}><HistoryPage /></Suspense>} />
        <Route path="settings" element={<Suspense fallback={<RouteFallback />}><SettingsPage /></Suspense>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
