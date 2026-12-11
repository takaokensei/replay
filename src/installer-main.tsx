import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import './index.css';
import { ReplayInstallerView } from './components/ReplayInstallerView';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ReplayInstallerView />
  </StrictMode>
);
