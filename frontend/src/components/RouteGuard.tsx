import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import type { UserRole } from '@ps04/contracts';
import { useAuth } from '../lib/auth';
import { ErrorBanner, LoadingState } from './RequestState';

export function RouteGuard({
  children,
  roles = ['HOST', 'ADMIN'],
}: {
  children: ReactNode;
  roles?: UserRole[];
}) {
  const { user, isLoading, isError, error, refetch } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <main className="page-shell">
        <LoadingState message="Verifying your host session..." />
      </main>
    );
  }

  if (isError) {
    return (
      <main className="page-shell">
        <ErrorBanner
          message={error?.message ?? 'Unable to verify session'}
          onRetry={() => void refetch()}
        />
      </main>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  if (!roles.includes(user.role)) {
    return (
      <main className="page-shell">
        <ErrorBanner message="You do not have permission to view this page." />
      </main>
    );
  }

  return <>{children}</>;
}
