import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { ReaderConnectionProvider } from './components/TamuConnection';
import { registerServiceWorker } from './pwa';
import './styles.css';

registerServiceWorker();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ReaderConnectionProvider><App /></ReaderConnectionProvider>
  </StrictMode>,
);
