import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';
import { initializeTheme } from './theme';
import { initializePwaInstallPrompt } from './pwaInstall';

initializeTheme();
initializePwaInstallPrompt();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
