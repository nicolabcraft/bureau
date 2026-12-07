import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/* talk.js, journal.js and dialog.js only declare at load: run each alone and read the names the journal contract needs. */
const read = (name: string) => readFileSync(join(import.meta.dir, '..', 'web', 'pixel', name), 'utf8');
const take = <T>(file: string, expr: string): T => new Function(`${read(file)}\nreturn ${expr};`)() as T;

type Tab = { id: string; label: string };
const talkKind = take<(conv: { kind: string; council?: boolean }) => string>('talk.js', 'talkKind');
const jrn = take<{ tabs: Tab[]; groupOf: Record<string, string>; label: Record<string, string>; colour: Record<string, string>; counts: Record<string, number>; css: string }>(
  'journal.js',
  '{ tabs: jrnTabs, groupOf: jrnGroupOf, label: jrnKindLabel, colour: jrnKindColour, counts: jrnCounts, css: jrnCss }',
);
const dbxLabels = take<Record<string, string>>('dialog.js', 'dbxLabels');

describe('talkKind', () => {
  test('an exchange of the council room is logged as seance', () => {
    expect(talkKind({ kind: 'chat', council: true })).toBe('seance');
  });

  test('every other conversation keeps its kind', () => {
    expect(talkKind({ kind: 'chat' })).toBe('chat');
    expect(talkKind({ kind: 'chat', council: false })).toBe('chat');
    expect(talkKind({ kind: 'delegate', council: false })).toBe('delegate');
  });
});

describe('the journal tabs', () => {
  test('are Tout, Travail, Papotage, Séance, Alertes, in this order', () => {
    expect(jrn.tabs.map((t) => t.label)).toEqual(['Tout', 'Travail', 'Papotage', 'Séance', 'Alertes']);
  });

  test('a council exchange goes to the Séance tab, a chatter to Papotage', () => {
    expect(jrn.groupOf[talkKind({ kind: 'chat', council: true })]).toBe('seance');
    expect(jrn.groupOf[talkKind({ kind: 'chat' })]).toBe('papotage');
  });

  test('every kind has a group with a tab, a label, a colour and a dialog label', () => {
    const tabs = new Set(jrn.tabs.map((t) => t.id));
    for (const [kind, group] of Object.entries(jrn.groupOf)) {
      expect(tabs.has(group)).toBe(true);
      expect(jrn.label[kind]).toBeTruthy();
      expect(jrn.colour[kind]).toMatch(/^#[0-9A-F]{6}$/);
      expect(dbxLabels[kind]).toBeTruthy();
    }
    expect(dbxLabels.seance).toBe('Séance');
  });

  test('every tab has a count, and every tab but Tout hides the lines of the other groups', () => {
    expect(Object.keys(jrn.counts).sort()).toEqual(jrn.tabs.map((t) => t.id).sort());
    for (const t of jrn.tabs) {
      if (t.id === 'tout') continue;
      expect(jrn.css.includes(`.jrn-liste[data-o=${t.id}] .jrn-l:not(.jrn-g-${t.id})`)).toBe(true);
    }
  });
});
