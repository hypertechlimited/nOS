import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { initServiceWorkerUpdates } from './lib/swUpdates';
import './styles/index.css';

initServiceWorkerUpdates();

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
