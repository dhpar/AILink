import { render } from 'ink';
import App from './App.js';
import { session } from './core/session.js';

void session.ensureReady();
// Alternate screen gives the TUI a fixed viewport with no scrollback, so the
// layout can pin the header, input, and context sidebar while chat scrolls.
render(<App />, { alternateScreen: true });
