import '@fontsource-variable/inter';
import './index.css';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { AuthProvider } from '@/context/AuthContext';
import { EngineProvider } from '@/context/EngineContext';
import { GamesProvider } from '@/context/GamesContext';
import { SettingsProvider } from '@/context/SettingsContext';
import { ToastProvider } from '@/context/ToastContext';

createRoot(document.getElementById('root')!).render(
  <BrowserRouter>
    <ToastProvider>
      <SettingsProvider>
        <EngineProvider>
          <AuthProvider>
            <GamesProvider>
              <App />
            </GamesProvider>
          </AuthProvider>
        </EngineProvider>
      </SettingsProvider>
    </ToastProvider>
  </BrowserRouter>,
);

// PWA service worker (production build only)
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      /* offline shell is optional */
    });
  });
}
