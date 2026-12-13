/**
 * Fase 3: flatten/unflatten engine contract tests.
 */
import { describe, expect, it } from 'vitest';
import {
  flattenRecord,
  joinPath,
  splitPath,
  unflattenEntries,
} from './flatten.js';

describe('path escaping', () => {
  it('round-trips separators and backslashes inside keys', () => {
    const segments = ['a.b', 'c\\d', 'plain'];
    const joined = joinPath(segments, '.');
    expect(joined).toBe('a\\.b.c\\\\d.plain');
    expect(splitPath(joined, '.')).toEqual(segments);
  });

  it('supports custom separators', () => {
    const joined = joinPath(['a_b', 'c'], '_');
    expect(joined).toBe('a\\_b_c');
    expect(splitPath(joined, '_')).toEqual(['a_b', 'c']);
  });
});

describe('flattenRecord', () => {
  it('flattens nested objects with dot paths in document order', () => {
    const flat = flattenRecord({ name: 'Alice', address: { city: 'Amsterdam', postcode: '1011AB' } });
    expect(flat.entries.map((e) => e.path)).toEqual(['name', 'address.city', 'address.postcode']);
    expect(flat.entries.map((e) => e.text)).toEqual(['Alice', 'Amsterdam', '1011AB']);
    expect(flat.truncatedPaths).toBe(0);
  });

  it('converts scalars to text and flags nulls', () => {
    const flat = flattenRecord({ s: 'x', n: 42, b: true, z: null });
    expect(flat.entries).toMatchObject([
      { path: 's', text: 'x', kind: 'value', isNull: false },
      { path: 'n', text: '42', kind: 'value', isNull: false },
      { path: 'b', text: 'true', kind: 'value', isNull: false },
      { path: 'z', text: '', kind: 'value', isNull: true },
    ]);
  });

  it('keeps arrays as compact JSON strings by default (no row multiplication)', () => {
    const flat = flattenRecord({ id: 1, tags: ['a', 'b'], items: [{ sku: 'X' }] });
    expect(flat.entries.map((e) => [e.path, e.text, e.kind])).toEqual([
      ['id', '1', 'value'],
      ['tags', '["a","b"]', 'json'],
      ['items', '[{"sku":"X"}]', 'json'],
    ]);
  });

  it('truncates beyond maxDepth into JSON cells and counts them', () => {
    const flat = flattenRecord({ a: { b: { c: { d: 1 } } } }, { maxDepth: 2 });
    expect(flat.entries).toHaveLength(1);
    expect(flat.entries[0]).toMatchObject({ path: 'a.b', kind: 'json' });
    expect(JSON.parse(flat.entries[0]!.text)).toEqual({ c: { d: 1 } });
    expect(flat.truncatedPaths).toBe(1);
  });

  it('expand-safe indexes arrays (scalars and objects)', () => {
    const flat = flattenRecord(
      { tags: ['a', 'b'], items: [{ sku: 'X', qty: 2 }] },
      { arrayHandling: 'expand-safe' },
    );
    expect(flat.entries.map((e) => [e.path, e.text])).toEqual([
      ['tags.0', 'a'],
      ['tags.1', 'b'],
      ['items.0.sku', 'X'],
      ['items.0.qty', '2'],
    ]);
  });

  it('separate-sheet collects arrays without emitting entries', () => {
    const flat = flattenRecord(
      { id: 1, items: [{ sku: 'X' }, { sku: 'Y' }] },
      { arrayHandling: 'separate-sheet' },
    );
    expect(flat.entries.map((e) => e.path)).toEqual(['id']);
    expect(flat.separateArrays).toHaveLength(1);
    expect(flat.separateArrays[0]!.path).toBe('items');
    expect(flat.separateArrays[0]!.items).toEqual([{ sku: 'X' }, { sku: 'Y' }]);
  });

  it('empty arrays and empty objects become JSON cells, preserving presence', () => {
    const flat = flattenRecord({ tags: [], meta: {} });
    expect(flat.entries.map((e) => [e.path, e.text, e.kind])).toEqual([
      ['tags', '[]', 'json'],
      ['meta', '{}', 'json'],
    ]);
  });

  it('keys containing the separator do not collide with nested paths', () => {
    const flat = flattenRecord({ 'a.b': 1, a: { b: 2 } });
    const paths = flat.entries.map((e) => e.path);
    expect(paths).toEqual(['a\\.b', 'a.b']);
    expect(new Set(paths).size).toBe(2);
  });

  it('handles very deep nesting iteratively without stack overflow', () => {
    let deep: Record<string, unknown> = { leaf: 1 };
    for (let i = 0; i < 2000; i++) deep = { next: deep };
    const flat = flattenRecord(deep, { maxDepth: 4 });
    expect(flat.truncatedPaths).toBe(1);
    expect(flat.entries).toHaveLength(1);
  });
});

describe('unflattenEntries', () => {
  it('rebuilds nested records from segments', () => {
    const { value, conflicts } = unflattenEntries([
      { segments: ['name'], value: 'Alice' },
      { segments: ['address', 'city'], value: 'Amsterdam' },
    ]);
    expect(value).toEqual({ name: 'Alice', address: { city: 'Amsterdam' } });
    expect(conflicts).toEqual([]);
  });

  it('reports leaf-vs-parent and duplicate conflicts, first value wins', () => {
    const { value, conflicts } = unflattenEntries([
      { segments: ['a'], value: 1 },
      { segments: ['a', 'b'], value: 2 },
    ]);
    expect(value).toEqual({ a: 1 });
    expect(conflicts).toEqual(['a']);

    const dup = unflattenEntries([
      { segments: ['x'], value: 1 },
      { segments: ['x'], value: 2 },
    ]);
    expect(dup.value).toEqual({ x: 1 });
    expect(dup.conflicts).toEqual(['x']);
  });

  it('is prototype-pollution safe for __proto__/constructor keys', () => {
    const { value } = unflattenEntries([
      { segments: ['__proto__'], value: { polluted: true } },
      { segments: ['constructor'], value: 'safe' },
    ]);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(value, '__proto__')).toBe(true);
    expect(value['constructor']).toBe('safe');
    expect(JSON.stringify(value)).toContain('"__proto__":{"polluted":true}');
  });
});
