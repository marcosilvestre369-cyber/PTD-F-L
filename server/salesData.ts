import type {
  DailySalesEntry,
  SalesDashboardSummary,
  SalesDayRow,
  CollaboratorSalesPopupData,
} from '../src/types/index.ts';

export const DECEMBER_2026_TARGET = 1_000_000;
export const ANNUAL_2026_TARGET = 10_000_000;
export const ANNUAL_2026_BASE_NOV = 9_238_400; // Acumulado até final de novembro de 2026
export const DECEMBER_2025_TOTAL = 926_017;

export interface HistoricalDecemberDay {
  day: number; // 1..31
  date2025: string; // 2025-12-XX
  date2026: string; // 2026-12-XX
  sales2025: number;
  cumulative2025: number;
}

// Histórico oficial de vendas diárias e acumuladas de Dezembro de 2025 (Total: 926 017,00 EUR)
const RAW_DEC_2025_DAILY: Array<[number, number, number]> = [
  [1, 24770, 24770],
  [2, 25199, 49969],
  [3, 23295, 73264],
  [4, 24421, 97685],
  [5, 28650, 126335],
  [6, 34514, 160849],
  [7, 28813, 189662],
  [8, 25921, 215583],
  [9, 24391, 239974],
  [10, 25073, 265047],
  [11, 25290, 290337],
  [12, 31474, 321811],
  [13, 35860, 357671],
  [14, 32668, 390339],
  [15, 26938, 417277],
  [16, 26433, 443710],
  [17, 25141, 468851],
  [18, 28271, 497122],
  [19, 35633, 532755],
  [20, 43113, 575868],
  [21, 40636, 616504],
  [22, 45587, 662091],
  [23, 55088, 717179],
  [24, 27710, 744889],
  [25, -3, 744886],
  [26, 19321, 764207],
  [27, 25522, 789729],
  [28, 23559, 813288],
  [29, 30953, 844241],
  [30, 48444, 892685],
  [31, 33332, 926017],
];

export const DECEMBER_2025_HISTORICAL: HistoricalDecemberDay[] = RAW_DEC_2025_DAILY.map(
  ([day, sales2025, cumulative2025]) => {
    const dd = String(day).padStart(2, '0');
    return {
      day,
      date2025: `2025-12-${dd}`,
      date2026: `2026-12-${dd}`,
      sales2025,
      cumulative2025,
    };
  }
);

function roundMoney(value: number): number {
  const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}

function computeGrowthPct(current: number, previous: number): number | null {
  if (!Number.isFinite(previous) || previous <= 0) return null;
  const pct = ((current - previous) / previous) * 100;
  const rounded = Math.round((pct + Number.EPSILON) * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}

export function getSuggestedYesterdayDate(todayLisbonStr: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(todayLisbonStr);
  if (!match) return '2026-12-01';
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const yesterdayUtc = new Date(Date.UTC(y, m - 1, d) - 86_400_000);
  const yesterdayStr = yesterdayUtc.toISOString().slice(0, 10);

  if (yesterdayStr < '2026-12-01') return '2026-12-01';
  if (yesterdayStr > '2026-12-31') return '2026-12-31';
  return yesterdayStr;
}

export function buildSalesDashboardSummary(
  entries: DailySalesEntry[],
  todayLisbonStr: string
): SalesDashboardSummary {
  const entryMap = new Map<string, DailySalesEntry>();
  for (const e of entries) {
    if (e && /^2026-12-(0[1-9]|[12]\d|3[01])$/.test(e.date)) {
      entryMap.set(e.date, e);
    }
  }

  let running2026 = 0;
  let lastEnteredDayNumber = 0;
  let enteredDaysCount = 0;
  let comparable2025Total = 0;
  let latestEntry: DailySalesEntry | null = null;

  const days: SalesDayRow[] = DECEMBER_2025_HISTORICAL.map(hist => {
    const entry = entryMap.get(hist.date2026);
    if (entry) {
      running2026 = roundMoney(running2026 + entry.amount);
      lastEnteredDayNumber = hist.day;
      enteredDaysCount += 1;
      comparable2025Total = roundMoney(comparable2025Total + hist.sales2025);
      if (!latestEntry || entry.date > latestEntry.date) {
        latestEntry = entry;
      }

      const dayGrowthAmount = roundMoney(entry.amount - hist.sales2025);
      const dayGrowthPct = computeGrowthPct(entry.amount, hist.sales2025);
      const cumulativeGrowthAmount = roundMoney(running2026 - hist.cumulative2025);
      const cumulativeGrowthPct = computeGrowthPct(running2026, hist.cumulative2025);

      return {
        day: hist.day,
        date2025: hist.date2025,
        date2026: hist.date2026,
        sales2025: hist.sales2025,
        cumulative2025: hist.cumulative2025,
        sales2026: entry.amount,
        cumulative2026: running2026,
        dayGrowthAmount,
        dayGrowthPct,
        cumulativeGrowthAmount,
        cumulativeGrowthPct,
        updatedAt: entry.updatedAt,
        updatedByName: entry.updatedByName,
      };
    }

    return {
      day: hist.day,
      date2025: hist.date2025,
      date2026: hist.date2026,
      sales2025: hist.sales2025,
      cumulative2025: hist.cumulative2025,
      sales2026: null,
      cumulative2026: null,
      dayGrowthAmount: null,
      dayGrowthPct: null,
      cumulativeGrowthAmount: null,
      cumulativeGrowthPct: null,
    };
  });

  const december2026Total = roundMoney(running2026);
  const decemberRemaining = roundMoney(Math.max(0, DECEMBER_2026_TARGET - december2026Total));
  const decemberSurplus = roundMoney(Math.max(0, december2026Total - DECEMBER_2026_TARGET));
  const decemberProgressPct = roundMoney((december2026Total / DECEMBER_2026_TARGET) * 100);

  const annual2026Total = roundMoney(ANNUAL_2026_BASE_NOV + december2026Total);
  const annualRemaining = roundMoney(Math.max(0, ANNUAL_2026_TARGET - annual2026Total));
  const annualSurplus = roundMoney(Math.max(0, annual2026Total - ANNUAL_2026_TARGET));
  const annualProgressPct = roundMoney((annual2026Total / ANNUAL_2026_TARGET) * 100);

  const cumulative2025ToLastEntered =
    lastEnteredDayNumber > 0
      ? DECEMBER_2025_HISTORICAL[lastEnteredDayNumber - 1].cumulative2025
      : 0;
  const cumulativeGrowthAmount =
    enteredDaysCount > 0 ? roundMoney(december2026Total - comparable2025Total) : null;
  const cumulativeGrowthPct =
    enteredDaysCount > 0 ? computeGrowthPct(december2026Total, comparable2025Total) : null;

  const latestRow = latestEntry ? days.find(d => d.date2026 === latestEntry!.date) || null : null;

  return {
    year: 2026,
    month: 12,
    suggestedYesterdayDate: getSuggestedYesterdayDate(todayLisbonStr),
    todayDate: todayLisbonStr,
    december2025Total: DECEMBER_2025_TOTAL,
    december2026Total,
    decemberTarget: DECEMBER_2026_TARGET,
    decemberRemaining,
    decemberSurplus,
    decemberProgressPct,
    annualBaseNov: ANNUAL_2026_BASE_NOV,
    annual2026Total,
    annualTarget: ANNUAL_2026_TARGET,
    annualRemaining,
    annualSurplus,
    annualProgressPct,
    enteredDaysCount,
    comparable2025Total,
    cumulative2025ToLastEntered,
    cumulativeGrowthAmount,
    cumulativeGrowthPct,
    latestDay: latestRow,
    days,
  };
}

export function buildCollaboratorSalesPopupData(
  summary: SalesDashboardSummary
): CollaboratorSalesPopupData | null {
  if (!summary.latestDay || summary.latestDay.sales2026 === null) {
    return null;
  }

  return {
    saleDate: summary.latestDay.date2026,
    saleUpdatedAt: summary.latestDay.updatedAt || '',
    saleDaySales2026: summary.latestDay.sales2026,
    saleDaySales2025: summary.latestDay.sales2025,
    dayGrowthAmount: summary.latestDay.dayGrowthAmount ?? 0,
    dayGrowthPct: summary.latestDay.dayGrowthPct,
    december2026Total: summary.december2026Total,
    decemberTarget: summary.decemberTarget,
    decemberRemaining: summary.decemberRemaining,
    decemberSurplus: summary.decemberSurplus,
    decemberProgressPct: summary.decemberProgressPct,
    annualBaseNov: summary.annualBaseNov,
    annual2026Total: summary.annual2026Total,
    annualTarget: summary.annualTarget,
    annualRemaining: summary.annualRemaining,
    annualSurplus: summary.annualSurplus,
    annualProgressPct: summary.annualProgressPct,
    enteredDaysCount: summary.enteredDaysCount,
    cumulativeGrowthPct: summary.cumulativeGrowthPct,
  };
}
