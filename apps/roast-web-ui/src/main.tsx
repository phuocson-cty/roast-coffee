import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './theme/theme.css';
import './theme/settings.css';
import { App } from './app/App';
import { applyTheme, loadTheme } from './theme/tokens';

// Before the first paint, so there is no flash of the wrong colours; App keeps them in step afterwards.
const theme = loadTheme(window.localStorage);
applyTheme(document.documentElement, theme);
document.documentElement.dataset.theme = theme;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
