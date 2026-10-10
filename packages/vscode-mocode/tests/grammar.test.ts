import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { hasErrors, parse } from '@mocode/parser';

const root = new URL('../../../', import.meta.url);
const grammar = JSON.parse(readFileSync(new URL('packages/vscode-mocode/syntaxes/mocode.tmLanguage.json', root), 'utf8'));

interface Rule { match?: string; begin?: string; end?: string; patterns?: Rule[] }
const rules = grammar.repository as Record<string, Rule>;

function regexes(rule: Rule): string[] {
  return [rule.match, rule.begin, rule.end, ...(rule.patterns ?? []).flatMap(regexes)].filter(
    (r): r is string => typeof r === 'string'
  );
}

describe('TextMate grammar', () => {
  it('is a source.mocode grammar', () => {
    expect(grammar.scopeName).toBe('source.mocode');
  });

  it('has only patterns that compile as regular expressions', () => {
    for (const rule of Object.values(rules)) {
      for (const source of regexes(rule)) expect(() => new RegExp(source)).not.toThrow();
    }
  });

  const hit = (name: string, line: string) => new RegExp(rules[name]!.match ?? rules[name]!.begin!).exec(line);

  it('recognises step lines with and without a timing', () => {
    expect(hit('step', 'step "Descend" 1.6s settle:')?.[4]).toBe('settle');
    expect(hit('step', 'step "Hold" 2s:')).not.toBeNull();
    expect(hit('step', '  knees: flex 10')).toBeNull();
  });

  it('recognises joint lines, with and without a side', () => {
    expect(hit('joint', '  knees: flex 92')?.[3]).toBe('knees');
    expect(hit('joint', '  left.shoulders: abduct 90')?.[1]).toBe('left');
    expect(hit('joint', '  right.hips: flex 80')?.[3]).toBe('hips');
    expect(hit('joint', '  banana: flex 1')).toBeNull();
  });

  it('knows every action word the parser accepts', () => {
    const actions = rules['joint']!.patterns![0]!.match!;
    for (const word of ['flex', 'extend', 'rotate', 'abduct', 'adduct', 'dorsiflex', 'plantarflex']) {
      expect(new RegExp(actions).test(word)).toBe(true);
    }
  });

  it('knows every timing curve the parser accepts', () => {
    const step = rules['step']!.match!;
    for (const timing of ['settle', 'drive', 'flow', 'snap', 'linear']) {
      expect(new RegExp(step).test(`step "x" 1s ${timing}:`)).toBe(true);
    }
  });
});

describe('spec examples', () => {
  const dir = new URL('spec/examples/', root);
  const files = readdirSync(dir).filter((f) => f.endsWith('.mocode'));

  it('ships the six documented examples', () => {
    expect(files.sort()).toEqual([
      'deadlift.mocode',
      'jumping-jacks.mocode',
      'lateral-raise.mocode',
      'march-in-place.mocode',
      'single-arm-raise.mocode',
      'squat.mocode'
    ]);
  });

  for (const file of files) {
    it(`${file} parses with no diagnostics at all`, () => {
      const doc = parse(readFileSync(new URL(file, dir), 'utf8'));
      expect(doc.diagnostics).toEqual([]);
      expect(hasErrors(doc)).toBe(false);
    });
  }
});
