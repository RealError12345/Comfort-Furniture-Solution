import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchAll, PAGE_SIZE } from './fetchAll';

const table = (n: number) => () => {
  const q = {
    order: () => q,
    range: async (a: number, b: number) => ({
      data: Array.from({ length: n }, (_, i) => i).slice(a, b + 1),
      error: null,
    }),
  };
  return q;
};

test('reads every row across pages', async () => {
  for (const n of [0, 1, PAGE_SIZE, PAGE_SIZE + 1, 2345]) {
    assert.equal((await fetchAll(table(n))).data!.length, n);
  }
});

test('respects max', async () => {
  assert.equal((await fetchAll(table(5000), { max: 3000 })).data!.length, 3000);
});
