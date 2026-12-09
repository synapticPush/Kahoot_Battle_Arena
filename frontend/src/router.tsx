import { Suspense, lazy, type ReactNode } from 'react';
import { Link, createBrowserRouter } from 'react-router-dom';
import { LoadingState } from './components/RequestState';
import { RouteGuard } from './components/RouteGuard';

const LandingPage = lazy(() => import('./pages/Landing').then((m) => ({ default: m.LandingPage })));
const JoinPage = lazy(() => import('./pages/Join').then((m) => ({ default: m.JoinPage })));
const LoginPage = lazy(() => import('./pages/Login').then((m) => ({ default: m.LoginPage })));
const RegisterPage = lazy(() =>
  import('./pages/Register').then((m) => ({ default: m.RegisterPage })),
);
const PlayPage = lazy(() => import('./pages/Play').then((m) => ({ default: m.PlayPage })));
const MyQuizzesPage = lazy(() =>
  import('./pages/MyQuizzes').then((m) => ({ default: m.MyQuizzesPage })),
);
const BuilderPage = lazy(() => import('./pages/Builder').then((m) => ({ default: m.BuilderPage })));
const HostGamePage = lazy(() =>
  import('./pages/HostGame').then((m) => ({ default: m.HostGamePage })),
);
const ReportPage = lazy(() => import('./pages/Report').then((m) => ({ default: m.ReportPage })));
const LibraryPage = lazy(() => import('./pages/Library').then((m) => ({ default: m.LibraryPage })));
const AdminPage = lazy(() => import('./pages/Admin').then((m) => ({ default: m.AdminPage })));

function RouteSuspense({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <main className="page-shell">
          <LoadingState message="Loading view..." />
        </main>
      }
    >
      {children}
    </Suspense>
  );
}

function NotFoundPage() {
  return (
    <main className="page-shell auth-shell">
      <section className="card auth-card">
        <h1 className="page-title">Page not found</h1>
        <p className="page-subtitle">The page you requested does not exist.</p>
        <Link to="/" className="btn btn-primary">
          Return Home
        </Link>
      </section>
    </main>
  );
}

export const router = createBrowserRouter([
  {
    path: '/',
    element: (
      <RouteSuspense>
        <LandingPage />
      </RouteSuspense>
    ),
  },
  {
    path: '/join',
    element: (
      <RouteSuspense>
        <JoinPage />
      </RouteSuspense>
    ),
  },
  {
    path: '/join/:pin',
    element: (
      <RouteSuspense>
        <JoinPage />
      </RouteSuspense>
    ),
  },
  {
    path: '/login',
    element: (
      <RouteSuspense>
        <LoginPage />
      </RouteSuspense>
    ),
  },
  {
    path: '/register',
    element: (
      <RouteSuspense>
        <RegisterPage />
      </RouteSuspense>
    ),
  },
  {
    path: '/play',
    element: (
      <RouteSuspense>
        <PlayPage />
      </RouteSuspense>
    ),
  },
  {
    path: '/host/quizzes',
    element: (
      <RouteGuard>
        <RouteSuspense>
          <MyQuizzesPage />
        </RouteSuspense>
      </RouteGuard>
    ),
  },
  {
    path: '/host/quizzes/:id/edit',
    element: (
      <RouteGuard>
        <RouteSuspense>
          <BuilderPage />
        </RouteSuspense>
      </RouteGuard>
    ),
  },
  {
    path: '/host/game/:pin',
    element: (
      <RouteGuard>
        <RouteSuspense>
          <HostGamePage />
        </RouteSuspense>
      </RouteGuard>
    ),
  },
  {
    path: '/host/reports/:gameId',
    element: (
      <RouteGuard>
        <RouteSuspense>
          <ReportPage />
        </RouteSuspense>
      </RouteGuard>
    ),
  },
  {
    path: '/library',
    element: (
      <RouteGuard>
        <RouteSuspense>
          <LibraryPage />
        </RouteSuspense>
      </RouteGuard>
    ),
  },
  {
    path: '/admin',
    element: (
      <RouteGuard roles={['ADMIN']}>
        <RouteSuspense>
          <AdminPage />
        </RouteSuspense>
      </RouteGuard>
    ),
  },
  { path: '*', element: <NotFoundPage /> },
]);
