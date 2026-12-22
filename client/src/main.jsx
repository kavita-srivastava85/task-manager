import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './index.css';
import { setToken } from './api.js';
import { consumePortalLaunchTokenFromUrl } from './portalLaunch.js';

async function boot() {
  const launch = await consumePortalLaunchTokenFromUrl();
  if (launch?.ok && launch.token) {
    setToken(launch.token);
  }
  createRoot(document.getElementById('root')).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

boot();
