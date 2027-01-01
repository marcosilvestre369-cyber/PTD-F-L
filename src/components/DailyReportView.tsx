import React, { useState, useEffect, useCallback } from 'react';
import { DailyReportSummary, Collaborator, ReportScope, ReportPeriod, RItem } from '../types/index.ts';
import { api } from '../services/api.ts';
import { formatDatePt, isDateInPast } from '../utils/date.ts';
import { exportDailyReportPdf, exportSinglePdeA4Pdf } from '../utils/pdfExport.ts';
import { getLisbonTodayIso } from '../utils/rItemsUtils.ts';
import { StatsRTab } from './gestorR/StatsRTab.tsx';
import {
  Download,
  ShoppingBasket,
  Apple,
  BarChart3,
  CheckCircle2,
  XCircle,
  Clock,
  Search,
  Users,
  Camera,
  Printer,
  Calendar,
  CalendarClock,
  ClipboardList,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
} from 'lucide-react';

interface DailyReportViewProps {
  currentUser: Collaborator;
  selectedDate: string;
}

function shiftDateByDays(dateStr: string, deltaDays: number): string {
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return dateStr;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function formatStockStatusLabel(status: string): string {
  if (status === 'TRATADO' || status === 'RESOLVIDO') return 'Tratado';
  if (status === 'NAO_CONSIDERADO') return 'Não considerado';
  return 'Por tratar';
}

function formatExcessActionLabel(action?: string): string {
  if (action === 'PEDIDO_ACAO') return 'Pedido de Ação';
  if (action === 'REVISAO_PARAMETROS') return 'Revisão de Parâmetros';
  return '—';
}

function getStockStatusBadgeClass(status: string): string {
  if (status === 'TRATADO' || status === 'RESOLVIDO') {
    return 'bg-success-tint text-success-ink border border-success-border';
  }
  if (status === 'NAO_CONSIDERADO') {
    return 'bg-surface-container text-on-surface-muted border border-line';
  }
  return 'bg-danger-tint text-danger-ink border border-danger-border font-bold';
}

function formatIpCell(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const normalized = Object.is(val, -0) ? 0 : val;
  return normalized.toFixed(2).replace('.', ',');
}

type ReportViewScope = ReportScope | 'VALIDADES';

export const DailyReportView: React.FC<DailyReportViewProps> = ({ currentUser, selectedDate }) => {
  // Opção de escolher entre 5 tipos de relatório (incluindo Análise de Validades)
  const [reportScope, setReportScope] = useState<ReportViewScope>('TODOS');
  const [reportPeriod, setReportPeriod] = useState<ReportPeriod>('DIA');

  // Seletores de data de acordo com o período
  const [dayDate, setDayDate] = useState<string>(selectedDate);
  const [monthDate, setMonthDate] = useState<string>(selectedDate.slice(0, 7)); // YYYY-MM
  const [yearDate, setYearDate] = useState<string>(selectedDate.slice(0, 4)); // YYYY

  const [report, setReport] = useState<DailyReportSummary | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Estado dedicado para Análise de Validades
  const [rItems, setRItems] = useState<RItem[]>([]);
  const [rTodayLisbon, setRTodayLisbon] = useState<string>(getLisbonTodayIso());
  const [isLoadingValidades, setIsLoadingValidades] = useState(false);
  const [validadesError, setValidadesError] = useState<string | null>(null);

  // Filtros locais do relatório
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  // Debounce da pesquisa para não sobrecarregar o endpoint pesado de relatórios
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearchQuery(searchQuery.trim());
    }, 350);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  // Sincronizar dayDate se selectedDate mudar
  useEffect(() => {
    setDayDate(selectedDate);
    setMonthDate(selectedDate.slice(0, 7));
    setYearDate(selectedDate.slice(0, 4));
  }, [selectedDate]);

  // Determinar o parâmetro de data efetivo enviado à API
  const effectiveDate =
    reportPeriod === 'DIA' || reportPeriod === 'SEMANA'
      ? dayDate
      : reportPeriod === 'MES'
      ? monthDate
      : yearDate;

  const loadValidadesData = useCallback(async (signal?: AbortSignal) => {
    setIsLoadingValidades(true);
    setValidadesError(null);
    try {
      const res = await api.getRItems(signal);
      setRItems(res.items || []);
      setRTodayLisbon(res.todayLisbon || getLisbonTodayIso());
    } catch (err: any) {
      if (api.isAbortError(err)) return;
      setValidadesError(err?.message || 'Erro ao carregar dados de Validades.');
    } finally {
      if (!signal?.aborted) {
        setIsLoadingValidades(false);
      }
    }
  }, []);

  const loadReport = async (signal?: AbortSignal) => {
    if (reportScope === 'VALIDADES') return;
    setIsLoading(true);
    setError(null);
    try {
      const data = await api.getDailyReport(
        effectiveDate,
        {
          period: reportPeriod,
          reportScope,
          articleQuery: debouncedSearchQuery || undefined,
          type: typeFilter || undefined,
          status: statusFilter || undefined,
        },
        signal
      );
      setReport(data);
    } catch (err: any) {
      if (api.isAbortError(err)) return;
      setError(err.message || 'Erro ao carregar relatório operacional.');
    } finally {
      if (!signal?.aborted) {
        setIsLoading(false);
      }
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    if (reportScope === 'VALIDADES') {
      void loadValidadesData(controller.signal);
    } else {
      void loadReport(controller.signal);
    }
    return () => controller.abort();
  }, [effectiveDate, reportPeriod, reportScope, debouncedSearchQuery, typeFilter, statusFilter, loadValidadesData]);

  const handleExportPdf = () => {
    if (!report) return;
    exportDailyReportPdf(report);
  };

  // Anos disponíveis para seleção
  const maxYear = Math.max(Number(selectedDate.slice(0, 4)) || 2026, new Date().getFullYear(), 2026);
  const availableYears = Array.from({ length: Math.max(1, maxYear - 2022) }, (_, i) => String(maxYear - i));

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-6 space-y-5">
      {/* Cabeçalho da Secção Relatórios */}
      <div className="pb-4 border-b border-line">
        <div className="flex items-center gap-2">
          <BarChart3 className="w-5 h-5 text-primary shrink-0" />
          <h1 className="text-xl font-bold text-on-surface tracking-tight">
            Relatórios
          </h1>
          <span className="text-xs text-on-surface-subtle font-medium">
            · Frutas e Legumes
          </span>
        </div>
        <p className="text-xs text-on-surface-muted mt-1">
          Consulta consolidada e exportação de Stocks, PDE, Tarefas e Análise de Validades.
        </p>
      </div>

      {/* 1. SELEÇÃO DE TIPO DE RELATÓRIO E PERÍODO TEMPORAL */}
      <div className="bg-surface-card rounded-2xl border border-line p-3.5 sm:p-4 shadow-xs space-y-3">
        {/* Linha 1: 5 Tipos de Relatório */}
        <div className="space-y-2">
          <span className="block text-[11px] font-bold text-on-surface-muted uppercase tracking-wider">
            Tipo de Relatório
          </span>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
            {(
              [
                { id: 'TODOS', label: 'Todos (Consolidado)', icon: BarChart3 },
                { id: 'STOCKS', label: 'Stocks (Excesso/Reforço)', icon: ShoppingBasket },
                { id: 'PDE', label: 'PDE', icon: Apple },
                { id: 'TAREFAS', label: 'Tarefas (Desempenho)', icon: ClipboardList },
                { id: 'VALIDADES', label: 'Análise de Validades', icon: CalendarClock },
              ] as const
            ).map(opt => {
              const Icon = opt.icon;
              const isSelected = reportScope === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setReportScope(opt.id)}
                  className={`flex items-center justify-center gap-2 p-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer border ${
                    isSelected
                      ? 'bg-primary text-on-primary border-primary shadow-xs'
                      : 'bg-surface-container text-on-surface-muted border-line hover:bg-surface-hover hover:text-on-surface'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Linha 2: 4 Períodos Temporais + Seletor de Data (apenas para relatórios operacionais padrão) */}
        {reportScope !== 'VALIDADES' && (
        <div className="pt-2 border-t border-line-subtle flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold text-on-surface-muted uppercase tracking-wider mr-1">
              Período:
            </span>
            {(['DIA', 'SEMANA', 'MES', 'ANO'] as const).map(p => (
              <button
                key={p}
                type="button"
                onClick={() => setReportPeriod(p)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold uppercase transition-all cursor-pointer border ${
                  reportPeriod === p
                    ? 'bg-primary text-on-primary border-primary shadow-2xs'
                    : 'bg-surface-container text-on-surface-muted border-line hover:bg-surface-hover hover:text-on-surface'
                }`}
              >
                {p === 'DIA' ? 'Dia' : p === 'SEMANA' ? 'Semana' : p === 'MES' ? 'Mês' : 'Ano'}
              </button>
            ))}
          </div>

          {/* Seletor dinâmico de Dia, Semana, Mês ou Ano */}
          <div className="flex flex-wrap items-center gap-2">
            <Calendar className="w-4 h-4 text-amber-ink shrink-0" />
            {reportPeriod === 'DIA' && (
              <input
                type="date"
                value={dayDate}
                onChange={e => setDayDate(e.target.value)}
                className="px-3 py-1.5 text-xs font-semibold bg-surface-container border border-line rounded-xl text-on-surface focus:outline-none focus:ring-2 focus:ring-amber-brand"
              />
            )}

            {reportPeriod === 'SEMANA' && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setDayDate(prev => shiftDateByDays(prev, -7))}
                  title="Semana anterior"
                  className="p-1.5 rounded-xl bg-surface-container border border-line text-on-surface hover:bg-surface-hover transition-colors cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <input
                  type="date"
                  value={dayDate}
                  onChange={e => setDayDate(e.target.value)}
                  className="px-3 py-1.5 text-xs font-semibold bg-surface-container border border-line rounded-xl text-on-surface focus:outline-none focus:ring-2 focus:ring-amber-brand"
                />
                <button
                  type="button"
                  onClick={() => setDayDate(prev => shiftDateByDays(prev, 7))}
                  title="Semana seguinte"
                  className="p-1.5 rounded-xl bg-surface-container border border-line text-on-surface hover:bg-surface-hover transition-colors cursor-pointer"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
                {report?.periodLabel && report.period === 'SEMANA' && (
                  <span className="hidden md:inline-block text-[11px] font-semibold text-amber-ink bg-amber-tint border border-amber-border px-2.5 py-1 rounded-xl">
                    {report.periodLabel}
                  </span>
                )}
              </div>
            )}

            {reportPeriod === 'MES' && (
              <input
                type="month"
                value={monthDate}
                onChange={e => setMonthDate(e.target.value)}
                className="px-3 py-1.5 text-xs font-semibold bg-surface-container border border-line rounded-xl text-on-surface focus:outline-none focus:ring-2 focus:ring-amber-brand"
              />
            )}

            {reportPeriod === 'ANO' && (
              <select
                value={yearDate}
                onChange={e => setYearDate(e.target.value)}
                className="px-3 py-1.5 text-xs font-semibold bg-surface-container border border-line rounded-xl text-on-surface focus:outline-none focus:ring-2 focus:ring-amber-brand cursor-pointer"
              >
                {availableYears.map(yr => (
                  <option key={yr} value={yr} className="bg-surface-card text-on-surface">
                    Ano {yr}
                  </option>
                ))}
              </select>
            )}

            <button
              onClick={handleExportPdf}
              disabled={!report || isLoading}
              className="flex items-center justify-center gap-1.5 px-3.5 py-1.5 bg-primary hover:bg-primary-hover text-on-primary rounded-xl text-xs font-bold shadow-xs hover:shadow transition-all cursor-pointer disabled:opacity-50 shrink-0 ml-auto sm:ml-0"
              title="Exportar Relatório em PDF A4"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Exportar PDF A4</span>
            </button>
          </div>
        </div>
        )}
      </div>

      {/* Vista dedicada: Análise de Validades */}
      {reportScope === 'VALIDADES' ? (
        isLoadingValidades ? (
          <div className="py-16 flex flex-col items-center justify-center gap-3 text-on-surface-muted">
            <div className="w-6 h-6 rounded-full border-2 border-line border-t-primary animate-spin" />
            <span className="text-sm font-medium">A carregar Análise de Validades...</span>
          </div>
        ) : validadesError ? (
          <div className="bg-surface-card rounded-2xl border border-danger-border p-6 text-center space-y-3">
            <p className="text-sm font-semibold text-danger-ink">{validadesError}</p>
            <button
              type="button"
              onClick={() => void loadValidadesData()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-on-primary text-xs font-bold active:scale-95 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Tentar novamente
            </button>
          </div>
        ) : (
          <StatsRTab
            currentUser={currentUser}
            todayLisbon={rTodayLisbon}
            items={rItems}
            embeddedInReports
          />
        )
      ) : (
      <>
      {/* 2. BARRA DE PESQUISA E FILTROS */}
      <div className="bg-surface-card rounded-2xl border border-line p-3.5 sm:p-4 shadow-xs space-y-2.5">
        <div className="relative w-full">
          <Search className="w-4 h-4 text-on-surface-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-2 bg-surface-container border border-line rounded-xl text-xs text-on-surface font-medium focus:bg-surface-card focus:outline-none focus:ring-2 focus:ring-amber-brand"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-3 text-xs">
          <div className="flex items-center gap-1.5 bg-surface-container border border-line rounded-xl px-2.5 py-1.5">
            <span className="text-on-surface-muted font-semibold text-xs whitespace-nowrap">Tipo:</span>
            <select
              value={typeFilter}
              onChange={e => setTypeFilter(e.target.value)}
              className="bg-transparent text-xs text-on-surface focus:outline-none font-bold cursor-pointer"
            >
              <option value="" className="bg-surface-card text-on-surface">Todos</option>
              <option value="EXCESSO" className="bg-surface-card text-on-surface">Excesso de Stock</option>
              <option value="ROTURA" className="bg-surface-card text-on-surface">Pedido de Reforço</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5 bg-surface-container border border-line rounded-xl px-2.5 py-1.5">
            <span className="text-on-surface-muted font-semibold text-xs whitespace-nowrap">Estado:</span>
            <select
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value)}
              className="bg-transparent text-xs text-on-surface focus:outline-none font-bold cursor-pointer"
            >
              <option value="" className="bg-surface-card text-on-surface">Todos</option>
              <option value="POR_TRATAR" className="bg-surface-card text-on-surface">Por tratar</option>
              <option value="TRATADO" className="bg-surface-card text-on-surface">Tratado</option>
              <option value="NAO_CONSIDERADO" className="bg-surface-card text-on-surface">Não considerado</option>
            </select>
          </div>

          {report?.periodLabel && (
            <div className="ml-auto text-[11px] text-on-surface-muted font-medium hidden md:block">
              Período selecionado: <strong className="text-on-surface">{report.periodLabel}</strong>
            </div>
          )}
        </div>
      </div>

      {error && (
        <div className="p-3 bg-danger-tint border border-danger-border rounded-xl text-xs text-danger-ink font-medium">
          {error}
        </div>
      )}

      {report && (
        <>
          {/* CARTÕES DE RESUMO (KPIs) */}
          {(reportScope === 'STOCKS' || reportScope === 'TODOS') && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
              <div className="bg-surface-card rounded-2xl border border-line p-3 sm:p-4 shadow-2xs space-y-1">
                <div className="text-[10px] sm:text-[11px] font-bold text-on-surface-muted uppercase tracking-wider">
                  Excesso de Stock
                </div>
                <div className="text-lg sm:text-2xl font-bold text-on-surface font-mono">
                  {report.metrics.excessCount}{' '}
                  <span className="text-xs font-normal text-on-surface-subtle font-sans">
                    ({report.metrics.excessBoxesTotal} cx)
                  </span>
                </div>
                <div className="text-[10px] sm:text-[11px] text-on-surface-subtle truncate">
                  {report.metrics.distinctArticlesExcess} artigos distintos
                </div>
              </div>

              <div className="bg-surface-card rounded-2xl border border-danger-border p-3 sm:p-4 shadow-2xs space-y-1">
                <div className="text-[10px] sm:text-[11px] font-bold text-danger-ink uppercase tracking-wider">
                  Pedido de Reforço
                </div>
                <div className="text-lg sm:text-2xl font-bold text-danger-ink font-mono">
                  {report.metrics.ruptureCount}{' '}
                  <span className="text-xs font-normal text-on-surface-subtle font-sans">reg.</span>
                </div>
                <div className="text-[10px] sm:text-[11px] text-danger-ink/80 truncate">
                  Artigos com pedido de reforço
                </div>
              </div>

              <div className="bg-surface-card rounded-2xl border border-danger-border p-3 sm:p-4 shadow-2xs space-y-1">
                <div className="text-[10px] sm:text-[11px] font-bold text-danger-ink uppercase tracking-wider">
                  Por Tratar
                </div>
                <div className="text-lg sm:text-2xl font-bold text-danger-ink font-mono">
                  {report.metrics.pendingTreatmentCount}{' '}
                  <span className="text-xs font-normal text-on-surface-subtle font-sans">pendentes</span>
                </div>
                <div className="text-[10px] sm:text-[11px] text-danger-ink/80 truncate">
                  A aguardar resolução operacional
                </div>
              </div>

              <div className="bg-amber-tint/70 rounded-2xl border border-amber-border p-3 sm:p-4 shadow-2xs space-y-1">
                <div className="text-[10px] sm:text-[11px] font-bold text-amber-ink uppercase tracking-wider">
                  Pendências Anteriores
                </div>
                <div className="text-lg sm:text-2xl font-bold text-on-surface font-mono">
                  {report.previousPendingMetrics.count}{' '}
                  <span className="text-xs font-normal text-on-surface-muted font-sans">
                    ({report.previousPendingMetrics.excessBoxesTotal} cx)
                  </span>
                </div>
                <div className="text-[10px] sm:text-[11px] text-amber-ink truncate">
                  Abertas antes deste período
                </div>
              </div>
            </div>
          )}

          {/* KPIs específicos de PDE */}
          {reportScope === 'PDE' && report.pdeMetrics && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3">
              <div className="bg-surface-card rounded-2xl border border-line p-3 sm:p-4 shadow-2xs space-y-1">
                <div className="text-[11px] font-bold text-on-surface-muted uppercase tracking-wider">
                  Total Pedidos PDE
                </div>
                <div className="text-2xl font-bold text-on-surface font-mono">
                  {report.pdeMetrics.totalCount}
                </div>
                <div className="text-[11px] text-on-surface-subtle">
                  Registados no período selecionado
                </div>
              </div>

              <div className="bg-danger-tint/70 rounded-2xl border border-danger-border p-3 sm:p-4 shadow-2xs space-y-1">
                <div className="text-[11px] font-bold text-danger-ink uppercase tracking-wider">
                  PDE Pendentes
                </div>
                <div className="text-2xl font-bold text-danger-ink font-mono">
                  {report.pdeMetrics.pendingCount}
                </div>
                <div className="text-[11px] text-danger-ink/80">A aguardar decisão administrativa</div>
              </div>

              <div className="bg-success-tint/70 rounded-2xl border border-success-border p-3 sm:p-4 shadow-2xs space-y-1">
                <div className="text-[11px] font-bold text-success-ink uppercase tracking-wider">
                  PDE Resolvidos
                </div>
                <div className="text-2xl font-bold text-success-ink font-mono">
                  {report.pdeMetrics.resolvedCount}
                </div>
                <div className="text-[11px] text-success-ink/80">Concluídos com ação tomada</div>
              </div>
            </div>
          )}

          {/* KPIs específicos de TAREFAS */}
          {reportScope === 'TAREFAS' && report.tasksMetrics && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
              <div className="bg-surface-card rounded-2xl border border-line p-3 sm:p-4 shadow-2xs space-y-1">
                <div className="text-[11px] font-bold text-on-surface-muted uppercase tracking-wider">
                  Total de Tarefas
                </div>
                <div className="text-xl sm:text-2xl font-bold text-on-surface font-mono">
                  {report.tasksMetrics.totalTasks}
                </div>
                <div className="text-[11px] text-on-surface-subtle">Distribuídas aos colaboradores</div>
              </div>

              <div className="bg-success-tint/70 rounded-2xl border border-success-border p-3 sm:p-4 shadow-2xs space-y-1">
                <div className="text-[11px] font-bold text-success-ink uppercase tracking-wider">
                  Concluídas
                </div>
                <div className="text-xl sm:text-2xl font-bold text-success-ink font-mono">
                  {report.tasksMetrics.completedTasks}
                </div>
                <div className="text-[11px] text-success-ink/80">Executadas com sucesso</div>
              </div>

              <div className="bg-danger-tint/70 rounded-2xl border border-danger-border p-3 sm:p-4 shadow-2xs space-y-1">
                <div className="text-[11px] font-bold text-danger-ink uppercase tracking-wider">
                  Não Feitas
                </div>
                <div className="text-xl sm:text-2xl font-bold text-danger-ink font-mono">
                  {report.tasksMetrics.notDoneTasks}
                </div>
                <div className="text-[11px] text-danger-ink/80">Com anomalia ou não executadas</div>
              </div>

              <div className="bg-amber-tint/70 rounded-2xl border border-amber-border p-3 sm:p-4 shadow-2xs space-y-1">
                <div className="text-[11px] font-bold text-amber-ink uppercase tracking-wider">
                  Taxa de Cumprimento
                </div>
                <div className="text-xl sm:text-2xl font-bold text-on-surface font-mono">
                  {report.tasksMetrics.globalCompletionRate}%
                </div>
                <div className="text-[11px] text-amber-ink">Média geral no período</div>
              </div>
            </div>
          )}

          {/* 1. SECÇÃO: EXCESSO DE STOCK */}
          {(reportScope === 'STOCKS' || reportScope === 'TODOS') && (
            <div className="space-y-3 pt-2">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 pb-1 border-b border-line">
                <h2 className="text-sm font-bold text-on-surface uppercase tracking-wide">
                  1. Excesso de Stock no Período ({report.dayExcessRecords.length})
                </h2>
                <span className="text-xs font-mono text-on-surface-muted">
                  Total caixas: {report.metrics.excessBoxesTotal} cx
                </span>
              </div>

              {report.dayExcessRecords.length === 0 ? (
                <div className="p-4 bg-surface-container rounded-xl text-xs text-on-surface-muted italic border border-line">
                  Nenhum registo de excesso de stock para os filtros e período selecionados.
                </div>
              ) : (
                <div className="bg-surface-card rounded-2xl border border-line shadow-xs overflow-hidden">
                  <div className="overflow-x-auto w-full max-w-full">
                    <table className="w-full text-left text-xs min-w-[720px]">
                      <thead className="bg-surface-container border-b border-line text-on-surface-muted font-semibold">
                        <tr>
                          <th className="py-2.5 px-3.5">SKU</th>
                          <th className="py-2.5 px-3.5">Artigo</th>
                          <th className="py-2.5 px-3.5 text-right">Caixas</th>
                          <th className="py-2.5 px-3.5">Tipo Data</th>
                          <th className="py-2.5 px-3.5">Data</th>
                          <th className="py-2.5 px-3.5">Ação</th>
                          <th className="py-2.5 px-3.5">Autor</th>
                          <th className="py-2.5 px-3.5">Tratamento</th>
                          <th className="py-2.5 px-3.5">Estado</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line-subtle">
                        {report.dayExcessRecords.map(r => {
                          const isExpired = r.dateType === 'Validade' && isDateInPast(r.stockDate);

                          return (
                            <tr key={r.id} className="hover:bg-surface-container/60 transition-colors">
                              <td className="py-2.5 px-3.5 font-mono font-medium text-on-surface-muted whitespace-nowrap">
                                {r.articleSku}
                              </td>
                              <td className="py-2.5 px-3.5 font-semibold text-on-surface">
                                {r.articleDescription}
                              </td>
                              <td className="py-2.5 px-3.5 text-right font-mono font-bold text-on-surface whitespace-nowrap">
                                {r.boxes} cx
                              </td>
                              <td className="py-2.5 px-3.5 font-medium text-on-surface-muted whitespace-nowrap">
                                {r.dateType}
                              </td>
                              <td className="py-2.5 px-3.5 whitespace-nowrap">
                                <span className={isExpired ? 'text-danger-ink font-bold' : 'text-on-surface-muted font-mono'}>
                                  {formatDatePt(r.stockDate)}
                                </span>
                                {isExpired && (
                                  <span className="ml-1 text-[10px] bg-danger-tint text-danger-ink px-1.5 py-0.5 rounded-full font-bold border border-danger-border">
                                    VENCIDA
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-3.5 text-on-surface font-medium whitespace-nowrap">
                                {formatExcessActionLabel(r.excessAction)}
                              </td>
                              <td className="py-2.5 px-3.5 text-on-surface whitespace-nowrap">
                                {r.authorName}
                              </td>
                              <td className="py-2.5 px-3.5 text-on-surface-muted font-mono whitespace-nowrap">
                                {formatDatePt(r.treatmentDate)}
                              </td>
                              <td className="py-2.5 px-3.5 whitespace-nowrap">
                                <span
                                  className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${getStockStatusBadgeClass(r.status)}`}
                                >
                                  {formatStockStatusLabel(r.status)}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 2. SECÇÃO: ROTURA FREQUENTE */}
          {(reportScope === 'STOCKS' || reportScope === 'TODOS') && (
            <div className="space-y-3 pt-3">
              <div className="flex items-center justify-between pb-1 border-b border-line">
                <h2 className="text-sm font-bold text-on-surface uppercase tracking-wide">
                  2. Pedidos de Reforço ({report.dayRuptureRecords.length})
                </h2>
              </div>

              {report.dayRuptureRecords.length === 0 ? (
                <div className="p-4 bg-surface-container rounded-xl text-xs text-on-surface-muted italic border border-line">
                  Nenhum pedido de reforço para os filtros e período selecionados.
                </div>
              ) : (
                <div className="bg-surface-card rounded-2xl border border-line shadow-xs overflow-hidden">
                  <div className="overflow-x-auto w-full max-w-full">
                    <table className="w-full text-left text-xs min-w-[700px]">
                      <thead className="bg-surface-container border-b border-line text-on-surface-muted font-semibold">
                        <tr>
                          <th className="py-2.5 px-3.5">SKU</th>
                          <th className="py-2.5 px-3.5">Artigo</th>
                          <th className="py-2.5 px-3.5">Indicação</th>
                          <th className="py-2.5 px-3.5">Contexto / Observação</th>
                          <th className="py-2.5 px-3.5">Autor</th>
                          <th className="py-2.5 px-3.5">Data Tratamento</th>
                          <th className="py-2.5 px-3.5">Estado</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line-subtle">
                        {report.dayRuptureRecords.map(r => (
                          <tr key={r.id} className="hover:bg-surface-container/60 transition-colors">
                            <td className="py-2.5 px-3.5 font-mono font-medium text-on-surface-muted whitespace-nowrap">
                              {r.articleSku}
                            </td>
                            <td className="py-2.5 px-3.5 font-semibold text-on-surface">
                              {r.articleDescription}
                            </td>
                            <td className="py-2.5 px-3.5 text-danger-ink font-bold whitespace-nowrap">
                              Pedido de Reforço
                            </td>
                            <td className="py-2.5 px-3.5 text-on-surface-muted italic">
                              {r.observation || 'Sem observações adicionais'}
                            </td>
                            <td className="py-2.5 px-3.5 text-on-surface whitespace-nowrap">
                              {r.authorName}
                            </td>
                            <td className="py-2.5 px-3.5 text-on-surface-muted font-mono whitespace-nowrap">
                              {formatDatePt(r.treatmentDate)}
                            </td>
                            <td className="py-2.5 px-3.5 whitespace-nowrap">
                              <span
                                className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${getStockStatusBadgeClass(r.status)}`}
                              >
                                {formatStockStatusLabel(r.status)}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 3. SECÇÃO: PENDÊNCIAS ANTERIORES */}
          {(reportScope === 'STOCKS' || reportScope === 'TODOS') && report.previousPendingRecords.length > 0 && (
            <div className="space-y-3 pt-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-1 border-b border-danger-border">
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <h2 className="text-sm font-bold text-danger-ink uppercase tracking-wide">
                    3. Pendências Anteriores por Tratar ({report.previousPendingRecords.length})
                  </h2>
                  <span className="text-[10px] sm:text-[11px] text-danger-ink bg-danger-tint px-2.5 py-0.5 rounded-full border border-danger-border font-semibold break-words">
                    Abertas antes de {formatDatePt(effectiveDate)}
                  </span>
                </div>
                <span className="text-xs font-mono font-bold text-danger-ink shrink-0 self-start sm:self-auto">
                  Subtotal: {report.previousPendingMetrics.excessBoxesTotal} cx
                </span>
              </div>

              <div className="bg-surface-card rounded-2xl border border-danger-border shadow-xs overflow-hidden">
                <div className="overflow-x-auto w-full max-w-full">
                  <table className="w-full text-left text-xs min-w-[750px]">
                    <thead className="bg-danger-tint border-b border-danger-border text-danger-ink font-semibold">
                      <tr>
                        <th className="py-2.5 px-3.5">Tipo</th>
                        <th className="py-2.5 px-3.5">SKU</th>
                        <th className="py-2.5 px-3.5">Artigo</th>
                        <th className="py-2.5 px-3.5">Detalhe Operacional</th>
                        <th className="py-2.5 px-3.5">Data Registo</th>
                        <th className="py-2.5 px-3.5">Data Tratamento</th>
                        <th className="py-2.5 px-3.5">Autor</th>
                        <th className="py-2.5 px-3.5">Estado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line-subtle">
                      {report.previousPendingRecords.map(r => (
                        <tr key={r.id} className="hover:bg-surface-container/60 transition-colors">
                          <td className="py-2.5 px-3.5 whitespace-nowrap">
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                r.type === 'EXCESSO'
                                  ? 'bg-amber-tint text-amber-ink border-amber-border'
                                  : 'bg-danger-tint text-danger-ink border-danger-border'
                              }`}
                            >
                              {r.type === 'EXCESSO' ? 'Excesso' : 'Pedido de Reforço'}
                            </span>
                          </td>
                          <td className="py-2.5 px-3.5 font-mono font-medium text-on-surface-muted whitespace-nowrap">
                            {r.articleSku}
                          </td>
                          <td className="py-2.5 px-3.5 font-semibold text-on-surface">
                            {r.articleDescription}
                          </td>
                          <td className="py-2.5 px-3.5">
                            {r.type === 'EXCESSO' ? (
                              <span className="font-semibold text-on-surface-muted">
                                <span className="font-mono text-on-surface font-bold">{r.boxes}</span> cx
                                <span className="text-on-surface-subtle mx-1">·</span>
                                <span>{r.dateType} {formatDatePt(r.stockDate)}</span>
                                {r.excessAction && (
                                  <>
                                    <span className="text-on-surface-subtle mx-1">·</span>
                                    <span className="text-on-surface">{formatExcessActionLabel(r.excessAction)}</span>
                                  </>
                                )}
                              </span>
                            ) : (
                              <span className="text-danger-ink font-bold">Pedido de Reforço</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3.5 font-mono text-on-surface-subtle whitespace-nowrap">
                            {formatDatePt(r.registrationDate)}
                          </td>
                          <td className="py-2.5 px-3.5 font-mono text-danger-ink font-bold whitespace-nowrap">
                            {formatDatePt(r.treatmentDate)}
                          </td>
                          <td className="py-2.5 px-3.5 text-on-surface whitespace-nowrap">
                            {r.authorName}
                          </td>
                          <td className="py-2.5 px-3.5 whitespace-nowrap">
                            <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${getStockStatusBadgeClass(r.status)}`}>
                              {formatStockStatusLabel(r.status)}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* 4. SECÇÃO: PEDIDOS DE QUALIDADE PDE */}
          {(reportScope === 'PDE' || reportScope === 'TODOS') && (
            <div className="space-y-3 pt-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-1 border-b border-line">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-bold text-on-surface uppercase tracking-wide">
                    4. Pedidos de Qualidade (PDE) ({report.pdeRecords?.length || 0})
                  </h2>
                  <span className="text-[11px] bg-surface-container text-on-surface px-2 py-0.5 rounded-full border border-line font-semibold">
                    {report.periodLabel || formatDatePt(effectiveDate)}
                  </span>
                </div>
                {report.pdeMetrics && (
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="px-2 py-0.5 bg-danger-tint text-danger-ink border border-danger-border rounded-lg font-bold">
                      {report.pdeMetrics.pendingCount} Pendentes
                    </span>
                    <span className="px-2 py-0.5 bg-success-tint text-success-ink border border-success-border rounded-lg font-bold">
                      {report.pdeMetrics.resolvedCount} Resolvidos
                    </span>
                    {(report.pdeMetrics.notConsideredCount || 0) > 0 && (
                      <span className="px-2 py-0.5 bg-surface-container text-on-surface-muted border border-line rounded-lg font-bold">
                        {report.pdeMetrics.notConsideredCount} Não considerados
                      </span>
                    )}
                  </div>
                )}
              </div>

              {(!report.pdeRecords || report.pdeRecords.length === 0) ? (
                <div className="p-4 bg-surface-container rounded-xl text-xs text-on-surface-muted italic border border-line">
                  Nenhum pedido de PDE de qualidade registado para este período.
                </div>
              ) : (
                <div className="bg-surface-card rounded-2xl border border-line shadow-xs overflow-hidden">
                  <div className="overflow-x-auto w-full max-w-full">
                    <table className="w-full text-left text-xs min-w-[760px]">
                      <thead className="bg-surface-container border-b border-line text-on-surface-muted font-semibold">
                        <tr>
                          <th className="py-2.5 px-3.5">SKU</th>
                          <th className="py-2.5 px-3.5">Artigo</th>
                          <th className="py-2.5 px-3.5">Qtd.</th>
                          <th className="py-2.5 px-3.5">Lote</th>
                          <th className="py-2.5 px-3.5">Validade</th>
                          <th className="py-2.5 px-3.5">Motivo de Qualidade</th>
                          <th className="py-2.5 px-3.5">Colaborador</th>
                          <th className="py-2.5 px-3.5 text-center">Fotos</th>
                          <th className="py-2.5 px-3.5">Estado</th>
                          <th className="py-2.5 px-3.5 text-right">Ação A4</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line-subtle">
                        {report.pdeRecords.map(p => (
                          <tr key={p.id} className="hover:bg-surface-container/60 transition-colors">
                            <td className="py-2.5 px-3.5 font-mono font-medium text-on-surface-muted whitespace-nowrap">
                              {p.sku}
                            </td>
                            <td className="py-2.5 px-3.5 font-semibold text-on-surface">
                              {p.articleDescription}
                            </td>
                            <td className="py-2.5 px-3.5 font-mono text-on-surface-muted whitespace-nowrap">
                              {p.quantityUnits ? `${p.quantityUnits} un.` : '—'}
                            </td>
                            <td className="py-2.5 px-3.5 font-mono text-on-surface-muted whitespace-nowrap">
                              {p.batchNumber}
                            </td>
                            <td className="py-2.5 px-3.5 font-mono text-on-surface-muted whitespace-nowrap">
                              {formatDatePt(p.expirationDate)}
                            </td>
                            <td className="py-2.5 px-3.5 text-danger-ink font-medium">
                              {p.defectReason}
                            </td>
                            <td className="py-2.5 px-3.5 text-on-surface whitespace-nowrap">
                              {p.submittedByName}
                            </td>
                            <td className="py-2.5 px-3.5 text-center whitespace-nowrap">
                              <span className="inline-flex items-center gap-1 font-mono text-on-surface-muted bg-surface-container px-2 py-0.5 rounded-full border border-line">
                                <Camera className="w-3 h-3 text-amber-ink" />
                                <span>{p.photos?.length || 0}</span>
                              </span>
                            </td>
                            <td className="py-2.5 px-3.5 whitespace-nowrap">
                              <span
                                className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${
                                  p.status === 'RESOLVIDO'
                                    ? 'bg-success-tint text-success-ink border-success-border'
                                    : p.status === 'NAO_CONSIDERADO'
                                    ? 'bg-surface-container text-on-surface-muted border-line'
                                    : 'bg-danger-tint text-danger-ink border-danger-border'
                                }`}
                              >
                                {p.status === 'RESOLVIDO'
                                  ? 'Resolvido'
                                  : p.status === 'NAO_CONSIDERADO'
                                  ? 'Não considerado'
                                  : 'Pendente'}
                              </span>
                            </td>
                            <td className="py-2.5 px-3.5 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => exportSinglePdeA4Pdf(p)}
                                title="Gerar e imprimir Ficha PDE em formato A4"
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold text-amber-ink bg-amber-tint hover:bg-amber-brand/25 border border-amber-border transition-colors cursor-pointer"
                              >
                                <Printer className="w-3.5 h-3.5" />
                                <span>Ficha A4</span>
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 5. SECÇÃO: DESEMPENHO E CONCLUSÃO DE TAREFAS POR COLABORADOR */}
          {(reportScope === 'TAREFAS' || reportScope === 'TODOS') && (
            <div className="space-y-3 pt-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 pb-1 border-b border-line">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-amber-ink" />
                  <h2 className="text-sm font-bold text-on-surface uppercase tracking-wide">
                    5. Conclusão de Tarefas por Colaborador ({report.collaboratorTasks?.length || 0})
                  </h2>
                </div>
                <span className="text-xs text-on-surface-muted font-medium">
                  {report.periodLabel || formatDatePt(effectiveDate)}
                </span>
              </div>

              {(!report.collaboratorTasks || report.collaboratorTasks.length === 0) ? (
                <div className="p-4 bg-surface-container rounded-xl text-xs text-on-surface-muted italic border border-line">
                  Nenhum colaborador com tarefas registadas para este período.
                </div>
              ) : (
                <div className="bg-surface-card rounded-2xl border border-line shadow-xs overflow-hidden">
                  <div className="overflow-x-auto w-full max-w-full">
                    <table className="w-full text-left text-xs min-w-[880px]">
                      <thead className="bg-surface-container border-b border-line text-on-surface-muted font-semibold">
                        <tr>
                          <th className="py-2.5 px-3.5">Nº Mec.</th>
                          <th className="py-2.5 px-3.5">Colaborador</th>
                          <th className="py-2.5 px-3.5 text-center">Total Tarefas</th>
                          <th className="py-2.5 px-3.5 text-center">Concluídas</th>
                          <th className="py-2.5 px-3.5 text-center">Não Feitas</th>
                          <th className="py-2.5 px-3.5 text-center">Por Assinalar</th>
                          <th className="py-2.5 px-3.5">
                            Taxa de Cumprimento ({reportPeriod === 'SEMANA' ? 'Semana' : reportPeriod === 'MES' ? 'Mês' : reportPeriod === 'ANO' ? 'Ano' : 'Dia'})
                          </th>
                          <th className="py-2.5 px-3.5 text-right">IP Dia</th>
                          <th className="py-2.5 px-3.5 text-right">IP Mês</th>
                          <th className="py-2.5 px-3.5 text-right">IP Ano ({effectiveDate.slice(0, 4)})</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line-subtle">
                        {report.collaboratorTasks.map(c => (
                            <tr key={c.mecanographicNumber} className="hover:bg-surface-container/60 transition-colors">
                              <td className="py-2.5 px-3.5 font-mono font-bold text-on-surface-muted whitespace-nowrap">
                                {c.mecanographicNumber}
                              </td>
                              <td className="py-2.5 px-3.5 font-semibold text-on-surface">
                                {c.name}
                              </td>
                              <td className="py-2.5 px-3.5 text-center font-mono tabular-nums font-bold text-on-surface">
                                {c.totalTasks}
                              </td>
                              <td className="py-2.5 px-3.5 text-center font-mono tabular-nums font-bold text-success-ink">
                                <span className="inline-flex items-center gap-1 bg-success-tint text-success-ink px-2 py-0.5 rounded-full border border-success-border">
                                  <CheckCircle2 className="w-3 h-3 text-success" />
                                  {c.completedTasks}
                                </span>
                              </td>
                              <td className="py-2.5 px-3.5 text-center font-mono tabular-nums font-bold text-danger-ink">
                                <span className="inline-flex items-center gap-1 bg-danger-tint text-danger-ink px-2 py-0.5 rounded-full border border-danger-border">
                                  <XCircle className="w-3 h-3 text-danger" />
                                  {c.notDoneTasks}
                                </span>
                              </td>
                              <td className="py-2.5 px-3.5 text-center font-mono tabular-nums text-amber-ink">
                                <span className="inline-flex items-center gap-1 bg-amber-tint text-amber-ink px-2 py-0.5 rounded-full border border-amber-border">
                                  <Clock className="w-3 h-3 text-amber-ink" />
                                  {c.pendingTasks}
                                </span>
                              </td>
                              <td className="py-2.5 px-3.5 whitespace-nowrap">
                                <div className="flex items-center gap-2">
                                  <div className="w-20 bg-surface-container rounded-full h-2 overflow-hidden border border-line-subtle">
                                    <div
                                      className={`h-full transition-all rounded-full ${
                                        c.completionRate >= 80
                                          ? 'bg-success'
                                          : c.completionRate >= 50
                                          ? 'bg-amber-brand'
                                          : 'bg-danger'
                                      }`}
                                      style={{ width: `${c.completionRate}%` }}
                                    />
                                  </div>
                                  <span className="font-mono tabular-nums font-bold text-xs text-on-surface">
                                    {c.completionRate}%
                                  </span>
                                </div>
                              </td>
                              {c.ipScore?.eligible ? (
                                <>
                                  <td className="py-2.5 px-3.5 text-right font-mono tabular-nums font-bold text-on-surface whitespace-nowrap">
                                    {formatIpCell(c.ipScore.ipDia)}
                                  </td>
                                  <td className="py-2.5 px-3.5 text-right font-mono tabular-nums font-bold text-primary whitespace-nowrap">
                                    {formatIpCell(c.ipScore.ipMes)}
                                  </td>
                                  <td className="py-2.5 px-3.5 text-right font-mono tabular-nums font-black text-on-surface whitespace-nowrap">
                                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-lg bg-surface-container border border-line">
                                      {formatIpCell(c.ipScore.ipAno)}
                                    </span>
                                  </td>
                                </>
                              ) : (
                                <>
                                  <td className="py-2.5 px-3.5 text-right text-[11px] font-semibold text-on-surface-subtle italic whitespace-nowrap">
                                    Isento
                                  </td>
                                  <td className="py-2.5 px-3.5 text-right text-[11px] font-semibold text-on-surface-subtle italic whitespace-nowrap">
                                    Isento
                                  </td>
                                  <td className="py-2.5 px-3.5 text-right text-[11px] font-semibold text-on-surface-subtle italic whitespace-nowrap">
                                    Isento
                                  </td>
                                </>
                              )}
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}
      </>
      )}
    </div>
  );
};
