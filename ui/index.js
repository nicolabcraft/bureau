// Bureau inside Boite's window (`provides.ui.script` of boite-plugin.json).
//
// A button at the foot of the sidebar and a row of the command palette open the office view in a
// tab of the right panel, with no agent in between: opening the view spends no tokens. The /bureau
// slash command stays for the phone, where this tab cannot reach the service.
//
// The view is the page the Bureau service serves on 127.0.0.1. The service takes the first free
// port from FIRST_PORT, so the tab loads the first PROBED_PORTS ports in hidden frames and keeps the
// one whose page says it is Bureau (a postMessage from web/pixel/shell.html). Boite's desktop window
// allows frames from http://127.0.0.1:* (its frame-src) but no fetch there, hence frames.
//
// Boite imports this file as one module from a blob: URL, on every client of the core: no import,
// and code that runs on Safari 15.4 and Chrome 111. Boite calls the default export once.

export const FIRST_PORT = 47317;
export const PROBED_PORTS = 10;
/** How long the probes may take before the tab says the service does not answer. */
export const PROBE_MS = 6000;
export const TAB_ID = 'bureau';

const ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="3" width="14" height="18" rx="1.5"/><path d="M9 7h2M13 7h2M9 11h2M13 11h2M9 15h2M13 15h2M11 21v-3h2v3"/></svg>';

const TEXT = {
  label: 'Bureau',
  command: 'Bureau : ouvrir la vue',
  opening: 'Ouverture de Bureau...',
  silent: 'Bureau ne répond pas.',
  help: 'La vue s\'ouvre dans l\'application Boite de l\'ordinateur où tourne Bureau. Vérifie que le plugin est démarré (Réglages > Plugins > Bureau), ou tape /bureau dans une conversation.',
  retry: 'Réessayer',
};

/** The address of the view on one port. */
export const viewUrl = (port) => 'http://127.0.0.1:' + port + '/';

/** Whether a message is the hello of a Bureau page. */
export const isHello = (data) => typeof data === 'object' && data !== null && data.bureau === 'ready';

/**
 * The tab's `mount`, on the given window (the real one in Boite, a fake in the tests).
 * It returns a cleanup that removes the frames, the listener and the timer.
 */
export function createMount(env) {
  return function mount(element) {
    const doc = env.document;
    let frames = [];
    let timer = null;
    let settled = false;

    element.style.padding = '0';
    element.style.overflow = 'hidden';
    element.style.position = 'relative';

    const status = doc.createElement('div');
    status.style.cssText = 'padding:16px;display:flex;flex-direction:column;gap:10px;align-items:flex-start';
    element.append(status);

    const say = (lines, withRetry) => {
      status.replaceChildren();
      for (const line of lines) {
        const p = doc.createElement('p');
        p.style.margin = '0';
        p.textContent = line;
        status.append(p);
      }
      if (withRetry) {
        const button = doc.createElement('button');
        button.type = 'button';
        // Colors of the theme around it: Boite's own variables are not a stable API.
        button.style.cssText = 'padding:4px 12px;border:1px solid currentColor;border-radius:6px;background:transparent;color:inherit;font:inherit;cursor:pointer';
        button.textContent = TEXT.retry;
        button.addEventListener('click', probe);
        status.append(button);
      }
      status.style.display = 'flex';
    };

    const dropFrames = (keep) => {
      for (const entry of frames) if (entry !== keep) entry.frame.remove();
      frames = keep ? [keep] : [];
    };

    const onMessage = (event) => {
      if (settled || !isHello(event.data)) return;
      const entry = frames.find((candidate) => candidate.frame.contentWindow === event.source);
      if (!entry || event.origin !== 'http://127.0.0.1:' + entry.port) return;
      settled = true;
      env.clearTimeout(timer);
      dropFrames(entry);
      status.style.display = 'none';
      entry.frame.style.display = 'block';
    };

    function probe() {
      settled = false;
      env.clearTimeout(timer);
      dropFrames(null);
      say([TEXT.opening], false);
      for (let offset = 0; offset < PROBED_PORTS; offset++) {
        const port = FIRST_PORT + offset;
        const frame = doc.createElement('iframe');
        frame.title = TEXT.label;
        // The view needs its scripts and its own origin (fetch, events); nothing else, so it cannot
        // move Boite's window or open popups.
        frame.setAttribute('sandbox', 'allow-scripts allow-same-origin');
        frame.style.cssText = 'display:none;width:100%;height:100%;border:0';
        frame.src = viewUrl(port);
        element.append(frame);
        frames.push({ port, frame });
      }
      timer = env.setTimeout(() => {
        if (settled) return;
        settled = true;
        dropFrames(null);
        say([TEXT.silent, TEXT.help], true);
      }, PROBE_MS);
    }

    env.window.addEventListener('message', onMessage);
    probe();

    return () => {
      settled = true;
      env.clearTimeout(timer);
      env.window.removeEventListener('message', onMessage);
      dropFrames(null);
      status.remove();
    };
  };
}

export default function activate(boite) {
  const open = () => boite.ui.openPanelTab(TAB_ID);
  // The real window, read when the tab opens.
  const browser = () => ({
    document,
    window,
    setTimeout: (run, ms) => window.setTimeout(run, ms),
    clearTimeout: (id) => window.clearTimeout(id),
  });
  boite.ui.addPanelTab({ id: TAB_ID, title: TEXT.label, icon: ICON, mount: (element) => createMount(browser())(element) });
  boite.ui.addButton({ id: TAB_ID, slot: 'sidebar', label: TEXT.label, icon: ICON, onClick: open });
  boite.ui.addCommand({ id: TAB_ID, title: TEXT.command, onRun: open });
}
