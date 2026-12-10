import './styles.css';
import { App } from './app.js';
import { Shell } from './ui/Shell.js';
import { toast } from './ui/dom.js';

const app = new App();
document.getElementById('app').append(Shell(app));
app.init().catch((err) => { console.error(err); toast(`Could not start: ${err.message}`, 'error'); });

window.addEventListener('beforeunload', () => { if (app.paintDirty) app.saveSketch(); });
window.__TERRABANANA__ = app;       // handy in the console
