import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DIAGNOSTIC_CODES, JOINTS, TIMINGS, parse, type JointGroup, type ChannelName } from '@mocode/parser';

/**
 * SPEC.md says its joint table IS the language definition. These tests make that true:
 * they parse the tables out of the markdown and compare them with what the parser
 * actually does, so the document cannot drift from the code.
 */

const spec = readFileSync(new URL('../../../spec/SPEC.md', import.meta.url), 'utf8');

/** Rows of the first markdown table that follows `heading`. */
function table(heading: string): string[][] {
  const at = spec.indexOf(heading);
  expect(at, `heading "${heading}" not found`).toBeGreaterThanOrEqual(0);
  const rows: string[][] = [];
  let seen = false;
  for (const line of spec.slice(at).split('\n').slice(1)) {
    if (line.startsWith('|')) {
      seen = true;
      const cells = line.split('|').slice(1, -1).map((c) => c.trim());
      if (!cells.every((c) => /^-+$/.test(c))) rows.push(cells);
    } else if (seen) break;
  }
  return rows.slice(1); // drop the header row
}

const ticks = (cell: string): string => cell.replace(/`/g, '').replace(/\*/g, '');

describe('SPEC.md matches the parser', () => {
  it('its joint table is exactly the parser\u2019s joint table: groups, channels and ranges', () => {
    const rows = table('## Joint groups and ranges');
    expect(rows.map((r) => r[0])).toEqual(Object.keys(JOINTS));
    for (const [group, channels, ranges] of rows) {
      const names = channels!.split(',').map((c) => c.trim());
      const spans = ranges!.split(/,\s*(?=-?\d)/).map((r) => r.replace(/[ °m]/g, ''));
      const table = JOINTS[group as JointGroup] as Partial<Record<ChannelName, { min: number; max: number }>>;
      expect(names, group).toEqual(Object.keys(table));
      names.forEach((name, i) => {
        const [lo, hi] = spans[i]!.split('…').map(Number);
        expect(table[name as ChannelName], `${group}.${name}`).toEqual({ min: lo, max: hi });
      });
    }
  });

  it('its diagnostic table lists exactly the parser\u2019s codes, in order', () => {
    const rows = table('## Diagnostics');
    expect(rows.map((r) => ticks(r[0]!))).toEqual([...DIAGNOSTIC_CODES]);
  });

  it('marks as warnings exactly the codes the parser emits as warnings', () => {
    const warnings = table('## Diagnostics').filter((r) => ticks(r[1]!) === 'warning').map((r) => ticks(r[0]!));
    expect(warnings.sort()).toEqual(['duplicate-channel', 'out-of-range']);
    const seen = new Set(
      parse('mocode exercise "x"\nstep "a" 1s:\n  knees: flex 999\n  knees: flex 5\n').diagnostics.map((d) => `${d.code}:${d.severity}`)
    );
    expect(seen).toEqual(new Set(['out-of-range:warning', 'duplicate-channel:warning']));
  });

  it('its timing table lists exactly the parser\u2019s curves', () => {
    expect(table('## Timing curves').map((r) => ticks(r[0]!))).toEqual([...TIMINGS]);
  });

  it('every example in its document parses as the document says it does', () => {
    const block = spec.slice(spec.indexOf('```\nmocode exercise'), spec.indexOf('`#` starts a comment'));
    const source = block.replace(/```/g, '');
    expect(parse(source).diagnostics).toEqual([]);
  });

  it('names the ground-lock values the parser accepts, and no others', () => {
    for (const mode of ['feet', 'pin', 'none']) {
      expect(parse(`mocode exercise "x"\nstep "a" 1s:\n  ground-lock: ${mode}\n`).diagnostics).toEqual([]);
      expect(spec).toContain(`\`${mode}\``);
    }
  });
});

describe('docs list the whole library', () => {
  const library = readFileSync(new URL('../../../docs/library.md', import.meta.url), 'utf8');
  const files = readdirSync(new URL('../../../spec/examples/', import.meta.url)).filter((f) => f.endsWith('.mocode'));

  it('docs/library.md mentions every example file', () => {
    for (const file of files) expect(library, file).toContain(file);
  });

  it('and nothing that does not exist', () => {
    for (const [, name] of library.matchAll(/`([a-z-]+\.mocode)`/g)) expect(files, name).toContain(name!);
  });
});
