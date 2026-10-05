import { Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "./auth";
import { LoginPage } from "./pages/LoginPage";
import { RegisterPage } from "./pages/RegisterPage";
import { Shell } from "./pages/Shell";
import { DoctorHome } from "./pages/DoctorHome";
import { PharmacyHome } from "./pages/PharmacyHome";
import { LabHome } from "./pages/LabHome";
import { AdminHome } from "./pages/AdminHome";
import { MessagesPage } from "./pages/MessagesPage";
import { ProfilePage } from "./pages/ProfilePage";

export function App() {
  const { user } = useAuth();

  return (
    <Routes>
      <Route
        path="/login"
        element={user ? <Navigate to="/" replace /> : <LoginPage />}
      />
      <Route
        path="/register"
        element={user ? <Navigate to="/" replace /> : <RegisterPage />}
      />
      <Route
        path="/*"
        element={
          user ? (
            <Shell>
              <Routes>
                <Route path="/" element={<HomeByRole />} />
                <Route path="/messages" element={<MessagesPage />} />
                <Route path="/profile" element={<ProfilePage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Shell>
          ) : (
            <Navigate to="/login" replace />
          )
        }
      />
    </Routes>
  );
}

function HomeByRole() {
  const { user } = useAuth();
  if (user?.role === "pharmacist") return <PharmacyHome />;
  if (user?.role === "lab") return <LabHome />;
  if (user?.role === "admin") return <AdminHome />;
  return <DoctorHome />;
}
