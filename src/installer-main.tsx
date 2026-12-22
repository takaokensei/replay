import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { ReplayInstallerView } from './components/ReplayInstallerView';

const params = new URLSearchParams(window.location.search);
const forcedTheme = params.get('theme');
if (
  forcedTheme === 'dark' ||
  (!forcedTheme &&
    window.matchMedia &&
    window.matchMedia('(prefers-color-scheme: dark)').matches)
) {
  document.documentElement.classList.add('dark');
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ReplayInstallerView />
  </StrictMode>
);
