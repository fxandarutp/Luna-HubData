import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildPaginationItems,
  buildWhatsAppFollowUpUrl,
  classifyRenewalAlert,
  computeDaysUntil,
  DEFAULT_REMINDER_TEMPLATES,
  formatAlertCountdown,
  renderReminderMessage,
  resolveTemplateKey,
} from './renewals.ts';

const TODAY = '2026-06-15';

describe('computeDaysUntil', () => {
  it('computes positive, zero, and negative day differences accurately', () => {
    assert.equal(computeDaysUntil('2026-06-15', TODAY), 0);
    assert.equal(computeDaysUntil('2026-06-25', TODAY), 10);
    assert.equal(computeDaysUntil('2026-06-05', TODAY), -10);
    assert.equal(computeDaysUntil(null, TODAY), null);
    assert.equal(computeDaysUntil('invalid', TODAY), null);
  });
});

describe('classifyRenewalAlert', () => {
  const makeMerchant = (posStatus: string, endDate: string | null, suspendFuDate: string | null = null) => ({
    subscription: {
      id: 's1',
      merchantId: 'm1',
      transactionType: 'NEW_SUBSCRIPTION' as const,
      periodSequence: 1,
      isCurrent: true,
      invDate: '2025-06-15',
      endDate,
      lifetime: 12,
      durasi: 12,
      renewal: false,
      merchantOnboard: true,
      posStatus,
      salesName: 'Andaru',
      leadSource: 'Direct',
      salesRevenue: 3600000,
      referralDevice: 0,
      netSales: 3600000,
      mrr: 300000,
      suspendFuDate,
      merchantSuspendNote: '',
      suspendNote: '',
    },
  });

  it('classifies overdue, 30, 60, 90, and healthy windows accurately', () => {
    assert.equal(classifyRenewalAlert(makeMerchant('Active', '2026-06-14'), TODAY).bucket, 'OVERDUE');
    assert.equal(classifyRenewalAlert(makeMerchant('Active', '2026-06-15'), TODAY).bucket, 'DUE_30');
    assert.equal(classifyRenewalAlert(makeMerchant('Active', '2026-07-15'), TODAY).bucket, 'DUE_30');
    assert.equal(classifyRenewalAlert(makeMerchant('Active', '2026-07-16'), TODAY).bucket, 'DUE_60');
    assert.equal(classifyRenewalAlert(makeMerchant('Active', '2026-08-14'), TODAY).bucket, 'DUE_60');
    assert.equal(classifyRenewalAlert(makeMerchant('Active', '2026-08-15'), TODAY).bucket, 'DUE_90');
    assert.equal(classifyRenewalAlert(makeMerchant('Active', '2026-09-13'), TODAY).bucket, 'DUE_90');
    assert.equal(classifyRenewalAlert(makeMerchant('Active', '2026-09-14'), TODAY).bucket, 'HEALTHY');
  });

  it('prioritizes suspended accounts into SUSPEND_FU and marks overdue follow-up', () => {
    const overdueFu = classifyRenewalAlert(makeMerchant('Suspend', '2026-04-01', '2026-06-10'), TODAY);
    assert.equal(overdueFu.bucket, 'SUSPEND_FU');
    assert.equal(overdueFu.isOverdueFu, true);

    const futureFu = classifyRenewalAlert(makeMerchant('Suspend', '2026-04-01', '2026-06-25'), TODAY);
    assert.equal(futureFu.bucket, 'SUSPEND_FU');
    assert.equal(futureFu.isOverdueFu, false);
    assert.ok(overdueFu.urgencyRank < futureFu.urgencyRank);
  });
});

describe('formatAlertCountdown', () => {
  it('formats countdowns cleanly for UI pills', () => {
    assert.equal(formatAlertCountdown('OVERDUE', -5, null), 'Overdue 5d');
    assert.equal(formatAlertCountdown('DUE_30', 0, null), 'Expires today');
    assert.equal(formatAlertCountdown('DUE_30', 12, null), 'In 12d');
    assert.equal(formatAlertCountdown('SUSPEND_FU', null, -3), 'FU overdue 3d');
    assert.equal(formatAlertCountdown('SUSPEND_FU', null, 0), 'FU due today');
  });
});

describe('buildWhatsAppFollowUpUrl', () => {
  it('normalizes phone numbers to 628... and encodes pre-filled message', () => {
    const url = buildWhatsAppFollowUpUrl(
      {
        contact: '0812-3456-7890',
        merchantName: 'Kopi Luna',
        outletId: 'LP-JKT-001',
        picName: 'Budi',
        endDate: '2026-06-30',
      },
      'DUE_30',
    );
    assert.ok(url);
    assert.ok(url.startsWith('https://wa.me/6281234567890?text='));
    assert.ok(decodeURIComponent(url).includes('Kopi Luna (LP-JKT-001)'));
    assert.ok(decodeURIComponent(url).includes('2026-06-30'));
  });

  it('returns null when no valid contact number exists', () => {
    const url = buildWhatsAppFollowUpUrl(
      {
        contact: '',
        merchantName: 'No Phone Cafe',
        outletId: 'LP-JKT-999',
      },
      'OVERDUE',
    );
    assert.equal(url, null);
  });

  it('uses customized 30/60/90-day templates and interpolates placeholders', () => {
    const customUrl = buildWhatsAppFollowUpUrl(
      {
        contact: '081122334455',
        merchantName: 'Sate Nusantara',
        outletId: 'LP-SBY-010',
        picName: 'Andi',
        endDate: '2026-08-14',
        daysToEnd: 58,
      },
      'DUE_60',
      {
        DUE_60: 'Hi {pic_name}, {merchant_name} ({outlet_id}) expires in {days_left} days on {end_date}.',
      },
    );
    assert.ok(customUrl);
    const decoded = decodeURIComponent(customUrl);
    assert.ok(decoded.includes('Hi Andi, Sate Nusantara (LP-SBY-010) expires in 58 days on 2026-08-14.'));
  });
});

describe('reminder templates', () => {
  it('maps buckets to matching template keys and defaults healthy to DUE_90', () => {
    assert.equal(resolveTemplateKey('DUE_30'), 'DUE_30');
    assert.equal(resolveTemplateKey('DUE_60'), 'DUE_60');
    assert.equal(resolveTemplateKey('DUE_90'), 'DUE_90');
    assert.equal(resolveTemplateKey('OVERDUE'), 'OVERDUE');
    assert.equal(resolveTemplateKey('SUSPEND_FU'), 'SUSPEND_FU');
    assert.equal(resolveTemplateKey('HEALTHY'), 'DUE_90');
  });

  it('provides distinct default messages for 30, 60, and 90-day warnings', () => {
    assert.notEqual(DEFAULT_REMINDER_TEMPLATES.DUE_30, DEFAULT_REMINDER_TEMPLATES.DUE_60);
    assert.notEqual(DEFAULT_REMINDER_TEMPLATES.DUE_60, DEFAULT_REMINDER_TEMPLATES.DUE_90);
    assert.notEqual(DEFAULT_REMINDER_TEMPLATES.DUE_30, DEFAULT_REMINDER_TEMPLATES.DUE_90);
  });

  it('handles missing picName and suspendNote gracefully during interpolation', () => {
    const rendered = renderReminderMessage(DEFAULT_REMINDER_TEMPLATES.SUSPEND_FU, {
      merchantName: 'Warung Maju',
      outletId: 'LP-BDG-002',
      suspendNote: '',
    });
    assert.ok(rendered.includes('Halo Kak'));
    assert.ok(rendered.includes('Warung Maju (LP-BDG-002)'));
    assert.ok(!rendered.includes('{suspend_note}'));
    assert.ok(!rendered.includes('catatan:'));
  });
});

describe('buildPaginationItems', () => {
  it('lists every page when totalPages is 7 or less', () => {
    assert.deepEqual(buildPaginationItems(1, 1), [1]);
    assert.deepEqual(buildPaginationItems(2, 5), [1, 2, 3, 4, 5]);
    assert.deepEqual(buildPaginationItems(4, 7), [1, 2, 3, 4, 5, 6, 7]);
  });

  it('inserts ellipsis cleanly for large page counts at start, middle, and end', () => {
    assert.deepEqual(buildPaginationItems(1, 20), [1, 2, 'ellipsis', 20]);
    assert.deepEqual(buildPaginationItems(2, 20), [1, 2, 3, 'ellipsis', 20]);
    assert.deepEqual(buildPaginationItems(10, 20), [1, 'ellipsis', 9, 10, 11, 'ellipsis', 20]);
    assert.deepEqual(buildPaginationItems(19, 20), [1, 'ellipsis', 18, 19, 20]);
    assert.deepEqual(buildPaginationItems(20, 20), [1, 'ellipsis', 19, 20]);
  });

  it('clamps out-of-range page numbers safely', () => {
    assert.deepEqual(buildPaginationItems(0, 10), [1, 2, 'ellipsis', 10]);
    assert.deepEqual(buildPaginationItems(99, 10), [1, 'ellipsis', 9, 10]);
  });
});
