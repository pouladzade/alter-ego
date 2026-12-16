import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';

// The Cortex token layer is imported first so every component style can map
// onto it. Space Grotesk, Inter and IBM Plex Mono are self-hosted through
// @fontsource (no CDN links).
import './styles/tokens.css';
import '@fontsource/space-grotesk';
import '@fontsource/inter';
import '@fontsource/ibm-plex-mono';
import './styles.css';
import './styles/cortex.css';
import './styles/screens.css';

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root element #root not found');
}

createRoot(rootEl).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
