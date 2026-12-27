import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFieldDiff,
  formatAuditFieldLabel,
  formatAuditValue,
  formatMerchantEntityLabel,
  sanitizeAuditValue,
  summarizeAuditChanges,
} from './audit.ts';

test('computeFieldDiff captures only changed fields on UPDATE and ignores timestamps', () => {
  const before = {
    merchantName: 'Kopi Senja',
    province: 'DKI Jakarta',
    mrr: 400000,
    updatedAt: '2026-01-01T00:00:00.000Z',
    note: null,
  };
  const after = {
    merchantName: 'Kopi Senja',
    province: 'Jawa Barat',
    mrr: 450000,
    updatedAt: '2026-02-01T00:00:00.000Z',
    note: '',
  };
  const diff = computeFieldDiff(before, after);
  assert.deepEqual(diff, [
    { field: 'province', before: 'DKI Jakarta', after: 'Jawa Barat' },
    { field: 'mrr', before: 400000, after: 450000 },
  ]);
});

test('computeFieldDiff masks sensitive fields as [REDACTED] on CREATE, UPDATE, and DELETE', () => {
  const created = computeFieldDiff(null, {
    email: 'admin@lunapos.id',
    passwordHash: '$2b$12$secretHashValue',
    password: 'PlaintextPassword!',
    role: 'ADMIN',
  });
  assert.deepEqual(created, [
    { field: 'email', before: null, after: 'admin@lunapos.id' },
    { field: 'passwordHash', before: null, after: '[REDACTED]' },
    { field: 'password', before: null, after: '[REDACTED]' },
    { field: 'role', before: null, after: 'ADMIN' },
  ]);

  const updated = computeFieldDiff(
    { passwordHash: '$2b$12$oldHash', role: 'SALES' },
    { passwordHash: '$2b$12$newHash', role: 'SALES' },
  );
  assert.deepEqual(updated, [
    { field: 'passwordHash', before: '[REDACTED]', after: '[REDACTED]' },
  ]);

  const deleted = computeFieldDiff(
    { name: 'Test', passwordHash: '$2b$12$oldHash' },
    null,
  );
  assert.deepEqual(deleted, [
    { field: 'name', before: 'Test', after: null },
    { field: 'passwordHash', before: '[REDACTED]', after: null },
  ]);
});

test('sanitizeAuditValue returns null for empty values even on sensitive fields', () => {
  assert.equal(sanitizeAuditValue('passwordHash', null), null);
  assert.equal(sanitizeAuditValue('passwordHash', ''), null);
  assert.equal(sanitizeAuditValue('apiToken', 'abc123'), '[REDACTED]');
});

test('summarizeAuditChanges and formatting helpers produce clean human labels', () => {
  assert.equal(formatAuditFieldLabel('merchantId'), 'Merchant ID');
  assert.equal(formatAuditFieldLabel('posStatus'), 'POS Status');
  assert.equal(formatAuditValue(true), 'Yes');
  assert.equal(formatAuditValue(null), '—');
  assert.equal(
    summarizeAuditChanges('UPDATE', [
      { field: 'posStatus', before: 'Process', after: 'Active' },
      { field: 'mrr', before: 0, after: 450000 },
      { field: 'salesName', before: 'A', after: 'B' },
    ]),
    'Changed POS Status, MRR (+1 more)',
  );
});

test('formatMerchantEntityLabel includes both Merchant ID and Outlet ID cleanly', () => {
  assert.equal(
    formatMerchantEntityLabel('Ulubelu Coffee Toko', 'MRC-012', '25982'),
    'Ulubelu Coffee Toko (Merchant: MRC-012 | Outlet: 25982)',
  );
  assert.equal(
    formatMerchantEntityLabel('Kopi Pagi', '', 'LP-JKT-001'),
    'Kopi Pagi (Outlet: LP-JKT-001)',
  );
  assert.equal(
    formatMerchantEntityLabel('Kopi Pagi', 'MRC-001', ''),
    'Kopi Pagi (Merchant: MRC-001)',
  );
});
