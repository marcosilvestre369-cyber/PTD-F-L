import React, { useEffect } from 'react';
import { CollaboratorSalesPopupData } from '../types/index.ts';
import {
  X,
  TrendingUp,
  TrendingDown,
  Target,
  Trophy,
  Leaf,
  Calendar,
  ArrowRight,
  Minus,
} from 'lucide-react';

interface SalesPopupModalProps {
  data: CollaboratorSalesPopupData;
  onClose?: () => void | Promise<void>;
  isClosing?: boolean;
  isPreview?: boolean;
  mode?: 'modal' | 'inline';
}

const formatEur = (value: number): string =>
  `${value.toLocaleString('pt-PT', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} €`;

const formatEurCompact = (value: number): string =>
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

interface CircularGoalGaugeProps {
  percentage: number;
  accentColorClass: string;
}

const CircularGoalGauge: React.FC<CircularGoalGaugeProps> = ({
  percentage,
  accentColorClass,
}) => {
  const clamped = Math.max(0, Math.min(100, percentage));
  const size = 84;
  const strokeWidth = 8;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (clamped / 100) * circumference;

  return (
    <div className="relative w-[84px] h-[84px] shrink-0 flex items-center justify-center">
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="-rotate-90"
        aria-hidden="true"
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          className="text-line-subtle"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          className={`${accentColorClass} transition-all duration-700`}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="text-sm font-extrabold font-mono tabular-nums text-on-surface leading-none">
          {percentage.toLocaleString('pt-PT', {
            minimumFractionDigits: 1,
            maximumFractionDigits: 1,
          })}%
        </span>
      </div>
    </div>
  );
};

export const SalesPopupModal: React.FC<SalesPopupModalProps> = ({
  data,
  onClose,
  isClosing = false,
  isPreview = false,
  mode = 'modal',
}) => {
  const isInline = mode === 'inline';

  useEffect(() => {
    if (isInline) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [isInline]);

  const isPositiveDay =
    data.dayGrowthPct !== null ? data.dayGrowthPct >= 0 : data.dayGrowthAmount >= 0;
  const isNeutralDay = data.dayGrowthPct === null && data.dayGrowthAmount === 0;

  const decProgressClamped = Math.max(0, Math.min(100, data.decemberProgressPct));
  const annualBasePct = Math.max(0, Math.min(100, (data.annualBaseNov / data.annualTarget) * 100));
  const annualDecSegmentPct = Math.max(
    0,
    Math.min(100 - annualBasePct, (data.december2026Total / data.annualTarget) * 100)
  );

  const cardContent = (
    <div
      className={`w-full max-w-2xl bg-surface-card border border-line rounded-2xl overflow-hidden ${
        isInline ? 'shadow-md mx-auto' : 'shadow-2xl my-auto'
      }`}
    >
        {/* Cabeçalho */}
        <div className="bg-primary text-on-primary px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <Leaf className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2
                  id="sales-popup-title"
                  className="text-base sm:text-lg font-extrabold tracking-tight leading-tight"
                >
                  Resultados de Vendas · Frutas e Legumes
                </h2>
                {isPreview && (
                  <span className="text-[11px] font-semibold bg-white/20 px-2 py-0.5 rounded-md">
                    Pré-visualização
                  </span>
                )}
              </div>
              <p className="text-xs opacity-90 flex items-center gap-1.5 mt-0.5">
                <Calendar className="w-3.5 h-3.5 shrink-0" />
                <span>Resumo atualizado do dia {formatDatePt(data.saleDate)}</span>
              </p>
            </div>
          </div>

          {!isInline && onClose && (
            <button
              type="button"
              onClick={() => void onClose()}
              disabled={isClosing}
              aria-label="Fechar resumo de vendas"
              title="Fechar resumo de vendas"
              className="p-2 rounded-lg bg-white/15 hover:bg-white/25 transition-colors cursor-pointer disabled:opacity-50 shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Corpo */}
        <div className={`p-4 sm:p-6 space-y-5 ${isInline ? '' : 'max-h-[calc(100vh-11rem)] overflow-y-auto'}`}>
          {/* Bloco Principal — Vendas do Dia Anterior e Crescimento */}
          <div className="bg-surface-container border border-line rounded-xl p-4 sm:p-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-on-surface-subtle">
                  Vendas do dia {formatDatePt(data.saleDate)}
                </p>
                <div className="text-3xl sm:text-4xl font-extrabold font-mono tabular-nums text-on-surface mt-1">
                  {formatEur(data.saleDaySales2026)}
                </div>
                <p className="text-xs text-on-surface-muted mt-1.5">
                  Mesmo dia em 2025:{' '}
                  <span className="font-mono tabular-nums font-semibold text-on-surface">
                    {formatEur(data.saleDaySales2025)}
                  </span>
                </p>
              </div>

              <div
                className={`rounded-xl border px-4 py-3 flex items-center gap-3 shrink-0 ${
                  isNeutralDay
                    ? 'bg-surface-card border-line text-on-surface'
                    : isPositiveDay
                    ? 'bg-success-tint border-success-border text-success-ink'
                    : 'bg-danger-tint border-danger-border text-danger-ink'
                }`}
              >
                <div className="w-10 h-10 rounded-lg bg-surface-card/70 flex items-center justify-center shrink-0">
                  {isNeutralDay ? (
                    <Minus className="w-5 h-5" />
                  ) : isPositiveDay ? (
                    <TrendingUp className="w-5 h-5" />
                  ) : (
                    <TrendingDown className="w-5 h-5" />
                  )}
                </div>
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wide opacity-80">
                    Crescimento vs 2025
                  </div>
                  <div className="text-xl sm:text-2xl font-extrabold font-mono tabular-nums leading-tight">
                    {formatSignedPct(data.dayGrowthPct)}
                  </div>
                  <div className="text-xs font-mono tabular-nums font-semibold opacity-90">
                    {formatSignedEur(data.dayGrowthAmount)}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Estado Visual dos Objetivos Mensal e Anual */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Objetivo Mensal — Dezembro 2026 (1M €) */}
            <div className="bg-surface-card border border-line rounded-xl p-4 flex flex-col justify-between gap-3.5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-primary">
                    <Target className="w-3.5 h-3.5 shrink-0" />
                    <span>Objetivo Dezembro</span>
                  </div>
                  <div className="text-lg font-extrabold font-mono tabular-nums text-on-surface mt-1">
                    {formatEurCompact(data.december2026Total)}
                  </div>
                  <div className="text-xs text-on-surface-muted font-mono tabular-nums">
                    Meta: {formatEurCompact(data.decemberTarget)}
                  </div>
                </div>
                <CircularGoalGauge
                  percentage={data.decemberProgressPct}
                  accentColorClass={
                    data.decemberSurplus > 0 ? 'text-success-ink' : 'text-primary'
                  }
                />
              </div>

              <div className="space-y-2">
                <div className="w-full h-2.5 bg-surface-container rounded-full overflow-hidden border border-line-subtle">
                  <div
                    className={`h-full rounded-full transition-all duration-700 ${
                      data.decemberSurplus > 0 ? 'bg-success' : 'bg-primary'
                    }`}
                    style={{ width: `${decProgressClamped}%` }}
                  />
                </div>

                {data.decemberSurplus > 0 ? (
                  <div className="flex items-center gap-1.5 text-xs font-bold text-success-ink">
                    <Trophy className="w-3.5 h-3.5 shrink-0" />
                    <span>Objetivo atingido! (+{formatEurCompact(data.decemberSurplus)})</span>
                  </div>
                ) : (
                  <div className="flex items-center justify-between text-xs text-on-surface-muted gap-2">
                    <span>Em falta:</span>
                    <span className="font-mono tabular-nums font-bold text-on-surface">
                      {formatEur(data.decemberRemaining)}
                    </span>
                  </div>
                )}

                {data.cumulativeGrowthPct !== null && (
                  <div className="pt-1 border-t border-line-subtle flex items-center justify-between text-[11px] text-on-surface-muted">
                    <span>Acumulado dez. vs 2025</span>
                    <span
                      className={`font-mono tabular-nums font-bold ${
                        data.cumulativeGrowthPct >= 0 ? 'text-success-ink' : 'text-danger-ink'
                      }`}
                    >
                      {formatSignedPct(data.cumulativeGrowthPct)}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Objetivo Anual — 2026 (10M €) */}
            <div className="bg-surface-card border border-line rounded-xl p-4 flex flex-col justify-between gap-3.5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-primary">
                    <Trophy className="w-3.5 h-3.5 shrink-0" />
                    <span>Objetivo Anual 2026</span>
                  </div>
                  <div className="text-lg font-extrabold font-mono tabular-nums text-on-surface mt-1">
                    {formatEurCompact(data.annual2026Total)}
                  </div>
                  <div className="text-xs text-on-surface-muted font-mono tabular-nums">
                    Meta: {formatEurCompact(data.annualTarget)}
                  </div>
                </div>
                <CircularGoalGauge
                  percentage={data.annualProgressPct}
                  accentColorClass={
                    data.annualSurplus > 0 ? 'text-success-ink' : 'text-primary'
                  }
                />
              </div>

              <div className="space-y-2">
                {/* Barra segmentada de progresso anual */}
                <div className="w-full h-2.5 bg-surface-container rounded-full overflow-hidden border border-line-subtle flex">
                  <div
                    className="h-full bg-secondary transition-all duration-700"
                    style={{ width: `${annualBasePct}%` }}
                  />
                  <div
                    className={`h-full transition-all duration-700 ${
                      data.annualSurplus > 0 ? 'bg-success' : 'bg-primary'
                    }`}
                    style={{ width: `${annualDecSegmentPct}%` }}
                    title={`Dezembro 2026: ${formatEurCompact(data.december2026Total)}`}
                  />
                </div>

                {data.annualSurplus > 0 ? (
                  <div className="flex items-center gap-1.5 text-xs font-bold text-success-ink">
                    <Trophy className="w-3.5 h-3.5 shrink-0" />
                    <span>Meta de 10M € batida! (+{formatEurCompact(data.annualSurplus)})</span>
                  </div>
                ) : (
                  <div className="flex items-center justify-between text-xs text-on-surface-muted gap-2">
                    <span>Faltam para 10M €:</span>
                    <span className="font-mono tabular-nums font-bold text-on-surface">
                      {formatEur(data.annualRemaining)}
                    </span>
                  </div>
                )}

                <div className="pt-1 border-t border-line-subtle flex items-center justify-between text-[11px] text-on-surface-muted">
                  <span>Contributo de dezembro</span>
                  <span className="font-mono tabular-nums font-semibold text-primary">
                    +{formatEurCompact(data.december2026Total)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Rodapé com fecho obrigatório (apenas em modo modal) */}
        {!isInline && onClose && (
          <div className="px-4 sm:px-6 py-4 bg-surface-container border-t border-line flex flex-col sm:flex-row items-center justify-between gap-3">
            <p className="text-xs text-on-surface-muted text-center sm:text-left">
              {isPreview
                ? 'Este pop-up é apresentado aos colaboradores no primeiro acesso após o registo diário.'
                : 'Feche esta mensagem para continuar a utilizar a aplicação.'}
            </p>
            <button
              type="button"
              onClick={() => void onClose()}
              disabled={isClosing}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-primary text-on-primary text-sm font-bold hover:opacity-95 transition-opacity cursor-pointer disabled:opacity-60 shrink-0"
            >
              <span>
                {isClosing
                  ? 'A continuar...'
                  : isPreview
                  ? 'Fechar Pré-visualização'
                  : 'Fechar e Continuar para a App'}
              </span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        )}
    </div>
  );

  if (isInline) {
    return cardContent;
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sales-popup-title"
    >
      {cardContent}
    </div>
  );
};
