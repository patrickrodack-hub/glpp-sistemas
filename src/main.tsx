import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

// Clear any one-shot stale-asset recovery flag once the bundle boots cleanly
try {
  window.sessionStorage.removeItem('grafikaos_asset_recovery');
} catch {
  // Ignore sessionStorage restrictions
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
