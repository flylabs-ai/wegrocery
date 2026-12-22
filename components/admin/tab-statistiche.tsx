import {
  getAllCycles,
  getAllMembers,
  getAllSuppliersAdmin,
  getAnalyticsOverview,
  getCycleRevenueTrend,
  getMemberParticipation,
  getProductRankings,
  getSupplierStats,
} from "@/lib/db/queries";
import { Banknote, CalendarCheck, ChartColumn, Trophy, Users } from "lucide-react";
import { BarSeries } from "@/components/ui/bar-series";
import { StatTile } from "@/components/ui/stat-tile";
import { formatDateShort, formatEur, getProductEmoji } from "@/lib/utils";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { StatsFilters } from "./statistiche-client";
import { getUsageTotals } from "@/lib/usage/events";
import { t } from "@/lib/i18n";

type Props = {
  cycleIds?: string[];
  supplierIds?: string[];
  memberIds?: string[];
};

// Admin analytics dashboard. All charts are plain HTML and CSS, no
// charting library, so the bundle stays lean and they follow the theme.
export async function TabStatistiche({ cycleIds, supplierIds, memberIds }: Props) {
  const filters = { cycleIds, supplierIds, memberIds };
  const [overview, products, trend, members, suppliers, allCycles, allSuppliers, allMembers] =
    await Promise.all([
      getAnalyticsOverview(filters),
      getProductRankings(10, filters),
      getCycleRevenueTrend(12, filters),
      getMemberParticipation(filters),
      getSupplierStats(filters),
      getAllCycles(50),
      getAllSuppliersAdmin(),
      getAllMembers(),
    ]);
  const usage = await getUsageTotals(30);

  const filterOptions = {
    cycles: allCycles.map((c) => ({ cycleId: c.cycleId, title: c.title })),
    suppliers: allSuppliers.map((s) => ({ supplierId: s.supplierId, name: s.name })),
    members: allMembers.map((m) => ({ memberId: m.memberId, fullName: m.fullName })),
  };

  const hasFilters = Boolean(
    (cycleIds && cycleIds.length > 0) ||
      (supplierIds && supplierIds.length > 0) ||
      (memberIds && memberIds.length > 0),
  );

  // Empty-state: no closed cycles yet means there is literally nothing to
  // analyze. Still render the filter bar so the admin can clear/change it.
  if (overview.closedCycles === 0) {
    return (
      <div className="space-y-4">
        <StatsFilters {...filterOptions} />
        <UsageCard usage={usage} />
        <Card className="mb-3.5">
          <CardContent>
            <div className="py-12 text-center">
              <ChartColumn aria-hidden className="mx-auto mb-2 size-8 text-muted-foreground" />
              <h2 className="text-[15px] font-bold text-foreground">
                {hasFilters ? t.admin.stats.noDataFiltered : t.admin.stats.noDataTitle}
              </h2>
              <p className="mt-1 text-[12px] text-secondary-foreground">
                {hasFilters ? t.admin.stats.noDataFilterHint : t.admin.stats.noDataHint}
              </p>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <StatsFilters {...filterOptions} />
      <OverviewCards overview={overview} />
      <ProductRankingsCard rankings={products} />
      <RevenueTrendCard trend={trend} />
      <SupplierStatsCard suppliers={suppliers} />
      <UsageCard usage={usage} />
      <MemberParticipationCard members={members} />
    </div>
  );
}

// ── Overview top-line cards ──────────────────────────────────────────────────

function OverviewCards({
  overview,
}: {
  overview: Awaited<ReturnType<typeof getAnalyticsOverview>>;
}) {
  const o = t.admin.stats;
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <StatTile icon={CalendarCheck} label={o.overviewClosedCycles} value={overview.closedCycles} />
      <StatTile icon={Users} label={o.overviewActiveMembers} value={overview.activeMembers} hint={o.overviewActiveMembersHint} />
      <StatTile icon={Banknote} label={o.overviewTotalSpend} value={formatEur(overview.totalRevenue)} hint={o.overviewTotalSpendHint} />
      <StatTile
        icon={Trophy}
        label={o.overviewTopProduct}
        value={overview.topProductName ?? "-"}
        hint={overview.topProductQty > 0 ? o.orderedQtyLabel(overview.topProductQty) : undefined}
      />
    </div>
  );
}

// ── Product rankings — horizontal CSS bar chart ──────────────────────────────

function ProductRankingsCard({
  rankings,
}: {
  rankings: Awaited<ReturnType<typeof getProductRankings>>;
}) {
  const maxQty = Math.max(1, ...rankings.map((r) => r.totalQty));

  return (
    <Card className="mb-3.5">
      <CardHeader>
        <h3 className="text-[13px] font-bold text-foreground">
          {t.admin.stats.topProductsTitle}
        </h3>
        <p className="mt-0.5 text-label text-secondary-foreground">
          {t.admin.stats.topProductsSubtitle}
        </p>
      </CardHeader>
      <CardContent>
        {rankings.length === 0 ? (
          <p className="py-4 text-center text-[12px] text-secondary-foreground">
            {t.admin.stats.noProductsOrdered}
          </p>
        ) : (
          <ul className="space-y-2">
            {rankings.map((r, idx) => {
              const widthPct = (r.totalQty / maxQty) * 100;
              const meta = [r.variant, r.unit ? `×${r.unit}` : null]
                .filter(Boolean)
                .join(" · ");
              return (
                <li key={`${r.name}-${idx}`} className="flex items-center gap-3">
                  <span className="w-5 shrink-0 text-right tabular-nums text-label text-muted-foreground">
                    {idx + 1}
                  </span>
                  <span className="shrink-0 text-[16px] leading-none">
                    {r.emoji || getProductEmoji(r.name)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-[12px] font-semibold text-foreground">
                        {r.name}
                        {meta && (
                          <span className="ml-1 font-normal text-muted-foreground">{meta}</span>
                        )}
                      </span>
                      <span className="shrink-0 tabular-nums text-label font-bold text-foreground">
                        {r.totalQty}
                      </span>
                    </div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-tint/[0.05]">
                      <div
                        className="h-full rounded-full bg-primary"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                    <div className="mt-0.5 flex justify-between tabular-nums text-label text-muted-foreground">
                      <span>{t.admin.stats.cyclesCountLabel(r.cyclesCount)}</span>
                      <span>{formatEur(r.totalAmount)}</span>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

// ── Spend per cycle ──────────────────────────────────────────────────────────

function RevenueTrendCard({
  trend,
}: {
  trend: Awaited<ReturnType<typeof getCycleRevenueTrend>>;
}) {
  if (trend.length === 0) return null;
  const o = t.admin.stats;
  const totals = trend.map((p) => p.total);
  const last = totals[totals.length - 1];
  const prev = totals[totals.length - 2] ?? 0;
  const delta = prev > 0 ? Math.round(((last - prev) / prev) * 100) : null;
  const figures = [
    // How it moved is a fact, not good or bad news: no green or red.
    { label: o.trendLast, value: formatEur(last), note: delta === null ? null : `${delta >= 0 ? "+" : ""}${delta}%` },
    { label: o.trendMax, value: formatEur(Math.max(...totals)), note: null },
    { label: o.trendAvg, value: formatEur(totals.reduce((sum, v) => sum + v, 0) / totals.length), note: null },
  ];

  return (
    <Card className="mb-3.5">
      <CardHeader>
        <h3 className="text-[13px] font-bold text-foreground">{o.trendTitle}</h3>
        <p className="mt-0.5 text-label text-secondary-foreground">{o.trendSubtitle(trend.length)}</p>
      </CardHeader>
      <CardContent>
        <BarSeries
          caption={o.trendAriaLabel}
          points={trend.map((p) => ({
            id: p.cycleId,
            value: p.total,
            label: formatEur(p.total),
            tick: formatDateShort(p.closedAt),
            title: `${p.title}: ${formatEur(p.total)} (${p.orderCount} ${o.filterMembers.toLowerCase()})`,
          }))}
        />
        <dl className="mt-4 grid grid-cols-3 gap-2 text-center">
          {figures.map((f) => (
            <div key={f.label}>
              <dt className="text-label text-muted-foreground">{f.label}</dt>
              <dd className="text-[13px] font-bold text-foreground tabular-nums">
                {f.value}
                {f.note && <span className="ml-1 font-normal text-secondary-foreground">{f.note}</span>}
              </dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}

// ── Usage counters (lib/usage/events.ts) ─────────────────────────────────────

function UsageCard({ usage }: { usage: Awaited<ReturnType<typeof getUsageTotals>> }) {
  return (
    <Card className="mb-3.5">
      <CardHeader>
        <h2 className="text-[13px] font-bold text-foreground">{t.admin.stats.usageTitle}</h2>
      </CardHeader>
      <CardContent>
        {usage.length === 0 ? (
          <p className="text-[12px] text-secondary-foreground">{t.admin.stats.usageEmpty}</p>
        ) : (
          <ul className="divide-y divide-border">
            {usage.map((u) => (
              <li key={u.name} className="flex items-center justify-between gap-2 py-1.5 text-[13px]">
                <span className="text-foreground">{t.admin.stats.usageEvents[u.name] ?? u.name}</span>
                <span className="font-bold tabular-nums text-foreground">{u.total}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-[12px] text-muted-foreground">{t.admin.stats.usageHint}</p>
      </CardContent>
    </Card>
  );
}

// ── Supplier ranking ─────────────────────────────────────────────────────────

function SupplierStatsCard({
  suppliers,
}: {
  suppliers: Awaited<ReturnType<typeof getSupplierStats>>;
}) {
  const withActivity = suppliers.filter((s) => s.cyclesCount > 0);
  if (withActivity.length === 0) return null;
  const maxRevenue = Math.max(1, ...withActivity.map((s) => s.totalRevenue));

  return (
    <Card className="mb-3.5">
      <CardHeader>
        <h3 className="text-[13px] font-bold text-foreground">{t.admin.stats.supplierStatsTitle}</h3>
        <p className="mt-0.5 text-label text-secondary-foreground">{t.admin.stats.supplierStatsSubtitle}</p>
      </CardHeader>
      <CardContent>
        <ul className="space-y-2">
          {withActivity.map((s) => {
            const widthPct = (s.totalRevenue / maxRevenue) * 100;
            return (
              <li key={s.supplierId}>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-[12px] font-semibold text-foreground">
                    {s.name}
                  </span>
                  <span className="shrink-0 tabular-nums text-label font-bold text-foreground">
                    {formatEur(s.totalRevenue)}
                  </span>
                </div>
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-tint/[0.05]">
                  <div
                    className="h-full rounded-full bg-accent"
                    style={{ width: `${widthPct}%` }}
                  />
                </div>
                <div className="mt-0.5 flex justify-between tabular-nums text-label text-muted-foreground">
                  <span>{t.admin.stats.cyclesCountLabel(s.cyclesCount)}</span>
                  {s.topProductName && <span>{t.admin.stats.supplierTopProduct(s.topProductName)}</span>}
                </div>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}

// ── Member participation ─────────────────────────────────────────────────────

function MemberParticipationCard({
  members,
}: {
  members: Awaited<ReturnType<typeof getMemberParticipation>>;
}) {
  // Surface the engagement distribution: heavy users (≥3 cycles), occasional
  // (1-2), and dormant (0). The split helps the admin spot members who
  // dropped off without scanning the entire list.
  const heavy = members.filter((m) => m.cyclesOrdered >= 3);
  const occasional = members.filter((m) => m.cyclesOrdered >= 1 && m.cyclesOrdered < 3);
  const dormant = members.filter((m) => m.cyclesOrdered === 0);

  return (
    <Card className="mb-3.5">
      <CardHeader>
        <h3 className="text-[13px] font-bold text-foreground">{t.admin.stats.memberParticipationTitle}</h3>
        <p className="mt-0.5 text-label text-secondary-foreground">
          {t.admin.stats.memberParticipationSubtitle(members.length)}
        </p>
      </CardHeader>
      <CardContent>
        <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
          <StatTile label={t.admin.stats.participationActive} value={heavy.length} hint={t.admin.stats.participationActiveHint} />
          <StatTile label={t.admin.stats.participationOccasional} value={occasional.length} hint={t.admin.stats.participationOccasionalHint} />
          <StatTile label={t.admin.stats.participationDormant} value={dormant.length} hint={t.admin.stats.participationDormantHint} />
        </div>

        <details className="text-[12px]">
          <summary className="cursor-pointer font-semibold text-secondary-foreground hover:text-foreground">
            {t.admin.stats.memberDetail}
          </summary>
          <ul className="mt-2 divide-y divide-border rounded-lg border border-border bg-card">
            {members.map((m) => (
              <li
                key={m.memberId}
                className="flex items-center justify-between gap-2 px-3 py-2"
              >
                <span className="min-w-0 flex-1 truncate text-[12px] text-foreground">
                  {m.fullName}
                </span>
                <span className="shrink-0 tabular-nums text-label text-secondary-foreground">
                  {t.admin.stats.memberCyclesLabel(m.cyclesOrdered)}
                </span>
                <span className="shrink-0 tabular-nums text-label font-bold text-foreground">
                  {formatEur(m.totalSpent)}
                </span>
              </li>
            ))}
          </ul>
        </details>
      </CardContent>
    </Card>
  );
}
