import { describe, expect, test } from 'bun:test';
import activate, { createMount, FIRST_PORT, isHello, PROBE_MS, PROBED_PORTS, TAB_ID, viewUrl } from '../ui/index.js';

/** Just enough of the DOM for ui/index.js. */
class FakeElement {
  style: Record<string, string> = {};
  children: FakeElement[] = [];
  parent: FakeElement | null = null;
  attributes: Record<string, string> = {};
  listeners: Record<string, (() => void)[]> = {};
  textContent = '';
  src = '';
  title = '';
  type = '';
  /** An iframe's window: a distinct object per element. */
  contentWindow = {};
  constructor(public tag: string) {}
  append(...elements: FakeElement[]) {
    for (const element of elements) {
      element.parent = this;
      this.children.push(element);
    }
  }
  remove() {
    if (this.parent) this.parent.children = this.parent.children.filter((child) => child !== this);
    this.parent = null;
  }
  replaceChildren(...elements: FakeElement[]) {
    for (const child of this.children) child.parent = null;
    this.children = [];
    this.append(...elements);
  }
  setAttribute(name: string, value: string) {
    this.attributes[name] = value;
  }
  addEventListener(type: string, handler: () => void) {
    (this.listeners[type] ??= []).push(handler);
  }
  click() {
    for (const handler of this.listeners.click ?? []) handler();
  }
  /** Every text below this element, one entry per element that has some. */
  texts(): string[] {
    return [...(this.textContent ? [this.textContent] : []), ...this.children.flatMap((child) => child.texts())];
  }
}

function setup() {
  const handlers = new Set<(event: unknown) => void>();
  const timers: { run: () => void; ms: number; cleared: boolean }[] = [];
  const env = {
    document: { createElement: (tag: string) => new FakeElement(tag) },
    window: {
      addEventListener: (_type: 'message', handler: (event: unknown) => void) => void handlers.add(handler),
      removeEventListener: (_type: 'message', handler: (event: unknown) => void) => void handlers.delete(handler),
    },
    setTimeout: (run: () => void, ms: number) => {
      timers.push({ run, ms, cleared: false });
      return timers.length - 1;
    },
    clearTimeout: (id: unknown) => {
      if (typeof id === 'number' && timers[id]) timers[id].cleared = true;
    },
  };
  const element = new FakeElement('div');
  const cleanup = createMount(env)(element);
  const frames = () => element.children.filter((child) => child.tag === 'iframe');
  const post = (event: unknown) => {
    for (const handler of handlers) handler(event);
  };
  const expire = () => {
    const timer = timers.at(-1)!;
    if (!timer.cleared) timer.run();
  };
  return { element, cleanup, frames, post, expire, handlers, timers };
}

describe('ui/index.js', () => {
  test('adds a panel tab, a button at the foot of the sidebar and a palette row, both opening the tab', () => {
    const added: Record<string, any> = {};
    const opened: string[] = [];
    activate({
      ui: {
        addPanelTab: (spec) => ((added.tab = spec), () => {}),
        addButton: (spec) => ((added.button = spec), () => {}),
        addCommand: (spec) => ((added.command = spec), () => {}),
        openPanelTab: (id) => void opened.push(id),
      },
    });
    expect(added.tab).toMatchObject({ id: TAB_ID, title: 'Bureau' });
    expect(added.button).toMatchObject({ id: TAB_ID, slot: 'sidebar', label: 'Bureau' });
    expect(added.button.icon.startsWith('<svg')).toBe(true);
    expect(added.command.title).toBe('Bureau : ouvrir la vue');
    added.button.onClick();
    added.command.onRun();
    expect(opened).toEqual([TAB_ID, TAB_ID]);
  });

  test('the tab probes the first ports of the service in hidden, sandboxed frames', () => {
    const { frames, timers } = setup();
    expect(frames().map((frame) => frame.src)).toEqual(Array.from({ length: PROBED_PORTS }, (_, i) => viewUrl(FIRST_PORT + i)));
    expect(viewUrl(FIRST_PORT)).toBe('http://127.0.0.1:47317/');
    for (const frame of frames()) {
      expect(frame.attributes.sandbox).toBe('allow-scripts allow-same-origin');
      expect(frame.style.display).not.toBe('block');
    }
    expect(timers.at(-1)!.ms).toBe(PROBE_MS);
  });

  test('the frame whose page says hello from its own origin is shown, the others go', () => {
    const { element, frames, post, timers } = setup();
    const third = frames()[2]!;
    post({ data: { bureau: 'ready' }, source: third.contentWindow, origin: `http://127.0.0.1:${FIRST_PORT + 2}` });
    expect(frames()).toEqual([third]);
    expect(third.style.display).toBe('block');
    expect(element.children.find((child) => child.tag === 'div')!.style.display).toBe('none');
    expect(timers.at(-1)!.cleared).toBe(true);
  });

  test('a hello from another origin, another window or another shape is ignored', () => {
    const { frames, post } = setup();
    const first = frames()[0]!;
    post({ data: { bureau: 'ready' }, source: first.contentWindow, origin: 'http://127.0.0.1:9999' });
    post({ data: { bureau: 'ready' }, source: {}, origin: `http://127.0.0.1:${FIRST_PORT}` });
    post({ data: 'ready', source: first.contentWindow, origin: `http://127.0.0.1:${FIRST_PORT}` });
    expect(frames()).toHaveLength(PROBED_PORTS);
    expect(first.style.display).not.toBe('block');
    expect(isHello({ bureau: 'ready' })).toBe(true);
    expect(isHello(null)).toBe(false);
  });

  test('without an answer the tab says how to open Bureau, and Réessayer probes again', () => {
    const { element, frames, expire } = setup();
    expire();
    expect(frames()).toEqual([]);
    const texts = element.texts().join('\n');
    expect(texts).toContain('Bureau ne répond pas.');
    expect(texts).toContain('/bureau');
    const retry = element.children[0]!.children.find((child) => child.tag === 'button')!;
    expect(retry.textContent).toBe('Réessayer');
    retry.click();
    expect(frames()).toHaveLength(PROBED_PORTS);
  });

  test('closing the tab removes the frames, the listener and the timer', () => {
    const { element, cleanup, handlers, timers } = setup();
    cleanup();
    expect(element.children).toEqual([]);
    expect(handlers.size).toBe(0);
    expect(timers.at(-1)!.cleared).toBe(true);
  });
});
