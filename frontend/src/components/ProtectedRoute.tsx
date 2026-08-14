import { Navigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

type Props = {
  children: React.ReactNode;
  requiredRole?: string;
};

export default function ProtectedRoute({ children, requiredRole }: Props) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <main style={{ maxWidth: 420, margin: "6rem auto", textAlign: "center" }}>
        <p className="mono" style={{ color: "var(--leaf)", letterSpacing: "0.15em", fontSize: 12 }}>
          POC1 STREAMING
        </p>
        <p style={{ opacity: 0.6 }}>Checking authentication…</p>
      </main>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (requiredRole) {
    const hasRole =
      user.is_superuser ||
      user.groups.includes(requiredRole) ||
      user.role === requiredRole;
    if (!hasRole) {
      return (
        <main style={{ maxWidth: 520, margin: "6rem auto", textAlign: "center" }}>
          <h1>Access Denied</h1>
          <p style={{ opacity: 0.7 }}>
            You need the <strong>{requiredRole}</strong> role to access this page.
          </p>
        </main>
      );
    }
  }

  return <>{children}</>;
}
