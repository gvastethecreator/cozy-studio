import App from './App';
import { mountStudioFrontend } from './components/shell/mountStudioFrontend';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Could not find root element to mount to');
}

void mountStudioFrontend(rootElement, App);
