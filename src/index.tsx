import { render } from 'ink';
import App from './App.js';
import { session } from './core/session.js';

void session.ensureReady();
render(<App />);
