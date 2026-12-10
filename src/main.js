import './styles.css';
import { App } from './app.js';
import { Shell } from './ui/Shell.js';
import { toast } from './ui/dom.js';

const app = new App();
document.getElementById('app').append(Shell(app));
// scripted demo film: development only, its assets are not part of the build
if (import.meta.env.DEV && new URLSearchParams(location.search).has('demo')) import('./demo/director.js').then((m) => m.startDemo(app));
else app.init().catch((err) => { console.error(err); toast(`Could not start: ${err.message}`, 'error'); });

window.addEventListener('beforeunload', () => { if (app.paintDirty) app.saveSketch(); });
window.__TERRABANANA__ = app;       // handy in the console
