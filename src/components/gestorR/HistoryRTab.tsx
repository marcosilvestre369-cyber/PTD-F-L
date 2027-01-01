import React, { useMemo, useState } from 'react';
import type { RItem } from '../../types/index.ts';
import {
  downloadHistoryCsv,
  exportHistoryPdf,
  formatDatePt,
  formatDateTimePt,
  getLisbonDateFromIso,
  getMondayOfWeek,
  getMonthLabelPt,
  getRCategoryBadgeClasses,
  getRCategoryLabel,
  getWeekRange,
  hapticTap,
  isPastaRItem,
  stripAccentsLower,
} from '../../utils/rItemsUtils.ts';
import {
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  History,
  RotateCcw,
  Search,
  Store,
  Warehouse,
  X,
  XCircle,
} from 'lucide-react';

interface HistoryRTabProps {
  todayLisbon: string;
  items: RItem[];
  onRestoreItem: (id: string) => Promise<void>;
}

type HistoryPeriod = 'hoje' | 'semana' | 'mes' | 'geral';
type HistoryStatusFilter = 'all' | 'tratado' | 'nao_encontrado';
type HistoryLocationFilter = 'all' | 'loja' | 'armazem';

export const HistoryRTab: React.FC<HistoryRTabProps> = ({
  todayLisbon,
  items,
  onRestoreItem,
}) => {
  const [period, setPeriod] = useState<HistoryPeriod>('hoje');
  const [statusFilter, setStatusFilter] = useState<HistoryStatusFilter>('all');
  const [locationFilter, setLocationFilter] = useState<HistoryLocationFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [restoreTarget, setRestoreTarget] = useState<RItem | null>(null);
  const [isRestoring, setIsRestoring] = useState(false);

  const currentWeek = useMemo(() => getWeekRange(getMondayOfWeek(todayLisbon)), [todayLisbon]);
  const currentMonth = useMemo(() => todayLisbon.slice(0, 7), [todayLisbon]);

  const periodMeta = useMemo(() => {
    if (period === 'hoje') {
      return { label: `Hoje (${formatDatePt(todayLisbon)})`, slug: `hoje_${todayLisbon}` };
    }
    if (period === 'semana') {
      return {
        label: `Semana (${currentWeek.label})`,
        slug: `semana_${currentWeek.start}_a_${currentWeek.end}`,
      };
    }
    if (period === 'mes') {
      return {
        label: `Mês (${getMonthLabelPt(currentMonth)})`,
        slug: `mes_${currentMonth}`,
      };
    }
    return { label: 'Geral (Todos os registos)', slug: 'geral' };
  }, [period, todayLisbon, currentWeek, currentMonth]);

  // Apenas itens tratados ou não encontrados dentro do período escolhido
  const periodItems = useMemo(() => {
    return items
      .filter(item => {
        if (item.status !== 'tratado' && item.status !== 'nao_encontrado') return false;
        const treatedDate = getLisbonDateFromIso(item.treatedAt) || item.rDate;
        if (period === 'hoje') return treatedDate === todayLisbon;
        if (period === 'semana') {
          return treatedDate >= currentWeek.start && treatedDate <= currentWeek.end;
        }
        if (period === 'mes') return treatedDate.startsWith(currentMonth);
        return true;
      })
      .sort((a, b) => (b.treatedAt || b.rDate).localeCompare(a.treatedAt || a.rDate));
  }, [items, period, todayLisbon, currentWeek, currentMonth]);

  const kpis = useMemo(() => {
    let treatedCount = 0;
    let depreciatedUnits = 0;
    let notFoundCount = 0;
    for (const item of periodItems) {
      if (item.status === 'nao_encontrado') {
        notFoundCount++;
      } else {
        treatedCount++;
        depreciatedUnits += item.depreciatedQuantity ?? 0;
      }
    }
    return { treatedCount, depreciatedUnits, notFoundCount };
  }, [periodItems]);

  const filteredItems = useMemo(() => {
    const q = stripAccentsLower(searchQuery);
    return periodItems.filter(item => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (locationFilter !== 'all' && item.location !== locationFilter) return false;
      if (!q) return true;
      return (
        stripAccentsLower(item.productName).includes(q) ||
        stripAccentsLower(item.productCode || '').includes(q) ||
        stripAccentsLower(item.treatedByName || '').includes(q) ||
        stripAccentsLower(item.addedByName || '').includes(q)
      );
    });
  }, [periodItems, statusFilter, locationFilter, searchQuery]);

  const handleConfirmRestore = async () => {
    if (!restoreTarget) return;
    setIsRestoring(true);
    hapticTap(16);
    try {
      await onRestoreItem(restoreTarget.id);
      setRestoreTarget(null);
    } finally {
      setIsRestoring(false);
    }
  };

  return (
    <div className="max-w-xl mx-auto px-3 sm:px-4 pt-4 pb-8 space-y-4">
      {/* Cabeçalho */}
      <div className="bg-white dark:bg-surface-card rounded-2xl border border-slate-200 dark:border-line p-4 shadow-xs space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-on-surface tracking-tight">
              Histórico
            </h1>
            <p className="text-xs text-slate-500 dark:text-on-surface-muted mt-0.5">
              {periodMeta.label}
            </p>
          </div>
          <span className="text-xs font-mono font-bold px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-surface-container text-slate-700 dark:text-on-surface-muted">
            {periodItems.length} reg.
          </span>
        </div>

        {/* Seletor de Período */}
        <div className="grid grid-cols-4 gap-1.5">
          {(
            [
              { id: 'hoje', label: 'Hoje' },
              { id: 'semana', label: 'Semana' },
              { id: 'mes', label: 'Mês' },
              { id: 'geral', label: 'Geral' },
            ] as const
          ).map(tab => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                hapticTap();
                setPeriod(tab.id);
              }}
              className={`py-2 px-2 rounded-xl text-xs font-bold border transition-all active:scale-95 cursor-pointer ${
                period === tab.id
                  ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                  : 'bg-slate-50 dark:bg-surface-container text-slate-700 dark:text-on-surface-muted border-slate-200 dark:border-line'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* 3 Cartões KPI */}
      <div className="grid grid-cols-3 gap-2">
        <div className="bg-white dark:bg-surface-card rounded-2xl border border-emerald-200 dark:border-emerald-800/60 p-3 shadow-xs">
          <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
            Tratados
          </div>
          <div className="text-xl sm:text-2xl font-extrabold font-mono tabular-nums text-emerald-700 dark:text-emerald-300 mt-0.5">
            {kpis.treatedCount}
          </div>
        </div>

        <div className="bg-white dark:bg-surface-card rounded-2xl border border-indigo-200 dark:border-indigo-800/60 p-3 shadow-xs">
          <div className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
            Depreciados (un)
          </div>
          <div className="text-xl sm:text-2xl font-extrabold font-mono tabular-nums text-indigo-700 dark:text-indigo-300 mt-0.5">
            {kpis.depreciatedUnits}
          </div>
        </div>

        <div className="bg-white dark:bg-surface-card rounded-2xl border border-amber-200 dark:border-amber-800/60 p-3 shadow-xs">
          <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
            Não Encontrados
          </div>
          <div className="text-xl sm:text-2xl font-extrabold font-mono tabular-nums text-amber-700 dark:text-amber-300 mt-0.5">
            {kpis.notFoundCount}
          </div>
        </div>
      </div>

      {/* Botões de Exportação (filtrados pelo período ativo) */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={periodItems.length === 0}
          onClick={() => {
            hapticTap();
            downloadHistoryCsv(periodItems, periodMeta.label, periodMeta.slug);
          }}
          className="inline-flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs font-bold bg-white dark:bg-surface-card border border-slate-300 dark:border-line text-slate-800 dark:text-on-surface hover:bg-slate-50 active:scale-95 transition-all cursor-pointer disabled:opacity-40"
        >
          <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
          <span>Descarregar CSV</span>
        </button>

        <button
          type="button"
          disabled={periodItems.length === 0}
          onClick={() => {
            hapticTap();
            exportHistoryPdf(periodItems, periodMeta.label, periodMeta.slug, kpis);
          }}
          className="inline-flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white active:scale-95 transition-all cursor-pointer disabled:opacity-40 shadow-xs"
        >
          <FileText className="w-4 h-4" />
          <span>Descarregar PDF</span>
        </button>
      </div>

      {/* Pesquisa + Filtros Estado & Localização */}
      <div className="bg-white dark:bg-surface-card rounded-2xl border border-slate-200 dark:border-line p-3.5 shadow-xs space-y-2.5">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Pesquisar artigo, SKU ou colaborador..."
            className="w-full pl-9 pr-9 py-2.5 rounded-xl border border-slate-200 dark:border-line bg-slate-50 dark:bg-surface-container text-sm text-slate-900 dark:text-on-surface focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <select
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value as HistoryStatusFilter)}
            aria-label="Filtrar por estado"
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-line bg-slate-50 dark:bg-surface-container text-xs font-semibold text-slate-800 dark:text-on-surface cursor-pointer"
          >
            <option value="all">Estado: Todos</option>
            <option value="tratado">Apenas Tratados</option>
            <option value="nao_encontrado">Apenas Não Encontrados</option>
          </select>

          <select
            value={locationFilter}
            onChange={e => setLocationFilter(e.target.value as HistoryLocationFilter)}
            aria-label="Filtrar por localização"
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-line bg-slate-50 dark:bg-surface-container text-xs font-semibold text-slate-800 dark:text-on-surface cursor-pointer"
          >
            <option value="all">Local: Todos</option>
            <option value="loja">Apenas Loja</option>
            <option value="armazem">Apenas Armazém</option>
          </select>
        </div>
      </div>

      {/* Lista de Registos do Histórico */}
      {filteredItems.length === 0 ? (
        <div className="bg-white dark:bg-surface-card rounded-2xl border border-slate-200 dark:border-line p-8 text-center space-y-2 shadow-xs">
          <History className="w-10 h-10 text-slate-300 dark:text-on-surface-subtle mx-auto" />
          <h3 className="text-base font-bold text-slate-800 dark:text-on-surface">
            Sem registos no histórico
          </h3>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-on-surface-muted">
            Não existem tratamentos registados para o período e filtros selecionados.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredItems.map(item => {
            const isNotFound = item.status === 'nao_encontrado';
            const isPasta = isPastaRItem(item);

            return (
              <article
                key={item.id}
                className="bg-white dark:bg-surface-card rounded-2xl border border-slate-200 dark:border-line p-4 shadow-xs space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-on-surface leading-snug">
                      {item.productName}
                    </h3>
                    {isPasta && item.productionDate && item.expiryDate && (
                      <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300 mt-0.5">
                        Pastas Frutos Secos · Prod.: {formatDatePt(item.productionDate)} · Validade:{' '}
                        {formatDatePt(item.expiryDate)}
                      </p>
                    )}
                  </div>

                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-bold shrink-0 ${
                      isNotFound
                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                        : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                    }`}
                  >
                    {isNotFound ? (
                      <XCircle className="w-3.5 h-3.5" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    )}
                    {isNotFound ? 'Não Encontrado' : 'Tratado'}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
                  <span className="px-2 py-0.5 rounded-md font-mono font-semibold bg-slate-100 dark:bg-surface-container text-slate-700 dark:text-on-surface-muted border border-slate-200 dark:border-line">
                    Data R: {formatDatePt(item.rDate)}
                  </span>

                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-bold border ${
                      item.location === 'armazem'
                        ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
                        : 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                    }`}
                  >
                    {item.location === 'armazem' ? (
                      <Warehouse className="w-3 h-3" />
                    ) : (
                      <Store className="w-3 h-3" />
                    )}
                    {item.location === 'armazem' ? 'Armazém' : 'Loja'}
                  </span>

                  <span
                    className={`px-2 py-0.5 rounded-md font-semibold border ${getRCategoryBadgeClasses(
                      item.category
                    )}`}
                  >
                    {getRCategoryLabel(item.category)}
                  </span>

                  {!isNotFound && (
                    <span className="px-2 py-0.5 rounded-md font-mono font-bold bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                      Depreciado: {item.depreciatedQuantity ?? 0} / {item.quantity} un
                    </span>
                  )}

                  {item.productCode && (
                    <span className="font-mono text-slate-500 dark:text-on-surface-muted">
                      SKU {item.productCode}
                    </span>
                  )}
                </div>

                <div className="pt-2 border-t border-slate-100 dark:border-line-subtle flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-on-surface-muted">
                  <div className="min-w-0">
                    <div>
                      Tratado por{' '}
                      <strong className="text-slate-700 dark:text-on-surface">
                        {item.treatedByName || '-'}
                      </strong>{' '}
                      {item.treatedAt ? `· ${formatDateTimePt(item.treatedAt)}` : ''}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      hapticTap();
                      setRestoreTarget(item);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 active:scale-95 transition-all cursor-pointer shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Restaurar
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Modal de Confirmação de Restauro */}
      {restoreTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setRestoreTarget(null)}
        >
          <div
            className="bg-white dark:bg-surface-card w-full max-w-sm rounded-2xl border border-slate-200 dark:border-line shadow-2xl p-5 space-y-4"
            onClick={e => e.stopPropagation()}
          >
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-on-surface">
                Restaurar para Pendente?
              </h3>
              <p className="text-xs text-slate-600 dark:text-on-surface-muted mt-1">
                <strong>{restoreTarget.productName}</strong> voltará a aparecer em{' '}
                <strong>Tratar R's</strong> como pendente.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setRestoreTarget(null)}
                className="py-2.5 rounded-xl text-xs font-bold border border-slate-200 dark:border-line text-slate-700 dark:text-on-surface cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isRestoring}
                onClick={handleConfirmRestore}
                className="py-2.5 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white active:scale-95 cursor-pointer disabled:opacity-50"
              >
                {isRestoring ? 'A restaurar...' : 'Sim, Restaurar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
