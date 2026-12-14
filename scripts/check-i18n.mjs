#!/usr/bin/env node
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const arabic = /\p{Script=Arabic}/u;
const sourceExtension = /\.(?:[cm]?[jt]sx?)$/i;
const allowedFiles = new Set([
  'lib/data/seed.ts',
  'lib/data/seed.ar.ts',
  'lib/data/seed.en.ts',
  'lib/integrations/jira.ts',
  'lib/crypto/deviceLabel.ts',
  'lib/typography.ts',
  'lib/search/normalize.ts',
]);

export function findArabicLiterals(source, filename = 'source.tsx') {
  const kind = /\.[jt]sx$/i.test(filename) ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const file = ts.createSourceFile(filename, source, ts.ScriptTarget.Latest, true, kind);
  const findings = [];
  function visit(node) {
    if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) ||
         ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node) ||
         ts.isJsxText(node)) && arabic.test(node.text)) {
      const { line, character } = file.getLineAndCharacterOfPosition(node.getStart(file));
      findings.push({ line: line + 1, column: character + 1, text: node.text.replace(/\s+/g, ' ').trim() });
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  return findings;
}

export async function scanTree(root) {
  const findings = [];
  async function walk(relative) {
    const entries = await readdir(path.join(root, relative), { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name, 'en'));
    for (const entry of entries) {
      const name = path.posix.join(relative, entry.name);
      if (entry.isDirectory()) await walk(name);
      else if (entry.isFile() && sourceExtension.test(name) && !allowedFiles.has(name)) {
        const source = await readFile(path.join(root, name), 'utf8');
        findings.push(...findArabicLiterals(source, name).map(finding => ({ file: name, ...finding })));
      }
    }
  }
  for (const directory of ['app', 'components', 'lib']) await walk(directory);
  return findings;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const findings = await scanTree(process.cwd());
  for (const finding of findings) {
    console.error(`${finding.file}:${finding.line}:${finding.column}: ${finding.text}`);
  }
  if (findings.length) {
    console.error(`Found ${findings.length} Arabic literals outside the allowed demo data, Jira aliases and legacy device labels.`);
    process.exitCode = 1;
  } else console.log('No Arabic literals found outside the allowed files.');
}
