// FD-07: Rank completed sales without modifying API records or financial totals.
// The denominator is explicitly supplied by the corresponding KPI:
// total collected revenue for locations, prepaid-only revenue for plans.
export function rankRevenueContributions(rows = [], totalRevenue = 0) {
  const denominator = Number(totalRevenue);
  return (Array.isArray(rows) ? rows : [])
    .filter((row) => row && typeof row === 'object')
    .map((row) => {
      const rawRevenue = Number(row.revenue || 0);
      const rawCount = Number(row.count || 0);
      const revenue = Number.isFinite(rawRevenue) ? rawRevenue : 0;
      return {
        ...row,
        revenue,
        count: Number.isFinite(rawCount) ? rawCount : 0,
        share: Number.isFinite(denominator) && denominator > 0
          ? Number(((revenue / denominator) * 100).toFixed(1))
          : null,
      };
    })
    .sort((a, b) => b.revenue - a.revenue);
}
