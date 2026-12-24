import { Suspense, lazy } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "./shared/auth";
import { LoginPage } from "./features/auth/LoginPage";
import { RegisterPage } from "./features/auth/RegisterPage";
import { ErrorBoundary } from "./shared/ErrorBoundary";
import { Shell } from "./shared/Shell";
import { Spinner } from "./shared/ui";

// The role homes and the secondary screens are code-split. Sign-in only needs
// the auth pages, so a signed-out visitor must not download the clinical
// workspace or the QR scanner's html5-qrcode dependency (Performance rules:
// lazy-load heavy routes, keep the bundle small).
const DoctorWorkspace = lazy(() =>
  import("./features/doctor/DoctorWorkspace").then((mod) => ({ default: mod.DoctorWorkspace })),
);
const PharmacyHome = lazy(() =>
  import("./features/pharmacy/PharmacyHome").then((mod) => ({ default: mod.PharmacyHome })),
);
const LabHome = lazy(() =>
  import("./features/lab/LabHome").then((mod) => ({ default: mod.LabHome })),
);
const AdminHome = lazy(() =>
  import("./features/admin/AdminHome").then((mod) => ({ default: mod.AdminHome })),
);
const MessagesPage = lazy(() =>
  import("./features/messages/MessagesPage").then((mod) => ({ default: mod.MessagesPage })),
);
const ProfilePage = lazy(() =>
  import("./features/profile/ProfilePage").then((mod) => ({ default: mod.ProfilePage })),
);

export function App() {
  const { user } = useAuth();

  return (
    <Routes>
      <Route
        path="/login"
        element={user ? <Navigate to="/" replace /> : <LoginPage />}
      />
      <Route
        path="/lab/login"
        element={user ? <Navigate to="/" replace /> : <LoginPage />}
      />
      <Route
        path="/pharmacy/login"
        element={user ? <Navigate to="/" replace /> : <LoginPage />}
      />
      <Route
        path="/provider/login"
        element={user ? <Navigate to="/" replace /> : <LoginPage />}
      />
      <Route
        path="/register"
        element={user ? <Navigate to="/" replace /> : <RegisterPage />}
      />
      <Route
        path="/provider/register"
        element={user ? <Navigate to="/" replace /> : <RegisterPage />}
      />
      <Route
        path="/lab/register"
        element={user ? <Navigate to="/" replace /> : <RegisterPage />}
      />
      <Route
        path="/pharmacy/register"
        element={user ? <Navigate to="/" replace /> : <RegisterPage />}
      />
      <Route
        path="/*"
        element={
          user ? (
            <Shell>
              <ErrorBoundary title="Care panel failed to load">
                <Suspense fallback={<RouteFallback />}>
                  <Routes>
                    <Route path="/" element={<HomeByRole />} />
                    <Route
                      path="/messages"
                      element={
                        <ErrorBoundary title="Inbox failed to load">
                          <MessagesPage />
                        </ErrorBoundary>
                      }
                    />
                    <Route path="/profile" element={<ProfilePage />} />
                    <Route path="*" element={<Navigate to="/" replace />} />
                  </Routes>
                </Suspense>
              </ErrorBoundary>
            </Shell>
          ) : (
            <Navigate to="/login" replace />
          )
        }
      />
    </Routes>
  );
}

/** Placeholder shown while a code-split screen is being fetched. */
function RouteFallback() {
  const { t } = useTranslation();
  return (
    <div className="routeFallback">
      <Spinner label={t("common.loading")} />
    </div>
  );
}

/** Each clinician role keeps its own home; only doctors get the full workspace. */
function HomeByRole() {
  const { user } = useAuth();
  if (user?.role === "pharmacist") return <PharmacyHome />;
  if (user?.role === "lab") return <LabHome />;
  if (user?.role === "admin") return <AdminHome />;
  return <DoctorWorkspace />;
}
