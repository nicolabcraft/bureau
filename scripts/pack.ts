/*
 * `bun run pack`: bundles src/main.ts into the single file `bureau.js`,
 * copies skills/<name>.md into `provides.skills`, writes the file's SHA-256
 * into `artifacts.any.sha256` and checks the result against Boite's limits.
 * Upload bureau.js unchanged at the URL `artifacts.any.url` names.
 *
 * Once that URL serves a file (the version is released), the manifest keeps
 * that file's SHA-256: Boite downloads the URL and compares, so a manifest
 * that describes a newer local build breaks every install from `main`.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { manifestProblems } from './check-manifest';

export const SKILLS = ['bureau-chef', 'bureau-manager', 'bureau-agent'] as const;
const root = join(import.meta.dir, '..');

export interface SkillFile {
  description: string;
  body: string;
}

const unquote = (value: string): string => value.replace(/^(["'])(.*)\1$/s, '$2').trim();

/** Splits a SKILL.md into its `description:` front matter line and the body without front matter. */
export function parseSkill(name: string, text: string): SkillFile {
  const normal = text.replace(/\r\n/g, '\n');
  const match = /^---\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(normal);
  if (!match) throw new Error(`skills/${name}.md : le front matter (--- ... ---) manque.`);
  const lines = match[1]!.split('\n');
  const at = lines.findIndex((line) => /^description:/.test(line));
  if (at < 0) throw new Error(`skills/${name}.md : la ligne « description: » manque dans le front matter.`);
  let description = lines[at]!.slice('description:'.length).trim();
  if (/^[>|][+-]?$/.test(description) || description === '') {
    // A folded or literal block: the indented lines that follow.
    const block: string[] = [];
    for (let index = at + 1; index < lines.length && /^\s+\S/.test(lines[index]!); index++) block.push(lines[index]!.trim());
    description = block.join(' ');
  } else {
    description = unquote(description);
  }
  if (description === '') throw new Error(`skills/${name}.md : la description est vide.`);
  const body = normal.slice(match[0].length).replace(/^\n+/, '').trimEnd();
  if (body === '') throw new Error(`skills/${name}.md : le texte du skill est vide.`);
  return { description, body: `${body}\n` };
}

/**
 * The SHA-256 of the file already published at `url`, null when nothing is there yet (a version not
 * released) or when the URL cannot be reached (offline: the local build is used, with a warning).
 * Only an https address is read. `get` is there for the tests.
 */
export async function publishedSha256(url: string, get: (url: string) => Promise<Response> = (address) => fetch(address, { redirect: 'follow' })): Promise<string | null> {
  if (!url.startsWith('https://')) {
    console.warn(`Avertissement : ${url} n'est pas en https, la somme du bureau.js local est utilisée.`);
    return null;
  }
  try {
    const response = await get(url);
    if (response.status === 404) return null;
    if (!response.ok) {
      console.warn(`Avertissement : ${url} répond ${response.status}, la somme du bureau.js local est utilisée.`);
      return null;
    }
    return createHash('sha256').update(new Uint8Array(await response.arrayBuffer())).digest('hex');
  } catch (error) {
    console.warn(`Avertissement : ${url} injoignable (${error instanceof Error ? error.message : String(error)}), la somme du bureau.js local est utilisée.`);
    return null;
  }
}

if (import.meta.main) {
  const manifestPath = join(root, 'boite-plugin.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
    schema: number;
    runtime?: string;
    executable?: string;
    artifacts: { any: { url: string; sha256: string } };
    provides: { skills?: { name: string; description: string; body: string }[] };
  };
  if (manifest.schema !== 2 || manifest.runtime !== 'bun' || !manifest.executable) {
    console.error('boite-plugin.json doit être en schema 2, runtime bun, avec un executable.');
    process.exit(1);
  }

  const outfile = `${manifest.executable}.js`;
  const build = Bun.spawnSync([process.execPath, 'build', 'src/main.ts', '--target', 'bun', '--outfile', outfile], { cwd: root, stdout: 'inherit', stderr: 'inherit' });
  if (build.exitCode !== 0) {
    console.error('bun build a échoué.');
    process.exit(1);
  }

  const skills: { name: string; description: string; body: string }[] = [];
  for (const name of SKILLS) {
    const path = join(root, 'skills', `${name}.md`);
    if (!existsSync(path)) {
      console.warn(`Avertissement : skills/${name}.md est absent, le skill ${name} n'est pas dans le manifeste.`);
      continue;
    }
    try {
      const skill = parseSkill(name, readFileSync(path, 'utf8'));
      skills.push({ name, description: skill.description, body: skill.body });
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(1);
    }
  }
  manifest.provides.skills = skills;
  const built = createHash('sha256').update(readFileSync(join(root, outfile))).digest('hex');
  const published = await publishedSha256(manifest.artifacts.any.url);
  if (published !== null && published !== built) {
    console.warn(`Avertissement : ${outfile} diffère de celui déjà publié à ${manifest.artifacts.any.url}.`);
    console.warn('Le manifeste garde la somme publiée. Pour publier ce bureau.js, monter la version (voir wiki/Developpement.md).');
  }
  manifest.artifacts.any.sha256 = published ?? built;

  const text = `${JSON.stringify(manifest, null, 2)}\n`;
  const problems = manifestProblems(text);
  if (problems.length > 0) {
    for (const problem of problems) console.error(problem);
    console.error('Manifeste non écrit.');
    process.exit(1);
  }
  writeFileSync(manifestPath, text);
  console.log(`${outfile} : sha256 ${built}`);
  if (manifest.artifacts.any.sha256 !== built) console.log(`Manifeste : sha256 ${manifest.artifacts.any.sha256} (bureau.js publié)`);
  console.log(`Manifeste mis à jour : ${skills.length}/${SKILLS.length} skills.`);
}
