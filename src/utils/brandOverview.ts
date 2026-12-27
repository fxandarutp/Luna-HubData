import type {
  BrandOverviewItem,
  BrandOverviewOutlet,
  BrandsOverviewResponse,
  MerchantWithDetails,
} from '../shared/types.ts';

/**
 * Groups outlets under their parent `merchantId` (case-insensitive).
 * Outlets without a `merchantId` are kept as standalone unlinked brand entries
 * so no outlet is ever dropped from the Brand Overview.
 */
export function buildBrandOverview(
  merchantsList: MerchantWithDetails[],
): BrandsOverviewResponse {
  const groups = new Map<
    string,
    {
      merchantId: string;
      brandName: string;
      isUnlinked: boolean;
      provincesSet: Set<string>;
      pjpSet: Set<string>;
      activeOutlets: number;
      processOutlets: number;
      trialOutlets: number;
      suspendOutlets: number;
      activeMrr: number;
      totalNetSales: number;
      maxLifetime: number;
      totalMids: number;
      outlets: BrandOverviewOutlet[];
    }
  >();

  for (const m of merchantsList) {
    const rawCode = (m.merchantId || '').trim();
    const isUnlinked = !rawCode;
    const key = isUnlinked ? `unlinked:${m.outletId.trim().toLowerCase() || m.id}` : rawCode.toLowerCase();
    const sub = m.subscription;
    const posStatus = sub?.posStatus ?? 'Process';
    const isActive = posStatus === 'Active';
    const mrr = isActive ? Math.round(sub?.mrr ?? 0) : 0;
    const netSales = Math.round(m.totalNetSales || sub?.netSales || 0);
    const lifetime = m.totalLifetime || sub?.lifetime || 0;

    let entry = groups.get(key);
    if (!entry) {
      entry = {
        merchantId: rawCode,
        brandName: m.merchantName,
        isUnlinked,
        provincesSet: new Set<string>(),
        pjpSet: new Set<string>(),
        activeOutlets: 0,
        processOutlets: 0,
        trialOutlets: 0,
        suspendOutlets: 0,
        activeMrr: 0,
        totalNetSales: 0,
        maxLifetime: 0,
        totalMids: 0,
        outlets: [],
      };
      groups.set(key, entry);
    }

    if (posStatus === 'Active') entry.activeOutlets += 1;
    else if (posStatus === 'Process') entry.processOutlets += 1;
    else if (posStatus === 'Trial') entry.trialOutlets += 1;
    else if (posStatus === 'Suspend') entry.suspendOutlets += 1;

    entry.activeMrr += mrr;
    entry.totalNetSales += netSales;
    if (lifetime > entry.maxLifetime) entry.maxLifetime = lifetime;
    entry.totalMids += m.qrisMids.length;

    const prov = (m.province || '').trim();
    if (prov) entry.provincesSet.add(prov);

    for (const mid of m.qrisMids) {
      const pjp = (mid.pjpProvider || '').trim().toUpperCase();
      if (pjp) entry.pjpSet.add(pjp);
    }

    entry.outlets.push({
      id: m.id,
      outletId: m.outletId,
      merchantName: m.merchantName,
      province: prov,
      city: m.city ?? null,
      posStatus,
      mrr,
      totalNetSales: netSales,
      totalLifetime: lifetime,
      primaryPjp: m.primaryPjp || '',
      primaryMid: m.primaryMid || '',
      midCount: m.qrisMids.length,
      endDate: sub?.endDate ?? null,
      salesName: sub?.salesName ?? '',
    });
  }

  const items: BrandOverviewItem[] = Array.from(groups.entries())
    .map(([brandKey, g]) => ({
      brandKey,
      merchantId: g.merchantId,
      brandName: g.brandName,
      isUnlinked: g.isUnlinked,
      outletCount: g.outlets.length,
      activeOutlets: g.activeOutlets,
      processOutlets: g.processOutlets,
      trialOutlets: g.trialOutlets,
      suspendOutlets: g.suspendOutlets,
      activeMrr: g.activeMrr,
      totalNetSales: g.totalNetSales,
      maxLifetime: g.maxLifetime,
      totalMids: g.totalMids,
      provinces: Array.from(g.provincesSet).sort((a, b) => a.localeCompare(b)),
      pjpProviders: Array.from(g.pjpSet).sort((a, b) => a.localeCompare(b)),
      outlets: g.outlets.sort((a, b) => a.outletId.localeCompare(b.outletId)),
    }))
    .sort((a, b) => {
      if (b.outletCount !== a.outletCount) return b.outletCount - a.outletCount;
      if (b.activeMrr !== a.activeMrr) return b.activeMrr - a.activeMrr;
      return a.brandName.localeCompare(b.brandName);
    });

  return {
    summary: {
      totalBrands: items.length,
      multiOutletBrands: items.filter((b) => b.outletCount > 1).length,
      totalOutlets: merchantsList.length,
      totalActiveMrr: items.reduce((sum, b) => sum + b.activeMrr, 0),
    },
    items,
  };
}
