import React, { useMemo, useState } from 'react';
import type { Collaborator, RItem } from '../../types/index.ts';
import {
  downloadStatsCsv,
  exportStatsPdf,
  formatDatePt,
  getLisbonDateFromIso,
  getMondayOfWeek,
  getMonthLabelPt,
  getRCategoryBarColor,
  getRCategoryLabel,
  getWeekRange,
  hapticTap,
  isPastaRItem,
  normalizeRCategorySlug,
  shiftIsoDate,
} from '../../utils/rItemsUtils.ts';
import {
  Award,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  FileText,
  RotateCcw,
  Store,
  TrendingDown,
  Users,
  Warehouse,
} from 'lucide-react';

interface StatsRTabProps {
  currentUser: Collaborator;
  todayLisbon: string;
  items: RItem[];
  embeddedInReports?: boolean;
}

type StatsPeriodMode = 'hoje' | 'semana' | 'mes' | 'ano';

export const StatsRTab: React.FC<StatsRTabProps> = ({
  currentUser,
  todayLisbon,
  items,
  embeddedInReports = false,
}) => {
  const todayYear = Number(todayLisbon.slice(0, 4));
  const todayMonth = todayLisbon.slice(0, 7);
  const todayMonday = useMemo(() => getMondayOfWeek(todayLisbon), [todayLisbon]);

  // Por defeito abre em "Ano"
  const [periodMode, setPeriodMode] = useState<StatsPeriodMode>('ano');
  const [selectedDay, setSelectedDay] = useState<string>(todayLisbon);
  const [selectedWeekMonday, setSelectedWeekMonday] = useState<string>(todayMonday);
  const [selectedMonth, setSelectedMonth] = useState<string>(todayMonth);
  const [selectedYear, setSelectedYear] = useState<number>(todayYear);

  const [colabToggle, setColabToggle] = useState<'additions' | 'treatments'>('additions');
  const [topTreatedToggle, setTopTreatedToggle] = useState<'times' | 'units'>('units');

  // Listas para dropdowns de semanas / meses / anos
  const availableYears = useMemo(() => {
    const years = new Set<number>([todayYear, todayYear - 1, todayYear + 1]);
    for (const item of items) {
      const y1 = Number((item.rDate || '').slice(0, 4));
      if (y1 >= 2024 && y1 <= 2035) years.add(y1);
      const addedDate = getLisbonDateFromIso(item.addedAt);
      const y2 = Number(addedDate.slice(0, 4));
      if (y2 >= 2024 && y2 <= 2035) years.add(y2);
    }
    return Array.from(years).sort((a, b) => b - a);
  }, [items, todayYear]);

  const monthOptions = useMemo(() => {
    const year = Number(selectedMonth.slice(0, 4)) || todayYear;
    return Array.from({ length: 12 }, (_, idx) => {
      const ym = `${year}-${String(idx + 1).padStart(2, '0')}`;
      return { value: ym, label: getMonthLabelPt(ym) };
    });
  }, [selectedMonth, todayYear]);

  const weekOptions = useMemo(() => {
    const list: Array<{ value: string; label: string }> = [];
    for (let offset = -12; offset <= 4; offset++) {
      const mon = shiftIsoDate(todayMonday, offset * 7);
      const range = getWeekRange(mon);
      list.push({ value: mon, label: range.label });
    }
    if (!list.some(w => w.value === selectedWeekMonday)) {
      const range = getWeekRange(selectedWeekMonday);
      list.push({ value: selectedWeekMonday, label: range.label });
      list.sort((a, b) => a.value.localeCompare(b.value));
    }
    return list;
  }, [todayMonday, selectedWeekMonday]);

  const isAtCurrentPeriod = useMemo(() => {
    if (periodMode === 'hoje') return selectedDay === todayLisbon;
    if (periodMode === 'semana') return selectedWeekMonday === todayMonday;
    if (periodMode === 'mes') return selectedMonth === todayMonth;
    return selectedYear === todayYear;
  }, [
    periodMode,
    selectedDay,
    selectedWeekMonday,
    selectedMonth,
    selectedYear,
    todayLisbon,
    todayMonday,
    todayMonth,
    todayYear,
  ]);

  const handleStepPeriod = (delta: -1 | 1) => {
    hapticTap();
    if (periodMode === 'hoje') {
      setSelectedDay(prev => shiftIsoDate(prev, delta));
    } else if (periodMode === 'semana') {
      setSelectedWeekMonday(prev => shiftIsoDate(prev, delta * 7));
    } else if (periodMode === 'mes') {
      const [y, m] = selectedMonth.split('-').map(Number);
      const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
      setSelectedMonth(
        `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`
      );
    } else {
      setSelectedYear(prev => prev + delta);
    }
  };

  const handleResetToCurrent = () => {
    hapticTap();
    setSelectedDay(todayLisbon);
    setSelectedWeekMonday(todayMonday);
    setSelectedMonth(todayMonth);
    setSelectedYear(todayYear);
  };

  const periodDescriptor = useMemo(() => {
    if (periodMode === 'hoje') {
      return {
        label: `Dia ${formatDatePt(selectedDay)}`,
        slug: `dia_${selectedDay}`,
        matchesDate: (d: string) => d === selectedDay,
      };
    }
    if (periodMode === 'semana') {
      const range = getWeekRange(selectedWeekMonday);
      return {
        label: `Semana ${range.label}`,
        slug: `semana_${range.start}_a_${range.end}`,
        matchesDate: (d: string) => d >= range.start && d <= range.end,
      };
    }
    if (periodMode === 'mes') {
      return {
        label: getMonthLabelPt(selectedMonth),
        slug: `mes_${selectedMonth}`,
        matchesDate: (d: string) => d.startsWith(selectedMonth),
      };
    }
    const yearStr = String(selectedYear);
    return {
      label: `Ano ${yearStr}`,
      slug: `ano_${yearStr}`,
      matchesDate: (d: string) => d.startsWith(`${yearStr}-`),
    };
  }, [periodMode, selectedDay, selectedWeekMonday, selectedMonth, selectedYear]);

  // Calcular todas as métricas do período selecionado
  const stats = useMemo(() => {
    const addedInPeriod: RItem[] = [];
    const treatedInPeriod: RItem[] = [];

    for (const item of items) {
      const addedDate = getLisbonDateFromIso(item.addedAt) || item.rDate;
      if (periodDescriptor.matchesDate(addedDate)) {
        addedInPeriod.push(item);
      }
      if (item.status === 'tratado' || item.status === 'nao_encontrado') {
        const treatedDate = getLisbonDateFromIso(item.treatedAt) || item.rDate;
        if (periodDescriptor.matchesDate(treatedDate)) {
          treatedInPeriod.push(item);
        }
      }
    }

    // Por Tratar (Ativos): pendentes excluindo Pastas FS futuras (rDate > todayLisbon)
    const activePending = addedInPeriod.filter(
      i => i.status === 'pendente' && !(isPastaRItem(i) && i.rDate > todayLisbon)
    );
    const pendingLoja = activePending.filter(i => i.location === 'loja').length;
    const pendingArmazem = activePending.filter(i => i.location === 'armazem').length;

    const treatedNormal = treatedInPeriod.filter(i => i.status === 'tratado');
    const notFoundList = treatedInPeriod.filter(i => i.status === 'nao_encontrado');
    const depreciatedUnits = treatedNormal.reduce(
      (sum, i) => sum + (i.depreciatedQuantity ?? 0),
      0
    );

    // Colaboradores Mais Ativos — Adições
    const addMap = new Map<string, { name: string; number: string; count: number }>();
    for (const item of addedInPeriod) {
      const key = item.addedByNumber || item.addedByName;
      const cur = addMap.get(key) || {
        name: item.addedByName,
        number: item.addedByNumber,
        count: 0,
      };
      cur.count++;
      addMap.set(key, cur);
    }
    const collaboratorsAdditions = Array.from(addMap.values()).sort((a, b) => b.count - a.count);

    // Colaboradores Mais Ativos — Tratamentos
    const treatMap = new Map<string, { name: string; number: string; count: number }>();
    for (const item of treatedInPeriod) {
      const key = item.treatedByNumber || item.treatedByName || 'desconhecido';
      const cur = treatMap.get(key) || {
        name: item.treatedByName || 'Colaborador',
        number: item.treatedByNumber || '',
        count: 0,
      };
      cur.count++;
      treatMap.set(key, cur);
    }
    const collaboratorsTreatments = Array.from(treatMap.values()).sort(
      (a, b) => b.count - a.count
    );

    // Top 5 Tratados (Depreciados)
    const prodMap = new Map<
      string,
      { name: string; sku: string; times: number; depreciatedUnits: number }
    >();
    for (const item of treatedNormal) {
      const key = item.productCode || item.productName.toLowerCase();
      const cur = prodMap.get(key) || {
        name: item.productName,
        sku: item.productCode || '',
        times: 0,
        depreciatedUnits: 0,
      };
      cur.times++;
      cur.depreciatedUnits += item.depreciatedQuantity ?? 0;
      prodMap.set(key, cur);
    }
    const allProd = Array.from(prodMap.values());
    const topTreatedByTimes = [...allProd]
      .sort((a, b) => b.times - a.times || b.depreciatedUnits - a.depreciatedUnits)
      .slice(0, 5);
    const topTreatedByUnits = [...allProd]
      .sort((a, b) => b.depreciatedUnits - a.depreciatedUnits || b.times - a.times)
      .slice(0, 5);

    // Distribuição por Categoria (somando exatamente 100% quando existem dados)
    const catMap = new Map<string, number>();
    for (const item of addedInPeriod) {
      const slug = normalizeRCategorySlug(item.category);
      catMap.set(slug, (catMap.get(slug) || 0) + 1);
    }
    const totalCatCount = addedInPeriod.length;
    const rawCats = Array.from(catMap.entries())
      .map(([slug, count]) => ({
        slug,
        label: getRCategoryLabel(slug),
        count,
        exactPct: totalCatCount > 0 ? (count / totalCatCount) * 100 : 0,
      }))
      .sort((a, b) => b.count - a.count);

    // Método de maiores restos para garantir soma = 100%
    const categories = (() => {
      if (rawCats.length === 0 || totalCatCount === 0) return [];
      const floored = rawCats.map(c => ({
        ...c,
        pct: Math.floor(c.exactPct),
        rem: c.exactPct - Math.floor(c.exactPct),
      }));
      let remainder = 100 - floored.reduce((s, c) => s + c.pct, 0);
      const byRem = [...floored].sort((a, b) => b.rem - a.rem);
      for (let i = 0; i < remainder && i < byRem.length; i++) {
        byRem[i].pct += 1;
      }
      return floored.map(({ slug, label, count, pct }) => ({ slug, label, count, pct }));
    })();

    // Localização Adicionados & Tratados
    const addedLocations = {
      loja: addedInPeriod.filter(i => i.location === 'loja').length,
      armazem: addedInPeriod.filter(i => i.location === 'armazem').length,
    };
    const treatedLocations = {
      loja: treatedInPeriod.filter(i => i.location === 'loja').length,
      armazem: treatedInPeriod.filter(i => i.location === 'armazem').length,
    };

    return {
      kpis: {
        totalRegistered: addedInPeriod.length,
        pendingTotal: activePending.length,
        pendingLoja,
        pendingArmazem,
        treatedCount: treatedNormal.length,
        depreciatedUnits,
        notFoundCount: notFoundList.length,
      },
      collaboratorsAdditions,
      collaboratorsTreatments,
      topTreatedByTimes,
      topTreatedByUnits,
      categories,
      addedLocations,
      treatedLocations,
    };
  }, [items, periodDescriptor, todayLisbon]);

  const activeColabRanking =
    colabToggle === 'additions' ? stats.collaboratorsAdditions : stats.collaboratorsTreatments;
  const maxColabCount = activeColabRanking[0]?.count || 1;

  const activeTopTreated =
    topTreatedToggle === 'times' ? stats.topTreatedByTimes : stats.topTreatedByUnits;
  const maxTopVal =
    topTreatedToggle === 'times'
      ? activeTopTreated[0]?.times || 1
      : activeTopTreated[0]?.depreciatedUnits || 1;

  const buildExportPayload = () => ({
    periodLabel: periodDescriptor.label,
    fileSlug: periodDescriptor.slug,
    ...stats,
  });

  const renderLocationBar = (title: string, loja: number, armazem: number) => {
    const total = loja + armazem;
    const lojaPct = total > 0 ? Math.round((loja / total) * 100) : 0;
    const armPct = total > 0 ? 100 - lojaPct : 0;
    return (
      <div className="bg-white dark:bg-surface-card rounded-2xl border border-slate-200 dark:border-line p-4 shadow-xs space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900 dark:text-on-surface">{title}</h3>
          <span className="text-xs font-mono font-bold text-slate-500 dark:text-on-surface-muted">
            {total} total
          </span>
        </div>

        <div className="w-full h-3 rounded-full bg-slate-100 dark:bg-surface-container overflow-hidden flex">
          {total > 0 && (
            <>
              <div
                className="h-full bg-emerald-500 transition-all"
                style={{ width: `${lojaPct}%` }}
              />
              <div
                className="h-full bg-amber-500 transition-all"
                style={{ width: `${armPct}%` }}
              />
            </>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="flex items-center justify-between p-2.5 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60">
            <span className="inline-flex items-center gap-1.5 font-bold text-emerald-800 dark:text-emerald-300">
              <Store className="w-3.5 h-3.5" />
              Loja
            </span>
            <span className="font-mono font-extrabold text-emerald-900 dark:text-emerald-200">
              {loja} ({lojaPct}%)
            </span>
          </div>

          <div className="flex items-center justify-between p-2.5 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60">
            <span className="inline-flex items-center gap-1.5 font-bold text-amber-800 dark:text-amber-300">
              <Warehouse className="w-3.5 h-3.5" />
              Armazém
            </span>
            <span className="font-mono font-extrabold text-amber-900 dark:text-amber-200">
              {armazem} ({armPct}%)
            </span>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div
      className={
        embeddedInReports
          ? 'space-y-5'
          : 'max-w-xl mx-auto px-3 sm:px-4 pt-4 pb-8 space-y-4'
      }
    >
      {/* Cabeçalho + Seletor de Período */}
      <div className="bg-surface-card rounded-2xl border border-line p-4 sm:p-5 shadow-xs space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-on-surface tracking-tight flex items-center gap-2">
              <CalendarClock className="w-5 h-5 text-primary shrink-0" />
              Análise de Validades
            </h2>
            <p className="text-xs text-on-surface-muted mt-0.5">
              Indicadores de registos, depreciações e desempenho · {periodDescriptor.label}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                hapticTap();
                downloadStatsCsv(buildExportPayload());
              }}
              className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-bold bg-surface-container border border-line text-on-surface hover:bg-surface-hover active:scale-95 transition-all cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4 text-primary" />
              <span>CSV</span>
            </button>

            <button
              type="button"
              onClick={() => {
                hapticTap();
                exportStatsPdf(buildExportPayload());
              }}
              className="inline-flex items-center justify-center gap-1.5 py-2 px-3.5 rounded-xl text-xs font-bold bg-primary hover:bg-primary-hover text-on-primary shadow-xs active:scale-95 transition-all cursor-pointer"
            >
              <FileText className="w-4 h-4" />
              <span>PDF Análise</span>
            </button>
          </div>
        </div>

        {/* 4 modos: Hoje / Semana / Mês / Ano */}
        <div className="grid grid-cols-4 gap-1.5">
          {(
            [
              { id: 'hoje', label: 'Hoje' },
              { id: 'semana', label: 'Semana' },
              { id: 'mes', label: 'Mês' },
              { id: 'ano', label: 'Ano' },
            ] as const
          ).map(tab => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                hapticTap();
                setPeriodMode(tab.id);
              }}
              className={`py-2 px-2 rounded-xl text-xs font-bold border transition-all active:scale-95 cursor-pointer ${
                periodMode === tab.id
                  ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                  : 'bg-slate-50 dark:bg-surface-container text-slate-700 dark:text-on-surface-muted border-slate-200 dark:border-line'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Barra de Picker Específico (< / > + dropdown + Atual) */}
        <div className="flex items-center gap-1.5 bg-slate-50 dark:bg-surface-container p-1.5 rounded-xl border border-slate-200 dark:border-line">
          <button
            type="button"
            onClick={() => handleStepPeriod(-1)}
            aria-label="Período anterior"
            className="p-2 rounded-lg bg-white dark:bg-surface-card border border-slate-200 dark:border-line text-slate-700 dark:text-on-surface active:scale-95 cursor-pointer shrink-0"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <div className="flex-1 min-w-0">
            {periodMode === 'hoje' && (
              <input
                type="date"
                value={selectedDay}
                onChange={e => e.target.value && setSelectedDay(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-surface-card border border-slate-200 dark:border-line text-xs font-bold text-center font-mono text-slate-800 dark:text-on-surface"
              />
            )}

            {periodMode === 'semana' && (
              <select
                value={selectedWeekMonday}
                onChange={e => setSelectedWeekMonday(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-surface-card border border-slate-200 dark:border-line text-xs font-bold text-slate-800 dark:text-on-surface cursor-pointer"
              >
                {weekOptions.map(w => (
                  <option key={w.value} value={w.value}>
                    {w.label}
                  </option>
                ))}
              </select>
            )}

            {periodMode === 'mes' && (
              <select
                value={selectedMonth}
                onChange={e => setSelectedMonth(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-surface-card border border-slate-200 dark:border-line text-xs font-bold text-slate-800 dark:text-on-surface cursor-pointer"
              >
                {monthOptions.map(m => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            )}

            {periodMode === 'ano' && (
              <select
                value={selectedYear}
                onChange={e => setSelectedYear(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-surface-card border border-slate-200 dark:border-line text-xs font-bold text-center font-mono text-slate-800 dark:text-on-surface cursor-pointer"
              >
                {availableYears.map(y => (
                  <option key={y} value={y}>
                    Ano {y}
                  </option>
                ))}
              </select>
            )}
          </div>

          <button
            type="button"
            onClick={() => handleStepPeriod(1)}
            aria-label="Período seguinte"
            className="p-2 rounded-lg bg-white dark:bg-surface-card border border-slate-200 dark:border-line text-slate-700 dark:text-on-surface active:scale-95 cursor-pointer shrink-0"
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          {!isAtCurrentPeriod && (
            <button
              type="button"
              onClick={handleResetToCurrent}
              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg bg-emerald-600 text-white text-[11px] font-bold active:scale-95 cursor-pointer shrink-0"
            >
              <RotateCcw className="w-3 h-3" />
              Atual
            </button>
          )}
        </div>
      </div>

      {/* 4 KPIs Globais */}
      <div
        className={`grid grid-cols-2 ${
          embeddedInReports ? 'lg:grid-cols-4 gap-3 sm:gap-4' : 'gap-2.5'
        }`}
      >
        <div className="bg-surface-card rounded-2xl border border-line p-4 shadow-xs">
          <div className="text-xs font-semibold text-on-surface-muted">
            Total Registado
          </div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-on-surface mt-1">
            {stats.kpis.totalRegistered}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-on-surface-subtle mt-0.5">
            No período selecionado
          </div>
        </div>

        <div className="bg-white dark:bg-surface-card rounded-2xl border border-blue-200 dark:border-blue-800/60 p-4 shadow-xs">
          <div className="text-xs font-semibold text-blue-700 dark:text-blue-300">
            Por Tratar (Ativos)
          </div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-blue-700 dark:text-blue-300 mt-1">
            {stats.kpis.pendingTotal}
          </div>
          <div className="text-[11px] text-slate-600 dark:text-on-surface-muted mt-0.5 font-medium">
            Loja {stats.kpis.pendingLoja} • Armazém {stats.kpis.pendingArmazem}
          </div>
        </div>

        <div className="bg-white dark:bg-surface-card rounded-2xl border border-emerald-200 dark:border-emerald-800/60 p-4 shadow-xs">
          <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
            Tratados
          </div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-emerald-700 dark:text-emerald-300 mt-1">
            {stats.kpis.treatedCount}
          </div>
          <div className="text-[11px] text-indigo-700 dark:text-indigo-300 font-semibold mt-0.5 font-mono">
            {stats.kpis.depreciatedUnits} un depreciadas
          </div>
        </div>

        <div className="bg-white dark:bg-surface-card rounded-2xl border border-amber-200 dark:border-amber-800/60 p-4 shadow-xs">
          <div className="text-xs font-semibold text-amber-700 dark:text-amber-300">
            Não Encontrado
          </div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-amber-700 dark:text-amber-300 mt-1">
            {stats.kpis.notFoundCount}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-on-surface-subtle mt-0.5">
            Sem depreciação
          </div>
        </div>
      </div>

      <div className={embeddedInReports ? 'grid grid-cols-1 lg:grid-cols-2 gap-4 items-start' : 'space-y-4'}>
      {/* Colaboradores Mais Ativos */}
      <section className="bg-surface-card rounded-2xl border border-line p-4 sm:p-5 shadow-xs space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h2 className="text-sm font-bold text-slate-900 dark:text-on-surface flex items-center gap-1.5">
            <Users className="w-4 h-4 text-emerald-600" />
            Colaboradores Mais Ativos
          </h2>

          <div className="inline-flex rounded-xl bg-slate-100 dark:bg-surface-container p-0.5 border border-slate-200 dark:border-line">
            <button
              type="button"
              onClick={() => {
                hapticTap();
                setColabToggle('additions');
              }}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                colabToggle === 'additions'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-600 dark:text-on-surface-muted'
              }`}
            >
              Adições
            </button>
            <button
              type="button"
              onClick={() => {
                hapticTap();
                setColabToggle('treatments');
              }}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                colabToggle === 'treatments'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-600 dark:text-on-surface-muted'
              }`}
            >
              Tratamentos
            </button>
          </div>
        </div>

        {activeColabRanking.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-on-surface-muted text-center py-4">
            Sem atividade registada neste período.
          </p>
        ) : (
          <div className="space-y-2.5">
            {activeColabRanking.slice(0, 8).map((c, idx) => {
              const isMe =
                c.number === currentUser.mecanographicNumber ||
                c.name.toLowerCase() === currentUser.name.toLowerCase();
              const pct = Math.round((c.count / maxColabCount) * 100);
              const rankBadge =
                idx === 0
                  ? 'bg-amber-100 text-amber-800 border-amber-300'
                  : idx === 1
                  ? 'bg-slate-200 text-slate-700 border-slate-300'
                  : idx === 2
                  ? 'bg-orange-100 text-orange-800 border-orange-300'
                  : 'bg-slate-100 text-slate-600 border-slate-200';

              return (
                <div key={`${c.number}-${c.name}`} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-6 h-5 rounded-md border text-[10px] font-extrabold font-mono inline-flex items-center justify-center shrink-0 ${rankBadge}`}
                      >
                        {idx + 1}º
                      </span>
                      <span className="font-semibold text-slate-800 dark:text-on-surface truncate">
                        {c.name}
                      </span>
                      {isMe && (
                        <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 shrink-0">
                          (Você)
                        </span>
                      )}
                    </div>
                    <span className="font-mono font-bold text-slate-900 dark:text-on-surface shrink-0">
                      {c.count}
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-surface-container overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        isMe ? 'bg-emerald-600' : 'bg-slate-400 dark:bg-slate-500'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Top 5 Tratados (Depreciados) */}
      <section className="bg-white dark:bg-surface-card rounded-2xl border border-slate-200 dark:border-line p-4 shadow-xs space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h2 className="text-sm font-bold text-slate-900 dark:text-on-surface flex items-center gap-1.5">
            <TrendingDown className="w-4 h-4 text-indigo-600" />
            Top 5 Tratados (Depreciados)
          </h2>

          <div className="inline-flex rounded-xl bg-slate-100 dark:bg-surface-container p-0.5 border border-slate-200 dark:border-line">
            <button
              type="button"
              onClick={() => {
                hapticTap();
                setTopTreatedToggle('times');
              }}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                topTreatedToggle === 'times'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-600 dark:text-on-surface-muted'
              }`}
            >
              Vezes
            </button>
            <button
              type="button"
              onClick={() => {
                hapticTap();
                setTopTreatedToggle('units');
              }}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                topTreatedToggle === 'units'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-600 dark:text-on-surface-muted'
              }`}
            >
              Total Depreciados
            </button>
          </div>
        </div>

        {activeTopTreated.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-on-surface-muted text-center py-4">
            Sem artigos tratados neste período.
          </p>
        ) : (
          <div className="space-y-2.5">
            {activeTopTreated.map((prod, idx) => {
              const val = topTreatedToggle === 'times' ? prod.times : prod.depreciatedUnits;
              const pct = maxTopVal > 0 ? Math.round((val / maxTopVal) * 100) : 0;
              return (
                <div key={`${prod.sku}-${prod.name}`} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0 flex items-center gap-2">
                      <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400 shrink-0">
                        #{idx + 1}
                      </span>
                      <span className="font-semibold text-slate-800 dark:text-on-surface truncate">
                        {prod.name}
                      </span>
                    </div>
                    <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300 shrink-0">
                      {topTreatedToggle === 'times'
                        ? `${prod.times}x`
                        : `${prod.depreciatedUnits} un`}
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-surface-container overflow-hidden">
                    <div
                      className="h-full rounded-full bg-indigo-500 transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Distribuição por Categoria */}
      <section className="bg-white dark:bg-surface-card rounded-2xl border border-slate-200 dark:border-line p-4 shadow-xs space-y-3">
        <h2 className="text-sm font-bold text-slate-900 dark:text-on-surface flex items-center gap-1.5">
          <Award className="w-4 h-4 text-emerald-600" />
          Distribuição por Categoria
        </h2>

        {stats.categories.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-on-surface-muted text-center py-4">
            Sem registos neste período.
          </p>
        ) : (
          <div className="space-y-2.5">
            {stats.categories.map(cat => (
              <div key={cat.slug} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-800 dark:text-on-surface">
                    {cat.label}
                  </span>
                  <span className="font-mono font-bold text-slate-700 dark:text-on-surface-muted">
                    {cat.count} ({cat.pct}%)
                  </span>
                </div>
                <div className="w-full h-2.5 rounded-full bg-slate-100 dark:bg-surface-container overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${getRCategoryBarColor(cat.slug)}`}
                    style={{ width: `${cat.pct}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Localização Adicionados & Tratados */}
      {renderLocationBar(
        'Localização dos Artigos Adicionados',
        stats.addedLocations.loja,
        stats.addedLocations.armazem
      )}
      {renderLocationBar(
        'Localização dos Artigos Tratados',
        stats.treatedLocations.loja,
        stats.treatedLocations.armazem
      )}
      </div>
    </div>
  );
};
