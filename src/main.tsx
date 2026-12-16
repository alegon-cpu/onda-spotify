import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './lib/move';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import '@fontsource-variable/inter';
import '@fontsource-variable/fraunces/soft.css';
import './styles.css';
import './lib/backButton';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary whole>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
