import "@fontsource-variable/inter";
import "./index.css";
import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { createRoot } from "react-dom/client";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { AuthProvider } from "@/context/AuthContext";
import { EngineProvider } from "@/context/EngineContext";
import { GamesProvider } from "@/context/GamesContext";
import { SettingsProvider } from "@/context/SettingsContext";
import { ToastProvider } from "@/context/ToastContext";
import { queryClient } from "@/lib/query";
import { installGlobalErrorHandlers } from "@/lib/telemetry";
import { router } from "./router";

installGlobalErrorHandlers();

createRoot(document.getElementById("root")!).render(
  <ErrorBoundary>
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <SettingsProvider>
          <EngineProvider>
            <AuthProvider>
              <GamesProvider>
                <RouterProvider router={router} />
              </GamesProvider>
            </AuthProvider>
          </EngineProvider>
        </SettingsProvider>
      </ToastProvider>
    </QueryClientProvider>
  </ErrorBoundary>,
);

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {
      /* offline shell is optional */
    });
  });
}
