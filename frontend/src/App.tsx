import { useState, useEffect } from "react";
import { Routes, Route, Navigate } from "react-router-dom";
import { LandingPage } from "./pages/LandingPage";
import { AuthPage } from "./pages/AuthPage";
import { DashboardPage } from "./pages/DashboardPage";
import { DocumentPage } from "./pages/DocumentPage";
import { getToken, logout, fetchCurrentUser, type UserInfo } from "./api";

function App() {
  // null = "still checking a stored token", false = "not logged in",
  // true = "confirmed logged in". Without the null state, a logged-in
  // user refreshing the page would see the login screen flash for a
  // moment before fetchCurrentUser() confirms their token is still good.
  const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(null);
  const [currentUser, setCurrentUser] = useState<UserInfo | null>(null);

  function resetToLoggedOutState() {
    logout();
    setIsAuthenticated(false);
    setCurrentUser(null);
  }

  async function verifyStoredSession() {
    if (!getToken()) {
      setIsAuthenticated(false);
      return;
    }
    try {
      const user = await fetchCurrentUser();
      setCurrentUser(user);
      setIsAuthenticated(true);
    } catch {
      resetToLoggedOutState();
    }
  }

  useEffect(() => {
    verifyStoredSession();
  }, []);

  async function handleAuthenticated() {
    try {
      const user = await fetchCurrentUser();
      setCurrentUser(user);
      setIsAuthenticated(true);
    } catch {
      resetToLoggedOutState();
    }
  }

  // Still verifying a stored token on first load - render nothing rather
  // than flashing the wrong screen for a split second.
  if (isAuthenticated === null) {
    return <div className="min-h-screen bg-ink" />;
  }

  return (
    <Routes>
      <Route
        path="/"
        element={isAuthenticated ? <Navigate to="/dashboard" replace /> : <LandingPage />}
      />
      <Route
        path="/login"
        element={
          isAuthenticated ? (
            <Navigate to="/dashboard" replace />
          ) : (
            <AuthPage onAuthenticated={handleAuthenticated} />
          )
        }
      />
      <Route
        path="/dashboard"
        element={
          isAuthenticated ? (
            <DashboardPage
              user={currentUser}
              onUnauthorized={resetToLoggedOutState}
              onLogout={resetToLoggedOutState}
            />
          ) : (
            <Navigate to="/login" replace />
          )
        }
      />
      <Route
        path="/documents/:id"
        element={
          isAuthenticated ? (
            <DocumentPage
              user={currentUser}
              onUnauthorized={resetToLoggedOutState}
              onLogout={resetToLoggedOutState}
            />
          ) : (
            <Navigate to="/login" replace />
          )
        }
      />
      {/* Catch-all: unknown paths just go home */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default App;
