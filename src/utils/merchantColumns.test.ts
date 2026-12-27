import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CORE_COLUMN_COUNT,
  TOTAL_COLUMN_COUNT,
  formatTableDate,
  getAllOptionalColumns,
  getDefaultOptionalColumns,
  getTotalVisibleColumnCount,
  isDefaultColumnSelection,
  normalizeOptionalColumns,
  toggleOptionalColumn,
} from './merchantColumns';

test('default optional columns match standard visible set', () => {
  const defaults = getDefaultOptionalColumns();
  assert.deepEqual(defaults, [
    'merchantId',
    'province',
    'salesName',
    'primaryQris',
    'netSales',
    'mrr',
  ]);
  assert.equal(CORE_COLUMN_COUNT, 3);
  assert.equal(getTotalVisibleColumnCount(defaults), 9);
  assert.equal(isDefaultColumnSelection(defaults), true);
});

test('toggleOptionalColumn hides and shows optional columns in canonical order', () => {
  const defaults = getDefaultOptionalColumns();
  const withoutProvince = toggleOptionalColumn(defaults, 'province');
  assert.equal(withoutProvince.includes('province'), false);
  assert.equal(isDefaultColumnSelection(withoutProvince), false);

  const withEndDate = toggleOptionalColumn(withoutProvince, 'endDate');
  assert.equal(withEndDate.includes('endDate'), true);
  assert.equal(withEndDate.at(-1), 'endDate');

  const restored = toggleOptionalColumn(withEndDate, 'province');
  assert.deepEqual(restored, [
    'merchantId',
    'province',
    'salesName',
    'primaryQris',
    'netSales',
    'mrr',
    'endDate',
  ]);
});

test('normalizeOptionalColumns strips unknown keys, duplicates, and locked core keys', () => {
  const normalized = normalizeOptionalColumns([
    'endDate',
    'outletId',
    'province',
    'province',
    'notARealColumn',
    42,
    null,
    'city',
  ]);
  assert.deepEqual(normalized, ['province', 'city', 'endDate']);
});

test('normalizeOptionalColumns falls back to defaults for non-arrays', () => {
  assert.deepEqual(normalizeOptionalColumns(null), getDefaultOptionalColumns());
  assert.deepEqual(normalizeOptionalColumns('bad'), getDefaultOptionalColumns());
  assert.deepEqual(normalizeOptionalColumns({}), getDefaultOptionalColumns());
});

test('normalizeOptionalColumns allows hiding every optional column leaving core columns only', () => {
  const empty = normalizeOptionalColumns([]);
  assert.deepEqual(empty, []);
  assert.equal(getTotalVisibleColumnCount(empty), CORE_COLUMN_COUNT);
});

test('getAllOptionalColumns covers all non-core columns', () => {
  const all = getAllOptionalColumns();
  assert.equal(all.length, TOTAL_COLUMN_COUNT - CORE_COLUMN_COUNT);
  assert.equal(getTotalVisibleColumnCount(all), TOTAL_COLUMN_COUNT);
});

test('formatTableDate formats ISO dates and handles missing values', () => {
  assert.equal(formatTableDate('2026-12-25T04:58:11.000Z'), '2026-12-25');
  assert.equal(formatTableDate('2026-01-09'), '2026-01-09');
  assert.equal(formatTableDate(''), '—');
  assert.equal(formatTableDate(null), '—');
  assert.equal(formatTableDate(undefined), '—');
});
