import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCleanSearch,
  readEnumParam,
  readPositiveIntParam,
  readStringParam,
} from './urlFilters.ts';

test('readEnumParam validates against allowed values and falls back cleanly', () => {
  const params = new URLSearchParams('status=Suspend&bad=Hack');
  assert.equal(readEnumParam(params, 'status', ['ALL', 'Active', 'Suspend'] as const, 'ALL'), 'Suspend');
  assert.equal(readEnumParam(params, 'bad', ['ALL', 'Active', 'Suspend'] as const, 'ALL'), 'ALL');
  assert.equal(readEnumParam(params, 'missing', ['ALL', 'Active'] as const, 'ALL'), 'ALL');
});

test('readStringParam and readPositiveIntParam handle edge cases', () => {
  const params = new URLSearchParams('q=%20MRC-005%20&page=3&badPage=-2&nanPage=abc');
  assert.equal(readStringParam(params, 'q', ''), 'MRC-005');
  assert.equal(readStringParam(params, 'empty', 'fallback'), 'fallback');
  assert.equal(readPositiveIntParam(params, 'page', 1), 3);
  assert.equal(readPositiveIntParam(params, 'badPage', 1), 1);
  assert.equal(readPositiveIntParam(params, 'nanPage', 1), 1);
});

test('buildCleanSearch omits empty and default values cleanly', () => {
  const qs = buildCleanSearch(
    {
      dateFrom: '2026-12-01',
      dateTo: '2026-12-25',
      province: 'ALL',
      posStatus: 'Suspend',
      search: '   ',
      page: 1,
      sortDir: 'asc',
    },
    {
      dateFrom: '2026-12-01',
      dateTo: '2026-12-25',
      province: 'ALL',
      posStatus: 'ALL',
      page: 1,
      sortDir: 'desc',
    },
  );
  assert.equal(qs, 'posStatus=Suspend&sortDir=asc');
});
