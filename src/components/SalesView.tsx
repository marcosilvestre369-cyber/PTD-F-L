import React, { useState, useEffect, useRef } from 'react';
import {
  Collaborator,
  SalesDashboardSummary,
  SalesDayRow,
  CollaboratorSalesPopupData,
} from '../types/index.ts';
import { api } from '../services/api.ts';
import { SalesPopupModal } from './SalesPopupModal.tsx';
import {
  TrendingUp,
  TrendingDown,
  Target,
  Trophy,
  RefreshCw,
  Save,
  Trash2,
  Eye,
  CheckCircle2,
  AlertCircle,
  Calendar,
  Pencil,
  BarChart3,
} from 'lucide-react';

interface SalesViewProps {
  currentUser: Collaborator;
}

const formatEur = (value: number): string =>
  `${value.toLocaleString('pt-PT', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} €`;

const formatEurNoDecimals = (value: number): string =>
  `${value.toLocaleString('pt-PT', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })} €`;

const formatDatePt = (isoDate: string): string => {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
};

const formatSignedPct = (pct: number | null): string => {
  if (pct === null || !Number.isFinite(pct)) return 'N/A';
  const sign = pct > 0 ? '+' : '';
  return `${sign}${pct.toLocaleString('pt-PT', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}%`;
};

const formatSignedEur = (amount: number): string => {
  const sign = amount > 0 ? '+' : '';
  return `${sign}${formatEur(amount)}`;
};

function parseInputEur(raw: string): number | null {
  let cleaned = raw
    .replace(/EUR/gi, '')
    .replace(/€/g, '')
    .replace(/[\s\u00A0]/g, '')
    .trim();
  if (!cleaned) return null;
  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');
  if (lastComma !== -1 && lastDot !== -1) {
    if (lastComma > lastDot) {
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (lastComma !== -1) {
    cleaned = cleaned.replace(',', '.');
  }
  const num = Number(cleaned);
  return Number.isFinite(num) ? Math.round((num + Number.EPSILON) * 100) / 100 : null;
}

export const SalesView: React.FC<SalesViewProps> = ({ currentUser }) => {
  const isAdmin = currentUser.role === 'ADMIN';
  const isAdmin2 = currentUser.role === 'ADMIN_2';
  const isCollaborator = currentUser.role === 'COLABORADOR';

  const [dashboard, setDashboard] = useState<SalesDashboardSummary | null>(null);
  const [collaboratorPopup, setCollaboratorPopup] = useState<CollaboratorSalesPopupData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [selectedDayDate, setSelectedDayDate] = useState<string>('2026-12-01');
  const [amountInput, setAmountInput] = useState<string>('');
  const [isSaving, setIsSaving] = useState(false);

  const [confirmDeleteDate, setConfirmDeleteDate] = useState<string | null>(null);
  const [confirmFormDelete, setConfirmFormDelete] = useState(false);
  const [deletingDate, setDeletingDate] = useState<string | null>(null);

  const [previewPopup, setPreviewPopup] = useState<CollaboratorSalesPopupData | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);

  const [hoveredDay, setHoveredDay] = useState<SalesDayRow | null>(null);
  const formCardRef = useRef<HTMLDivElement | null>(null);

  const loadCollaboratorPopup = async (signal?: AbortSignal) => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const res = await api.getSalesPopup(false, signal, true);
      setCollaboratorPopup(res.popup || null);
    } catch (err: any) {
      if (!api.isAbortError(err)) {
        setErrorMsg(err?.message || 'Não foi possível carregar o resumo de vendas.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  const loadDashboard = async (syncDefaultForm = false, signal?: AbortSignal) => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const data = await api.getSalesDashboard(signal);
      setDashboard(data);
      if (syncDefaultForm) {
        const defaultDate = data.suggestedYesterdayDate || '2026-12-01';
        setSelectedDayDate(defaultDate);
        const existingRow = data.days.find(d => d.date2026 === defaultDate);
        setAmountInput(
          existingRow && existingRow.sales2026 !== null
            ? existingRow.sales2026.toFixed(2).replace('.', ',')
            : ''
        );
      }
    } catch (err: any) {
      if (!api.isAbortError(err)) {
        setErrorMsg(err?.message || 'Não foi possível carregar os dados de vendas.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    if (isCollaborator) {
      void loadCollaboratorPopup(controller.signal);
    } else {
      void loadDashboard(true, controller.signal);
    }
    return () => controller.abort();
  }, [currentUser.id, isCollaborator]);

  const handleDaySelectChange = (nextDate: string) => {
    setSelectedDayDate(nextDate);
    setConfirmFormDelete(false);
    setErrorMsg(null);
    setSuccessMsg(null);
    const existingRow = dashboard?.days.find(d => d.date2026 === nextDate);
    if (existingRow && existingRow.sales2026 !== null) {
      setAmountInput(existingRow.sales2026.toFixed(2).replace('.', ','));
    } else {
      setAmountInput('');
    }
  };

  const handleEditRow = (row: SalesDayRow) => {
    if (!isAdmin) {
      setHoveredDay(row);
      return;
    }
    setSelectedDayDate(row.date2026);
    setConfirmFormDelete(false);
    setAmountInput(row.sales2026 !== null ? row.sales2026.toFixed(2).replace('.', ',') : '');
    setErrorMsg(null);
    setSuccessMsg(null);
    formCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const handleSaveDailySales = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setErrorMsg(null);
    setSuccessMsg(null);

    const parsed = parseInputEur(amountInput);
    if (parsed === null) {
      setErrorMsg('Introduza um valor de vendas válido em euros (ex: 26450,00).');
      return;
    }

    setIsSaving(true);
    try {
      const res = await api.saveDailySales(selectedDayDate, parsed);
      setDashboard(res.dashboard);
      setConfirmFormDelete(false);
      setAmountInput(parsed.toFixed(2).replace('.', ','));
      setSuccessMsg(
        `Vendas de ${formatDatePt(selectedDayDate)} gravadas (${formatEur(parsed)}). Os colaboradores verão o resumo diário no próximo acesso.`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'Erro ao gravar o valor de vendas.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteEntry = async (date: string) => {
    if (!isAdmin) return;
    setDeletingDate(date);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await api.deleteDailySales(date);
      setDashboard(res.dashboard);
      setConfirmDeleteDate(null);
      setConfirmFormDelete(false);
      if (selectedDayDate === date) {
        setAmountInput('');
      }
      setSuccessMsg(`Vendas do dia ${formatDatePt(date)} apagadas com sucesso.`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Erro ao remover registo de vendas.');
    } finally {
      setDeletingDate(null);
    }
  };

  const handleOpenPreview = async () => {
    setIsLoadingPreview(true);
    setErrorMsg(null);
    try {
      const res = await api.getSalesPopup(true);
      if (res.popup) {
        setPreviewPopup(res.popup);
      } else {
        setErrorMsg('Registe primeiro pelo menos um dia de vendas em dezembro de 2026 para pré-visualizar o pop-up.');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Erro ao carregar pré-visualização do pop-up.');
    } finally {
      setIsLoadingPreview(false);
    }
  };

  // Perfil Colaborador: apenas mostra o pop-up do último dia de vendas introduzido
  if (isCollaborator) {
    if (isLoading && !collaboratorPopup) {
      return (
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-12 flex items-center justify-center text-sm text-on-surface-muted gap-2.5">
          <div className="w-4 h-4 rounded-full border-2 border-line border-t-primary animate-spin" />
          <span>A carregar resumo de vendas...</span>
        </div>
      );
    }

    if (errorMsg) {
      return (
        <div className="max-w-2xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
          <div className="bg-danger-tint border border-danger-border text-danger-ink rounded-xl p-4 text-sm flex items-center justify-between gap-3">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => void loadCollaboratorPopup()}
              className="px-3 py-1.5 rounded-lg bg-surface-card border border-line text-on-surface text-xs font-semibold cursor-pointer"
            >
              Tentar novamente
            </button>
          </div>
        </div>
      );
    }

    if (!collaboratorPopup) {
      return (
        <div className="max-w-2xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
          <div className="bg-surface-card border border-line rounded-2xl p-8 text-center space-y-3">
            <div className="w-12 h-12 rounded-xl bg-surface-container border border-line text-primary flex items-center justify-center mx-auto">
              <TrendingUp className="w-6 h-6" />
            </div>
            <h2 className="text-base sm:text-lg font-bold text-on-surface">
              Ainda sem vendas registadas
            </h2>
            <p className="text-xs sm:text-sm text-on-surface-muted max-w-md mx-auto">
              Assim que a administração introduzir as vendas do dia anterior, o resumo diário ficará disponível aqui.
            </p>
          </div>
        </div>
      );
    }

    return (
      <div className="max-w-3xl mx-auto px-3 sm:px-6 lg:px-8 py-6 sm:py-8">
        <SalesPopupModal data={collaboratorPopup} mode="inline" />
      </div>
    );
  }

  if (isLoading && !dashboard) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 flex items-center justify-center text-sm text-on-surface-muted gap-2.5">
        <div className="w-4 h-4 rounded-full border-2 border-line border-t-primary animate-spin" />
        <span>A carregar histórico de vendas...</span>
      </div>
    );
  }

  if (!dashboard) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="bg-danger-tint border border-danger-border text-danger-ink rounded-xl p-4 text-sm flex items-center justify-between gap-3">
          <span>{errorMsg || 'Erro ao carregar o painel de vendas.'}</span>
          <button
            type="button"
            onClick={() => void loadDashboard(true)}
            className="px-3 py-1.5 rounded-lg bg-surface-card border border-line text-on-surface text-xs font-semibold cursor-pointer"
          >
            Tentar novamente
          </button>
        </div>
      </div>
    );
  }

  const selectedRow = dashboard.days.find(d => d.date2026 === selectedDayDate) || dashboard.days[0];
  const parsedDraft = parseInputEur(amountInput);
  const draftDiff =
    parsedDraft !== null && selectedRow
      ? Math.round((parsedDraft - selectedRow.sales2025 + Number.EPSILON) * 100) / 100
      : null;
  const draftGrowthPct =
    parsedDraft !== null && selectedRow && selectedRow.sales2025 > 0
      ? Math.round((((parsedDraft - selectedRow.sales2025) / selectedRow.sales2025) * 100 + Number.EPSILON) * 100) / 100
      : null;

  const decProgressClamped = Math.max(0, Math.min(100, dashboard.decemberProgressPct));
  const annualBasePct = Math.max(0, Math.min(100, (dashboard.annualBaseNov / dashboard.annualTarget) * 100));
  const annualDecSegmentPct = Math.max(
    0,
    Math.min(100 - annualBasePct, (dashboard.december2026Total / dashboard.annualTarget) * 100)
  );

  // Escala do gráfico de barras comparativo (2025 vs 2026)
  const maxChartValue = Math.max(
    60_000,
    ...dashboard.days.map(d => Math.max(d.sales2025, d.sales2026 ?? 0))
  );

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-6 space-y-6">
      {/* Cabeçalho da Aba Vendas */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-xl bg-surface-container border border-line flex items-center justify-center text-primary shrink-0">
              <TrendingUp className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xl sm:text-2xl font-extrabold text-on-surface tracking-tight">
                  Vendas · Dezembro 2026
                </h1>
                {isAdmin2 && (
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-surface-container border border-line text-on-surface-muted">
                    Apenas consulta
                  </span>
                )}
              </div>
              <p className="text-xs sm:text-sm text-on-surface-muted">
                {isAdmin
                  ? 'Histórico de dezembro de 2025, registo diário e acompanhamento dos objetivos de 1M € (mês) e 10M € (ano).'
                  : 'Consulta do histórico de dezembro de 2025, vendas registadas em 2026 e acompanhamento dos objetivos.'}
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleOpenPreview()}
            disabled={!dashboard.latestDay || isLoadingPreview}
            title={
              dashboard.latestDay
                ? 'Pré-visualizar o pop-up diário que os colaboradores recebem'
                : 'Registe primeiro as vendas de pelo menos um dia'
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-surface-card border border-line text-on-surface hover:bg-surface-container transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Eye className="w-4 h-4 text-primary" />
            <span>Pré-visualizar Pop-up</span>
          </button>

          <button
            type="button"
            onClick={() => void loadDashboard(false)}
            disabled={isLoading}
            title="Atualizar dados"
            className="p-2 rounded-lg bg-surface-card border border-line text-on-surface-muted hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Cartões de Objetivos e Resumo */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {/* Objetivo Mensal Dezembro 2026 */}
        <div className="bg-surface-card border border-line rounded-xl p-5 flex flex-col justify-between gap-3 min-w-0 overflow-hidden">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-primary min-w-0">
                <Target className="w-4 h-4 shrink-0" />
                <span className="truncate">Objetivo Dezembro 2026</span>
              </div>
              <span className="text-xs sm:text-sm font-extrabold font-mono tabular-nums px-2.5 py-1 rounded-lg bg-surface-container border border-line text-primary whitespace-nowrap shrink-0">
                {dashboard.decemberProgressPct.toLocaleString('pt-PT', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}%
              </span>
            </div>
            <div className="text-xl sm:text-2xl font-extrabold font-mono tabular-nums text-on-surface leading-tight">
              {formatEur(dashboard.december2026Total)}
            </div>
            <div className="text-xs text-on-surface-muted font-mono tabular-nums">
              Meta: {formatEur(dashboard.decemberTarget)}
            </div>
          </div>

          <div className="space-y-2">
            <div className="w-full h-2.5 bg-surface-container rounded-full overflow-hidden border border-line-subtle">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  dashboard.decemberSurplus > 0 ? 'bg-success' : 'bg-primary'
                }`}
                style={{ width: `${decProgressClamped}%` }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs">
              {dashboard.decemberSurplus > 0 ? (
                <span className="font-bold text-success-ink flex items-center gap-1">
                  <Trophy className="w-3.5 h-3.5 shrink-0" />
                  Meta atingida (+{formatEurNoDecimals(dashboard.decemberSurplus)})
                </span>
              ) : (
                <span className="text-on-surface-muted">
                  Em falta:{' '}
                  <strong className="font-mono tabular-nums text-on-surface">
                    {formatEur(dashboard.decemberRemaining)}
                  </strong>
                </span>
              )}
              {dashboard.cumulativeGrowthPct !== null && (
                <span
                  className={`font-mono tabular-nums font-bold whitespace-nowrap ${
                    dashboard.cumulativeGrowthPct >= 0 ? 'text-success-ink' : 'text-danger-ink'
                  }`}
                  title={`Comparação nos ${dashboard.enteredDaysCount} dia(s) registados vs 2025`}
                >
                  {formatSignedPct(dashboard.cumulativeGrowthPct)} vs 25
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Objetivo Anual 2026 (10M €) */}
        <div className="bg-surface-card border border-line rounded-xl p-5 flex flex-col justify-between gap-3 min-w-0 overflow-hidden">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-primary min-w-0">
                <Trophy className="w-4 h-4 shrink-0" />
                <span className="truncate">Objetivo Anual 2026</span>
              </div>
              <span className="text-xs sm:text-sm font-extrabold font-mono tabular-nums px-2.5 py-1 rounded-lg bg-surface-container border border-line text-primary whitespace-nowrap shrink-0">
                {dashboard.annualProgressPct.toLocaleString('pt-PT', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}%
              </span>
            </div>
            <div className="text-xl sm:text-2xl font-extrabold font-mono tabular-nums text-on-surface leading-tight">
              {formatEur(dashboard.annual2026Total)}
            </div>
            <div className="text-xs text-on-surface-muted font-mono tabular-nums">
              Meta: 10 000 000 €
            </div>
          </div>

          <div className="space-y-2">
            <div className="w-full h-2.5 bg-surface-container rounded-full overflow-hidden border border-line-subtle flex">
              <div
                className="h-full bg-secondary"
                style={{ width: `${annualBasePct}%` }}
              />
              <div
                className={`h-full transition-all duration-500 ${
                  dashboard.annualSurplus > 0 ? 'bg-success' : 'bg-primary'
                }`}
                style={{ width: `${annualDecSegmentPct}%` }}
                title={`Vendas de Dezembro 2026: ${formatEur(dashboard.december2026Total)}`}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs">
              {dashboard.annualSurplus > 0 ? (
                <span className="font-bold text-success-ink flex items-center gap-1">
                  <Trophy className="w-3.5 h-3.5 shrink-0" />
                  10M € superados! (+{formatEurNoDecimals(dashboard.annualSurplus)})
                </span>
              ) : (
                <span className="text-on-surface-muted">
                  Faltam:{' '}
                  <strong className="font-mono tabular-nums text-on-surface">
                    {formatEur(dashboard.annualRemaining)}
                  </strong>
                </span>
              )}
              <span className="font-mono tabular-nums font-semibold text-primary whitespace-nowrap">
                +{formatEurNoDecimals(dashboard.december2026Total)} dez.
              </span>
            </div>
          </div>
        </div>

        {/* Último Dia Registado vs Mesmo Dia 2025 */}
        <div className="bg-surface-card border border-line rounded-xl p-5 flex flex-col justify-between gap-3 min-w-0 overflow-hidden md:col-span-2 xl:col-span-1">
          {dashboard.latestDay && dashboard.latestDay.sales2026 !== null ? (
            <>
              <div className="space-y-1.5 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-on-surface-subtle min-w-0">
                    <Calendar className="w-4 h-4 text-primary shrink-0" />
                    <span className="truncate">Último Dia · {formatDatePt(dashboard.latestDay.date2026)}</span>
                  </div>
                  <div
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-extrabold font-mono tabular-nums whitespace-nowrap shrink-0 ${
                      (dashboard.latestDay.dayGrowthPct ?? dashboard.latestDay.dayGrowthAmount ?? 0) >= 0
                        ? 'bg-success-tint border-success-border text-success-ink'
                        : 'bg-danger-tint border-danger-border text-danger-ink'
                    }`}
                  >
                    {(dashboard.latestDay.dayGrowthPct ?? dashboard.latestDay.dayGrowthAmount ?? 0) >= 0 ? (
                      <TrendingUp className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <TrendingDown className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>{formatSignedPct(dashboard.latestDay.dayGrowthPct)}</span>
                  </div>
                </div>
                <div className="text-xl sm:text-2xl font-extrabold font-mono tabular-nums text-on-surface leading-tight">
                  {formatEur(dashboard.latestDay.sales2026)}
                </div>
                <div className="text-xs text-on-surface-muted font-mono tabular-nums">
                  Dia homólogo 2025: {formatEur(dashboard.latestDay.sales2025)}
                </div>
              </div>

              <div className="pt-2 border-t border-line-subtle flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs text-on-surface-muted">
                <span>Diferença no dia:</span>
                <span
                  className={`font-mono tabular-nums font-bold ${
                    (dashboard.latestDay.dayGrowthAmount ?? 0) >= 0
                      ? 'text-success-ink'
                      : 'text-danger-ink'
                  }`}
                >
                  {formatSignedEur(dashboard.latestDay.dayGrowthAmount ?? 0)}
                </span>
              </div>
            </>
          ) : (
            <>
              <div className="space-y-1.5 min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-on-surface-subtle">
                  <BarChart3 className="w-4 h-4 text-primary shrink-0" />
                  <span>Referência Dezembro 2025</span>
                </div>
                <div className="text-xl sm:text-2xl font-extrabold font-mono tabular-nums text-on-surface leading-tight">
                  {formatEur(dashboard.december2025Total)}
                </div>
                <div className="text-xs text-on-surface-muted">
                  Ainda sem vendas registadas em dezembro de 2026.
                </div>
              </div>
              <div className="pt-2 border-t border-line-subtle text-xs text-on-surface-muted">
                Para atingir 1 000 000 €, é necessário crescer{' '}
                <strong className="font-mono tabular-nums text-primary">+7,99%</strong> face a 2025.
              </div>
            </>
          )}
        </div>
      </div>

      {/* Formulário de Introdução e Remoção de Vendas Diárias (apenas Administrador principal) */}
      {isAdmin && (
        <div
          ref={formCardRef}
          className="bg-surface-card border border-line rounded-xl p-4 sm:p-5 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-on-surface">
                Registar ou Apagar Vendas do Dia
              </h2>
              <p className="text-xs text-on-surface-muted mt-0.5">
                Introduza o valor faturado para calcular o crescimento face ao mesmo dia de 2025 e apresentar o resumo diário aos colaboradores.
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums text-on-surface-subtle">
              {dashboard.enteredDaysCount}/31 dias registados
            </span>
          </div>

          {errorMsg && (
            <div className="bg-danger-tint border border-danger-border text-danger-ink rounded-lg px-3.5 py-2.5 text-xs font-medium flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="bg-success-tint border border-success-border text-success-ink rounded-lg px-3.5 py-2.5 text-xs font-medium flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          <form onSubmit={handleSaveDailySales} className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-end">
            <div className="lg:col-span-3 space-y-1.5">
              <label
                htmlFor="sales-day-select"
                className="block text-xs font-semibold text-on-surface"
              >
                Dia de Dezembro 2026
              </label>
              <select
                id="sales-day-select"
                value={selectedDayDate}
                onChange={e => handleDaySelectChange(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg bg-surface-container border border-line text-sm font-mono tabular-nums font-semibold text-on-surface focus:outline-none focus:ring-2 focus:ring-primary/40"
              >
                {dashboard.days.map(row => {
                  const isSuggested = row.date2026 === dashboard.suggestedYesterdayDate;
                  const statusTag = row.sales2026 !== null ? ' ✓' : '';
                  const yesterdayTag = isSuggested ? ' (Ontem)' : '';
                  return (
                    <option
                      key={row.date2026}
                      value={row.date2026}
                      className="bg-surface-card text-on-surface"
                    >
                      {formatDatePt(row.date2026)}
                      {yesterdayTag}
                      {statusTag}
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="lg:col-span-3 space-y-1.5">
              <label
                htmlFor="sales-amount-input"
                className="block text-xs font-semibold text-on-surface"
              >
                Valor de Vendas (EUR)
              </label>
              <div className="relative">
                <input
                  id="sales-amount-input"
                  type="text"
                  inputMode="decimal"
                  value={amountInput}
                  onChange={e => setAmountInput(e.target.value)}
                  placeholder="Ex: 26450,00"
                  className="w-full pl-3 pr-9 py-2.5 rounded-lg bg-surface-container border border-line text-sm font-mono tabular-nums font-semibold text-on-surface placeholder:text-on-surface-subtle focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-on-surface-subtle pointer-events-none">
                  €
                </span>
              </div>
            </div>

            {/* Pré-cálculo instantâneo face ao mesmo dia de 2025 */}
            <div className="lg:col-span-4 bg-surface-container border border-line rounded-lg px-3.5 py-2 flex items-center justify-between gap-3 min-h-[44px]">
              <div className="min-w-0">
                <div className="text-[11px] text-on-surface-subtle">
                  Mesmo dia em 2025 ({selectedRow ? formatDatePt(selectedRow.date2025) : ''})
                </div>
                <div className="text-xs font-mono tabular-nums font-bold text-on-surface">
                  {selectedRow ? formatEur(selectedRow.sales2025) : '—'}
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-[11px] text-on-surface-subtle">Crescimento estimado</div>
                {parsedDraft !== null && draftDiff !== null ? (
                  <div
                    className={`text-xs font-mono tabular-nums font-extrabold ${
                      (draftGrowthPct ?? draftDiff) >= 0 ? 'text-success-ink' : 'text-danger-ink'
                    }`}
                  >
                    {formatSignedPct(draftGrowthPct)}{' '}
                    <span className="font-semibold opacity-85">({formatSignedEur(draftDiff)})</span>
                  </div>
                ) : (
                  <div className="text-xs text-on-surface-subtle font-mono">—</div>
                )}
              </div>
            </div>

            <div className="lg:col-span-2">
              <button
                type="submit"
                disabled={isSaving || parsedDraft === null}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-primary text-on-primary text-sm font-bold hover:opacity-95 transition-opacity cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Save className="w-4 h-4 shrink-0" />
                <span>{isSaving ? 'A gravar...' : 'Gravar'}</span>
              </button>
            </div>
          </form>

          {/* Opção explícita para apagar vendas já introduzidas no dia selecionado */}
          {selectedRow && selectedRow.sales2026 !== null && (
            <div className="pt-3 border-t border-line-subtle flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
              <span className="text-on-surface-muted">
                Vendas registadas para{' '}
                <strong className="font-mono text-on-surface">{formatDatePt(selectedRow.date2026)}</strong>:{' '}
                <strong className="font-mono text-primary">{formatEur(selectedRow.sales2026)}</strong>
              </span>

              {confirmFormDelete ? (
                <div className="flex items-center gap-2">
                  <span className="text-danger-ink font-semibold">Apagar este dia?</span>
                  <button
                    type="button"
                    onClick={() => void handleDeleteEntry(selectedRow.date2026)}
                    disabled={deletingDate === selectedRow.date2026}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-danger text-on-danger font-bold cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{deletingDate === selectedRow.date2026 ? 'A apagar...' : 'Confirmar apagar'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmFormDelete(false)}
                    className="px-2.5 py-1.5 rounded-lg border border-line bg-surface-container text-on-surface font-semibold cursor-pointer"
                  >
                    Cancelar
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmFormDelete(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-danger-tint border border-danger-border text-danger-ink font-semibold hover:opacity-90 transition-opacity cursor-pointer self-start sm:self-auto"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Apagar vendas de {formatDatePt(selectedRow.date2026)}</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Gráfico Comparativo Visual (31 dias: Dezembro 2025 vs 2026) */}
      <div className="bg-surface-card border border-line rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-on-surface">
              Comparação Diária · Dezembro 2025 vs 2026
            </h2>
            <p className="text-xs text-on-surface-muted">
              Passe o cursor ou toque numa barra para ver o detalhe do dia.
            </p>
          </div>

          <div className="flex items-center gap-4 text-xs font-medium text-on-surface-muted">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-sm bg-secondary inline-block border border-line" />
              <span>Dezembro 2025</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-sm bg-primary inline-block" />
              <span>Dezembro 2026</span>
            </span>
          </div>
        </div>

        {/* Barra de detalhe do dia selecionado no gráfico */}
        <div className="min-h-[36px] bg-surface-container border border-line-subtle rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          {hoveredDay ? (
            <>
              <span className="font-bold text-on-surface font-mono tabular-nums">
                Dia {String(hoveredDay.day).padStart(2, '0')}/12
              </span>
              <div className="flex flex-wrap items-center gap-3 sm:gap-5 font-mono tabular-nums">
                <span className="text-on-surface-muted">
                  2025: <strong className="text-on-surface">{formatEur(hoveredDay.sales2025)}</strong>
                </span>
                <span className="text-on-surface-muted">
                  2026:{' '}
                  <strong className="text-primary">
                    {hoveredDay.sales2026 !== null ? formatEur(hoveredDay.sales2026) : 'Por registar'}
                  </strong>
                </span>
                {hoveredDay.sales2026 !== null && (
                  <span
                    className={`font-bold ${
                      (hoveredDay.dayGrowthPct ?? hoveredDay.dayGrowthAmount ?? 0) >= 0
                        ? 'text-success-ink'
                        : 'text-danger-ink'
                    }`}
                  >
                    {formatSignedPct(hoveredDay.dayGrowthPct)}
                  </span>
                )}
              </div>
            </>
          ) : (
            <span className="text-on-surface-subtle">
              Total Dezembro 2025: <strong className="font-mono text-on-surface">{formatEur(dashboard.december2025Total)}</strong> ·
              Acumulado Dezembro 2026: <strong className="font-mono text-primary">{formatEur(dashboard.december2026Total)}</strong>
            </span>
          )}
        </div>

        <div className="overflow-x-auto pb-1">
          <div className="min-w-[680px]">
            <div className="h-44 flex items-end gap-1 pt-2 px-1 border-b border-line">
              {dashboard.days.map(row => {
                const h2025 = Math.max(0, (Math.max(0, row.sales2025) / maxChartValue) * 100);
                const h2026 =
                  row.sales2026 !== null
                    ? Math.max(0, (Math.max(0, row.sales2026) / maxChartValue) * 100)
                    : 0;
                const isSelected = row.date2026 === selectedDayDate;

                return (
                  <button
                    key={row.date2026}
                    type="button"
                    onMouseEnter={() => setHoveredDay(row)}
                    onFocus={() => setHoveredDay(row)}
                    onClick={() => handleEditRow(row)}
                    className={`flex-1 h-full flex flex-col justify-end items-center group cursor-pointer rounded-t px-0.5 transition-colors ${
                      isSelected ? 'bg-surface-container' : 'hover:bg-surface-container/60'
                    }`}
                    title={`Dia ${String(row.day).padStart(2, '0')}/12 · 2025: ${formatEur(row.sales2025)}${
                      row.sales2026 !== null ? ` · 2026: ${formatEur(row.sales2026)}` : ''
                    }`}
                  >
                    <div className="w-full h-full flex items-end justify-center gap-[2px]">
                      <div
                        className="w-1/2 bg-secondary/85 group-hover:bg-secondary rounded-t-sm transition-all"
                        style={{ height: `${Math.max(h2025, row.sales2025 > 0 ? 2 : 0)}%` }}
                      />
                      <div
                        className={`w-1/2 rounded-t-sm transition-all ${
                          row.sales2026 !== null ? 'bg-primary' : 'bg-transparent'
                        }`}
                        style={{ height: `${row.sales2026 !== null ? Math.max(h2026, 2) : 0}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-1 px-1 mt-1.5">
              {dashboard.days.map(row => (
                <div
                  key={row.date2026}
                  className={`flex-1 text-center text-[10px] font-mono tabular-nums ${
                    row.sales2026 !== null
                      ? 'font-bold text-primary'
                      : 'text-on-surface-subtle'
                  }`}
                >
                  {String(row.day).padStart(2, '0')}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Tabela Completa — Histórico Dezembro 2025 + Registos Dezembro 2026 */}
      <div className="bg-surface-card border border-line rounded-xl overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-line bg-surface-container/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-on-surface">
              Histórico Diário e Acumulado · Dezembro
            </h2>
            <p className="text-xs text-on-surface-muted">
              {isAdmin
                ? 'Clique num dia para introduzir, atualizar ou apagar o valor de vendas de 2026.'
                : 'Histórico comparativo diário e acumulado de dezembro (2025 vs 2026).'}
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-on-surface-muted">
            Total 2025: <strong className="text-on-surface">{formatEur(dashboard.december2025Total)}</strong>
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-line bg-surface-container text-[11px] uppercase tracking-wider text-on-surface-subtle">
                <th className="py-2.5 px-3 font-bold">Dia</th>
                <th className="py-2.5 px-3 font-bold text-right">Vendas 2025</th>
                <th className="py-2.5 px-3 font-bold text-right">Acum. 2025</th>
                <th className="py-2.5 px-3 font-bold text-right">Vendas 2026</th>
                <th className="py-2.5 px-3 font-bold text-right">Acum. 2026</th>
                <th className="py-2.5 px-3 font-bold text-right">Cresc. Dia</th>
                <th className="py-2.5 px-3 font-bold text-right">Cresc. Acum.</th>
                {isAdmin && <th className="py-2.5 px-3 font-bold text-right">Ações</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-line-subtle">
              {dashboard.days.map(row => {
                const has2026 = row.sales2026 !== null;
                const isSuggested = row.date2026 === dashboard.suggestedYesterdayDate;
                const isSelected = row.date2026 === selectedDayDate;
                const isDayPositive = (row.dayGrowthPct ?? row.dayGrowthAmount ?? 0) >= 0;
                const isCumPositive = (row.cumulativeGrowthPct ?? row.cumulativeGrowthAmount ?? 0) >= 0;

                return (
                  <tr
                    key={row.date2026}
                    className={`transition-colors ${
                      isSelected
                        ? 'bg-surface-container/90'
                        : has2026
                        ? 'bg-surface-card hover:bg-surface-container/50'
                        : 'bg-surface-card hover:bg-surface-container/40'
                    }`}
                  >
                    <td className="py-2.5 px-3 font-mono tabular-nums font-semibold text-on-surface whitespace-nowrap">
                      <span>{String(row.day).padStart(2, '0')}/12</span>
                      {isSuggested && (
                        <span className="ml-1.5 text-[10px] font-sans font-bold text-primary">
                          Ontem
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-on-surface-muted whitespace-nowrap">
                      {formatEur(row.sales2025)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-on-surface-muted whitespace-nowrap">
                      {formatEur(row.cumulative2025)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold whitespace-nowrap">
                      {has2026 ? (
                        <span className="text-on-surface">{formatEur(row.sales2026!)}</span>
                      ) : (
                        <span className="text-on-surface-subtle font-normal">—</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      {row.cumulative2026 !== null ? (
                        <span className="font-semibold text-primary">
                          {formatEur(row.cumulative2026)}
                        </span>
                      ) : (
                        <span className="text-on-surface-subtle">—</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      {has2026 ? (
                        <div className="inline-flex flex-col items-end leading-tight">
                          <span
                            className={`font-bold ${
                              row.dayGrowthPct === null
                                ? 'text-on-surface-subtle'
                                : isDayPositive
                                ? 'text-success-ink'
                                : 'text-danger-ink'
                            }`}
                          >
                            {formatSignedPct(row.dayGrowthPct)}
                          </span>
                          <span className="text-[11px] text-on-surface-subtle">
                            {formatSignedEur(row.dayGrowthAmount ?? 0)}
                          </span>
                        </div>
                      ) : (
                        <span className="text-on-surface-subtle">—</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      {row.cumulative2026 !== null ? (
                        <span
                          className={`font-bold ${
                            row.cumulativeGrowthPct === null
                              ? 'text-on-surface-subtle'
                              : isCumPositive
                              ? 'text-success-ink'
                              : 'text-danger-ink'
                          }`}
                        >
                          {formatSignedPct(row.cumulativeGrowthPct)}
                        </span>
                      ) : (
                        <span className="text-on-surface-subtle">—</span>
                      )}
                    </td>
                    {isAdmin && (
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleEditRow(row)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-semibold text-primary hover:bg-surface-container border border-transparent hover:border-line transition-colors cursor-pointer"
                            title={has2026 ? 'Editar valor de vendas' : 'Registar valor de vendas'}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">{has2026 ? 'Editar' : 'Registar'}</span>
                          </button>

                          {has2026 && (
                            confirmDeleteDate === row.date2026 ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteEntry(row.date2026)}
                                  disabled={deletingDate === row.date2026}
                                  className="px-2 py-1 rounded-md text-[11px] font-bold bg-danger text-on-danger cursor-pointer disabled:opacity-50"
                                >
                                  Confirmar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteDate(null)}
                                  className="px-1.5 py-1 rounded-md text-[11px] font-semibold text-on-surface-muted hover:text-on-surface cursor-pointer"
                                >
                                  Cancelar
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteDate(row.date2026)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-semibold text-danger-ink hover:bg-danger-tint border border-transparent hover:border-danger-border transition-colors cursor-pointer"
                                title="Apagar vendas deste dia"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span className="hidden sm:inline">Apagar</span>
                              </button>
                            )
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-line bg-surface-container font-bold text-on-surface">
                <td className="py-3 px-3 whitespace-nowrap">Total Dezembro</td>
                <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                  {formatEur(dashboard.december2025Total)}
                </td>
                <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                  {formatEur(dashboard.december2025Total)}
                </td>
                <td className="py-3 px-3 text-right font-mono tabular-nums text-primary whitespace-nowrap">
                  {formatEur(dashboard.december2026Total)}
                </td>
                <td className="py-3 px-3 text-right font-mono tabular-nums text-primary whitespace-nowrap">
                  {formatEur(dashboard.december2026Total)}
                </td>
                <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                  {dashboard.cumulativeGrowthAmount !== null ? (
                    <span
                      className={
                        dashboard.cumulativeGrowthAmount >= 0
                          ? 'text-success-ink'
                          : 'text-danger-ink'
                      }
                    >
                      {formatSignedEur(dashboard.cumulativeGrowthAmount)}
                    </span>
                  ) : (
                    '—'
                  )}
                </td>
                <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                  {dashboard.cumulativeGrowthPct !== null ? (
                    <span
                      className={
                        dashboard.cumulativeGrowthPct >= 0
                          ? 'text-success-ink'
                          : 'text-danger-ink'
                      }
                    >
                      {formatSignedPct(dashboard.cumulativeGrowthPct)}
                    </span>
                  ) : (
                    '—'
                  )}
                </td>
                {isAdmin && (
                  <td className="py-3 px-3 text-right text-xs text-on-surface-subtle font-normal">
                    {dashboard.enteredDaysCount} dia(s)
                  </td>
                )}
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Pré-visualização do Pop-up de Colaboradores */}
      {previewPopup && (
        <SalesPopupModal
          data={previewPopup}
          onClose={() => setPreviewPopup(null)}
          isPreview
        />
      )}
    </div>
  );
};
