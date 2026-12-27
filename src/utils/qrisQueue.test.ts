import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyQrisSla,
  compareQrisQueueItems,
  formatSlaAging,
} from './qrisQueue.ts';
import type { QrisQueueItem } from '../shared/types.ts';

const TODAY = '2026-12-24';

describe('classifyQrisSla', () => {
  it('classifies pending MIDs 0-3 days old as ON_TRACK', () => {
    assert.deepEqual(classifyQrisSla({ qrisStatus: 'On-boarding', subDate: '2026-12-24' }, TODAY), {
      slaBucket: 'ON_TRACK',
      ageDays: 0,
      urgencyRank: 2,
    });
    assert.deepEqual(classifyQrisSla({ qrisStatus: 'Process', subDate: '2026-12-21' }, TODAY), {
      slaBucket: 'ON_TRACK',
      ageDays: 3,
      urgencyRank: 2,
    });
  });

  it('classifies pending MIDs 4-7 days old as AT_RISK', () => {
    assert.deepEqual(classifyQrisSla({ qrisStatus: 'Process', subDate: '2026-12-20' }, TODAY), {
      slaBucket: 'AT_RISK',
      ageDays: 4,
      urgencyRank: 1,
    });
    assert.deepEqual(classifyQrisSla({ qrisStatus: 'Testing', subDate: '2026-12-17' }, TODAY), {
      slaBucket: 'AT_RISK',
      ageDays: 7,
      urgencyRank: 1,
    });
  });

  it('classifies pending MIDs 8+ days old as BREACHED', () => {
    assert.deepEqual(classifyQrisSla({ qrisStatus: 'On-boarding', subDate: '2026-12-16' }, TODAY), {
      slaBucket: 'BREACHED',
      ageDays: 8,
      urgencyRank: 0,
    });
    assert.deepEqual(classifyQrisSla({ qrisStatus: 'Testing', subDate: '2026-12-01' }, TODAY), {
      slaBucket: 'BREACHED',
      ageDays: 23,
      urgencyRank: 0,
    });
  });

  it('classifies pending MIDs with missing subDate as UNKNOWN', () => {
    assert.deepEqual(classifyQrisSla({ qrisStatus: 'On-boarding', subDate: null }, TODAY), {
      slaBucket: 'UNKNOWN',
      ageDays: null,
      urgencyRank: 3,
    });
    assert.deepEqual(classifyQrisSla({ qrisStatus: 'Process' }, TODAY), {
      slaBucket: 'UNKNOWN',
      ageDays: null,
      urgencyRank: 3,
    });
  });

  it('clamps future subDate to 0 days ON_TRACK', () => {
    assert.deepEqual(classifyQrisSla({ qrisStatus: 'On-boarding', subDate: '2026-12-30' }, TODAY), {
      slaBucket: 'ON_TRACK',
      ageDays: 0,
      urgencyRank: 2,
    });
  });

  it('marks Active as COMPLETED and Rejected as REJECTED regardless of aging', () => {
    assert.deepEqual(classifyQrisSla({ qrisStatus: 'Active', subDate: '2026-11-01' }, TODAY), {
      slaBucket: 'COMPLETED',
      ageDays: 53,
      urgencyRank: 5,
    });
    assert.deepEqual(classifyQrisSla({ qrisStatus: 'Rejected', subDate: '2026-12-01' }, TODAY), {
      slaBucket: 'REJECTED',
      ageDays: 23,
      urgencyRank: 4,
    });
  });
});

describe('formatSlaAging', () => {
  it('formats all buckets cleanly', () => {
    assert.equal(formatSlaAging('BREACHED', 12), '12d aging');
    assert.equal(formatSlaAging('ON_TRACK', 0), 'Submitted today');
    assert.equal(formatSlaAging('UNKNOWN', null), 'No sub date');
    assert.equal(formatSlaAging('COMPLETED', 20), 'Live · 20d');
    assert.equal(formatSlaAging('COMPLETED', null), 'Live');
    assert.equal(formatSlaAging('REJECTED', 5), 'Closed · 5d');
  });
});

describe('compareQrisQueueItems', () => {
  it('sorts breached oldest first, then at risk, on track, unknown, rejected, completed', () => {
    const make = (
      name: string,
      urgencyRank: number,
      ageDays: number | null,
    ): QrisQueueItem => ({
      mid: {
        id: name,
        merchantId: 'uuid',
        outletId: 'OUT',
        pjpProvider: 'DANA',
        mid: '123',
        nmid: '',
        qrisType: 'DYNAMIC',
        subDate: null,
        qrisStatus: 'Process',
        usageStatus: 'Not Yet',
        supportName: '',
        supportStatus: 'Hold',
        supportReason: '',
        isPrimary: true,
      },
      merchantUuid: 'uuid',
      merchantId: 'MRC',
      outletId: 'OUT',
      merchantName: name,
      province: 'DKI Jakarta',
      posStatus: 'Active',
      picName: 'PIC',
      contact62: '628123456789',
      slaBucket: 'BREACHED',
      ageDays,
      urgencyRank,
    });

    const sorted = [
      make('Done', 5, 30),
      make('Risk5', 1, 5),
      make('Breach9', 0, 9),
      make('NoDate', 3, null),
      make('Breach15', 0, 15),
      make('Track2', 2, 2),
      make('Reject', 4, 10),
    ].sort(compareQrisQueueItems);

    assert.deepEqual(
      sorted.map((x) => x.merchantName),
      ['Breach15', 'Breach9', 'Risk5', 'Track2', 'NoDate', 'Reject', 'Done'],
    );
  });
});
