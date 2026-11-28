import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { ThemeProvider } from "./context/ThemeContext";
import { AuthProvider } from "./context/AuthContext";
import AppErrorBoundary from "./components/AppErrorBoundary";
import Layout from "./components/Layout";
import ProtectedRoute from "./components/ProtectedRoute";
import Login from "./pages/Login";
import CommandCenter from "./pages/CommandCenter";
import DecisionStudio from "./pages/DecisionStudio";
import DecisionDetail from "./pages/DecisionDetail";
import ScopedInbox from "./pages/ScopedInbox";
import ManagerOperations from "./pages/ManagerOperations";
import AdminConsole from "./pages/AdminConsole";

export default function App() {
  return (
    <AppErrorBoundary>
      <ThemeProvider>
        <AuthProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/login" element={<Login />} />

              <Route
                element={
                  <ProtectedRoute>
                    <Layout />
                  </ProtectedRoute>
                }
              >
                <Route path="/command" element={<CommandCenter />} />
                <Route
                  path="/decisions/new"
                  element={
                    <ProtectedRoute allowedRoles={["admin", "manager"]}>
                      <DecisionStudio />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/operations"
                  element={
                    <ProtectedRoute allowedRoles={["admin", "manager"]}>
                      <ManagerOperations />
                    </ProtectedRoute>
                  }
                />
                <Route path="/decisions/:id" element={<DecisionDetail />} />
                <Route path="/my-ripples" element={<ScopedInbox />} />
                <Route
                  path="/admin"
                  element={
                    <ProtectedRoute allowedRoles={["admin"]}>
                      <AdminConsole />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/admin-panel"
                  element={<Navigate to="/admin" replace />}
                />
              </Route>

              <Route path="*" element={<Navigate to="/command" replace />} />
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </ThemeProvider>
    </AppErrorBoundary>
  );
}
