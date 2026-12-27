import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildDefaultPeriodForm,
  getActiveReferenceValues,
  getPosStatusBadgeStyle,
  groupActiveReferences,
} from './uiConstants.ts';
import type { MasterReference } from '../shared/types.ts';

const REFS: MasterReference[] = [
  { id: '1', category: 'PROVINCE', value: 'DKI Jakarta', description: '', isActive: true },
  { id: '2', category: 'PROVINCE', value: 'Jawa Barat', description: '', isActive: true },
  { id: '3', category: 'PROVINCE', value: 'DKI Jakarta', description: 'dup', isActive: true },
  { id: '4', category: 'PROVINCE', value: 'Inactive Prov', description: '', isActive: false },
  { id: '5', category: 'SALES_NAME', value: 'Nadia Kusuma', description: '', isActive: true },
];

describe('uiConstants helpers', () => {
  it('groups active references without duplicates or inactive entries', () => {
    const grouped = groupActiveReferences(REFS);
    assert.deepEqual(grouped.PROVINCE, ['DKI Jakarta', 'Jawa Barat']);
    assert.deepEqual(grouped.SALES_NAME, ['Nadia Kusuma']);
    assert.deepEqual(getActiveReferenceValues(REFS, 'PROVINCE'), ['DKI Jakarta', 'Jawa Barat']);
    assert.deepEqual(getActiveReferenceValues(REFS, 'PJP_PROVIDER'), []);
  });

  it('returns consistent badge styles with safe fallback', () => {
    assert.ok(getPosStatusBadgeStyle('Active').includes('emerald'));
    assert.ok(getPosStatusBadgeStyle('Suspend').includes('rose'));
    assert.ok(getPosStatusBadgeStyle('Unknown').includes('4C1D95'));
  });

  it('builds renewal period form defaults from previous subscription period', () => {
    const form = buildDefaultPeriodForm(
      {
        endDate: '2027-02-03',
        durasi: 6,
        posStatus: 'Suspend',
        salesName: 'Nadia Kusuma',
        leadSource: 'Instagram Ads',
        salesRevenue: 2400000,
        referralDevice: 200000,
      },
      { today: '2026-12-24', forceActiveStatus: true },
    );
    assert.equal(form.transactionType, 'RENEWAL');
    assert.equal(form.invDate, '2027-02-03');
    assert.equal(form.endDate, '2027-08-03');
    assert.equal(form.durasi, 6);
    assert.equal(form.posStatus, 'Active');
    assert.equal(form.salesName, 'Nadia Kusuma');
    assert.equal(form.salesRevenue, 2400000);
  });
});
