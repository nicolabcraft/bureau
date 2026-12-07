// Types of ui/index.js for the tests (Boite loads the .js file alone).

export const FIRST_PORT: number;
export const PROBED_PORTS: number;
export const PROBE_MS: number;
export const TAB_ID: string;
export function viewUrl(port: number): string;
export function isHello(data: unknown): boolean;

export interface MountEnv {
  document: { createElement(tag: string): any };
  window: { addEventListener(type: 'message', handler: (event: any) => void): void; removeEventListener(type: 'message', handler: (event: any) => void): void };
  setTimeout(run: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
}
export function createMount(env: MountEnv): (element: any) => () => void;

export default function activate(boite: {
  ui: {
    addPanelTab(spec: { id: string; title: string; icon?: string; mount: (element: any) => (() => void) | void }): () => void;
    addButton(spec: { id: string; slot: string; label: string; icon?: string; onClick: () => void }): () => void;
    addCommand(spec: { id: string; title: string; onRun: () => void }): () => void;
    openPanelTab(id: string): void;
  };
}): void;
