import React, { useState, useEffect, useMemo } from 'react';
import {
  Collaborator,
  VacationCollaboratorSummary,
  VacationOverviewResponse,
  VacationPhaseNumber,
} from '../types/index.ts';
import { api } from '../services/api.ts';
import { exportVacationsPdf } from '../utils/vacationPdf.ts';
import { VacationBookingModal } from './VacationBookingModal.tsx';
import {
  Calendar,
  FileDown,
  Eye,
  Plus,
  Trash2,
  Sun,
  Moon,
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Info,
  CalendarRange,
  Users,
  Grid3X3,
} from 'lucide-react';

interface VacationsViewProps {
  currentUser: Collaborator;
}

const MONTH_NAMES_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

const MONTH_SHORT_PT = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
];

const WEEKDAY_INITIALS_PT = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];

const ENTITLEMENT_OPTIONS = [22, 23, 24, 25, 26];

function formatDatePt(iso: string): string {
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function formatDateShort(iso: string): string {
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}`;
}

function getDaysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export const VacationsView: React.FC<VacationsViewProps> = ({ currentUser }) => {
  const isAdmin = currentUser.role === 'ADMIN';

  const [overview, setOverview] = useState<VacationOverviewResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ success: boolean; text: string } | null>(null);

  const [subView, setSubView] = useState<'mapa' | 'resumo' | 'anual'>('mapa');
  const [selectedMonth, setSelectedMonth] = useState<number>(2); // Fevereiro 2027 (início do período de marcação)
  const [shiftFilter, setShiftFilter] = useState<'TODOS' | 'MANHA' | 'TARDE'>('TODOS');

  // Edição inline de dias de direito (Admin)
  const [savingColabId, setSavingColabId] = useState<string | null>(null);
  const [deletingPeriodId, setDeletingPeriodId] = useState<string | null>(null);

  // Modais de marcação e pré-visualização
  const [bookingState, setBookingState] = useState<{
    mode: 'self' | 'admin' | 'preview';
    phase: VacationPhaseNumber;
    collaboratorNumber: string;
  } | null>(null);

  const loadOverview = async (signal?: AbortSignal) => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await api.getVacationOverview(signal);
      setOverview(data);
    } catch (err: any) {
      if (api.isAbortError(err)) return;
      setError(err.message || 'Erro ao carregar o planeamento de férias 2027.');
    } finally {
      if (!signal?.aborted) setIsLoading(false);
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    loadOverview(controller.signal);
    return () => controller.abort();
  }, [currentUser.id]);

  const holidayMap = useMemo(
    () => new Map((overview?.holidays || []).map(h => [h.date, h.name])),
    [overview?.holidays]
  );

  const filteredCollaborators = useMemo(() => {
    if (!overview) return [];
    if (shiftFilter === 'TODOS') return overview.collaborators;
    return overview.collaborators.filter(c => c.shift === shiftFilter);
  }, [overview, shiftFilter]);

  const morningColabs = useMemo(
    () => filteredCollaborators.filter(c => c.shift === 'MANHA'),
    [filteredCollaborators]
  );

  const afternoonColabs = useMemo(
    () => filteredCollaborators.filter(c => c.shift === 'TARDE'),
    [filteredCollaborators]
  );

  const monthDays = useMemo(() => {
    if (!overview) return [];
    const total = getDaysInMonth(overview.year, selectedMonth);
    const mm = String(selectedMonth).padStart(2, '0');
    const days: Array<{
      day: number;
      iso: string;
      weekdayInitial: string;
      isWeekend: boolean;
      holidayName?: string;
      isEasterBlocked: boolean;
    }> = [];
    for (let d = 1; d <= total; d++) {
      const iso = `${overview.year}-${mm}-${String(d).padStart(2, '0')}`;
      const dow = new Date(Date.UTC(overview.year, selectedMonth - 1, d)).getUTCDay();
      days.push({
        day: d,
        iso,
        weekdayInitial: WEEKDAY_INITIALS_PT[dow],
        isWeekend: dow === 0 || dow === 6,
        holidayName: holidayMap.get(iso),
        isEasterBlocked:
          iso >= overview.easterBlockedRange.startDate &&
          iso <= overview.easterBlockedRange.endDate,
      });
    }
    return days;
  }, [overview, selectedMonth, holidayMap]);

  const handleUpdateEntitlement = async (colab: VacationCollaboratorSummary, nextDays: number) => {
    if (!isAdmin) return;
    setSavingColabId(colab.id);
    setFeedback(null);
    try {
      const res = await api.updateCollaboratorVacationSettings(colab.id, {
        vacationDaysEntitlement: nextDays,
      });
      setOverview(res.overview);
      setFeedback({
        success: true,
        text: `Direito de férias de ${colab.name} atualizado para ${nextDays} dias.`,
      });
    } catch (err: any) {
      setFeedback({
        success: false,
        text: err.message || 'Erro ao atualizar dias de férias.',
      });
    } finally {
      setSavingColabId(null);
    }
  };

  const handleDeletePeriod = async (periodId: string, label: string) => {
    setDeletingPeriodId(periodId);
    setFeedback(null);
    try {
      const res = await api.deleteVacationPeriod(periodId);
      setOverview(res.overview);
      setFeedback({
        success: true,
        text: `Período removido: ${label}.`,
      });
    } catch (err: any) {
      setFeedback({
        success: false,
        text: err.message || 'Não foi possível remover o período de férias.',
      });
    } finally {
      setDeletingPeriodId(null);
    }
  };

  const getNextAvailablePhaseFor = (colab: VacationCollaboratorSummary): VacationPhaseNumber => {
    if (!colab.periods.some(p => p.phase === 1)) return 1;
    if (!colab.periods.some(p => p.phase === 2)) return 2;
    return 3;
  };

  const handleOpenSelfBooking = () => {
    if (!overview || !overview.currentUserSummary || !overview.activePhase) return;
    setBookingState({
      mode: 'self',
      phase: overview.activePhase.phase,
      collaboratorNumber: overview.currentUserSummary.mecanographicNumber,
    });
  };

  const handleOpenAdminBooking = (colab: VacationCollaboratorSummary, phase?: VacationPhaseNumber) => {
    setBookingState({
      mode: 'admin',
      phase: phase || getNextAvailablePhaseFor(colab),
      collaboratorNumber: colab.mecanographicNumber,
    });
  };

  const handleOpenPreviewPopup = () => {
    if (!overview || overview.collaborators.length === 0) return;
    const defaultPhase: VacationPhaseNumber = overview.activePhase?.phase || 1;
    setBookingState({
      mode: 'preview',
      phase: defaultPhase,
      collaboratorNumber: overview.collaborators[0].mecanographicNumber,
    });
  };

  if (isLoading) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 text-center text-sm text-on-surface-muted">
        A carregar mapa de férias 2027...
      </div>
    );
  }

  if (error || !overview) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="p-4 rounded-xl bg-danger-tint border border-danger-border text-xs text-danger-ink flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error || 'Não foi possível carregar os dados de férias.'}</span>
        </div>
      </div>
    );
  }

  const totalEntitled = overview.collaborators.reduce((acc, c) => acc + c.entitledDays, 0);
  const totalBooked = overview.collaborators.reduce((acc, c) => acc + c.bookedDays, 0);
  const completedCount = overview.collaborators.filter(c => c.remainingDays === 0).length;

  const activeModalColab = bookingState
    ? overview.collaborators.find(c => c.mecanographicNumber === bookingState.collaboratorNumber) ||
      overview.collaborators[0]
    : null;
  const activeModalPhase = bookingState
    ? overview.phases.find(p => p.phase === bookingState.phase) || overview.phases[0]
    : null;

  const renderMonthShiftRows = (
    shiftTitle: string,
    ShiftIcon: React.ComponentType<{ className?: string }>,
    list: VacationCollaboratorSummary[]
  ) => {
    if (list.length === 0) return null;
    return (
      <>
        <tr className="bg-surface-container border-y border-line">
          <td
            colSpan={monthDays.length + 1}
            className="py-2 px-3 text-xs font-bold text-on-surface sticky left-0 bg-surface-container z-10"
          >
            <div className="inline-flex items-center gap-1.5">
              <ShiftIcon className="w-3.5 h-3.5 text-primary" />
              <span>{shiftTitle}</span>
              <span className="text-on-surface-muted font-normal">({list.length} efetivos)</span>
            </div>
          </td>
        </tr>
        {list.map(c => {
          const restSet = new Set(c.restDays2027);
          const vacDateToPeriod = new Map<string, (typeof c.periods)[number]>();
          for (const p of c.periods) {
            for (const vd of p.vacationDates) {
              vacDateToPeriod.set(vd, p);
            }
          }
          const isMe = c.mecanographicNumber === currentUser.mecanographicNumber;

          return (
            <tr
              key={c.id}
              className={`border-b border-line-subtle hover:bg-surface-container/40 transition-colors ${
                isMe ? 'bg-primary/[0.04]' : ''
              }`}
            >
              <td className="py-2 px-3 sticky left-0 bg-surface-card z-10 border-r border-line min-w-[168px] max-w-[196px]">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-on-surface truncate">
                      {c.name}
                    </div>
                    <div className="text-[10px] font-mono tabular-nums text-on-surface-subtle">
                      {c.bookedDays}/{c.entitledDays}d · {c.restCycleWeek1Label}
                    </div>
                  </div>
                  {isAdmin && c.remainingDays > 0 && c.periods.length < 3 && (
                    <button
                      type="button"
                      onClick={() => handleOpenAdminBooking(c)}
                      title={`Marcar férias para ${c.name}`}
                      className="p-1 rounded-md text-primary hover:bg-surface-container cursor-pointer shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </td>

              {monthDays.map(d => {
                const vacPeriod = vacDateToPeriod.get(d.iso);
                const isRest = restSet.has(d.iso);

                let cellClass = 'bg-surface-card text-transparent';
                let cellCode = '';
                let cellTitle = `${c.name} · ${formatDatePt(d.iso)} — Dia de trabalho`;

                if (vacPeriod) {
                  cellClass = 'bg-success text-white font-bold';
                  cellCode = 'F';
                  cellTitle = `${c.name} · ${formatDatePt(d.iso)} — FÉRIAS (${vacPeriod.phase}.ª Fase: ${formatDateShort(vacPeriod.startDate)} a ${formatDateShort(vacPeriod.endDate)}, ${vacPeriod.daysCount} dias)`;
                } else if (d.holidayName) {
                  cellClass = 'bg-amber-tint text-amber-ink font-bold';
                  cellCode = 'FR';
                  cellTitle = `${formatDatePt(d.iso)} — Feriado Oficial: ${d.holidayName}${isRest ? ' (também coincide com folga)' : ''}`;
                } else if (d.isEasterBlocked) {
                  cellClass = 'bg-danger-tint text-danger-ink font-bold';
                  cellCode = isRest ? 'FL' : 'P';
                  cellTitle = `${formatDatePt(d.iso)} — Semana da Páscoa 2027 (Marcação Bloqueada)${isRest ? ' · Folga' : ''}`;
                } else if (isRest) {
                  cellClass = 'bg-surface-container text-on-surface-muted font-semibold';
                  cellCode = 'FL';
                  cellTitle = `${c.name} · ${formatDatePt(d.iso)} — Folga (ciclo 6 semanas)`;
                }

                return (
                  <td
                    key={d.iso}
                    title={cellTitle}
                    className={`p-0.5 text-center border-r border-line-subtle/60 select-none ${
                      d.isWeekend && !vacPeriod && !d.holidayName && !d.isEasterBlocked && !isRest
                        ? 'bg-surface-container/30'
                        : ''
                    }`}
                  >
                    <div
                      className={`h-7 min-w-[24px] rounded-[5px] flex items-center justify-center text-[10px] font-mono tabular-nums ${cellClass}`}
                    >
                      {cellCode}
                    </div>
                  </td>
                );
              })}
            </tr>
          );
        })}
      </>
    );
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      {/* 1. Cabeçalho Principal e Ações */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-line">
        <div className="space-y-1">
          <h1 className="text-xl sm:text-2xl font-bold text-on-surface tracking-tight">
            Planeamento de Férias {overview.year}
          </h1>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-on-surface-muted">
            <span className="font-mono tabular-nums">
              {overview.collaborators.length} colaboradores efetivos
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {totalBooked} / {totalEntitled} dias marcados ({completedCount}/{overview.collaborators.length} completos)
            </span>
            <span aria-hidden="true">·</span>
            <span>Máx. 1 colaborador por turno em simultâneo</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {overview.currentUserSummary && overview.canBookNow && !isAdmin && (
            <button
              type="button"
              onClick={handleOpenSelfBooking}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary hover:bg-primary-hover text-on-primary text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Calendar className="w-4 h-4" />
              <span>Marcar Férias ({overview.activePhase?.label})</span>
            </button>
          )}

          {isAdmin && (
            <>
              <button
                type="button"
                onClick={handleOpenPreviewPopup}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-line bg-surface-card hover:bg-surface-container text-on-surface text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Eye className="w-4 h-4 text-primary" />
                <span>Pré-visualizar Pop-up</span>
              </button>

              <button
                type="button"
                onClick={() => exportVacationsPdf(overview)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary hover:bg-primary-hover text-on-primary text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FileDown className="w-4 h-4" />
                <span>Baixar PDF Completo</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Feedback de ações */}
      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 ${
            feedback.success
              ? 'bg-success-tint border-success-border text-success-ink'
              : 'bg-danger-tint border-danger-border text-danger-ink'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.success ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-[11px] font-semibold underline cursor-pointer"
          >
            Fechar
          </button>
        </div>
      )}

      {/* 2. Calendário das 3 Fases de Marcação */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {overview.phases.map(p => {
          const isCurrent = overview.activePhase?.phase === p.phase;
          const isPast = overview.todayDate > p.endDate;
          const statusLabel = isCurrent
            ? 'Fase em curso'
            : isPast
            ? 'Encerrada'
            : `Abre em ${formatDatePt(p.startDate)}`;
          const myPeriod = overview.currentUserSummary?.periods.find(item => item.phase === p.phase);

          return (
            <div
              key={p.phase}
              className={`bg-surface-card rounded-xl border p-4 space-y-1.5 ${
                isCurrent ? 'border-primary ring-1 ring-primary/30' : 'border-line'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-bold text-on-surface">{p.label}</span>
                <span
                  className={`font-semibold ${
                    isCurrent
                      ? 'text-primary'
                      : isPast
                      ? 'text-on-surface-subtle'
                      : 'text-on-surface-muted'
                  }`}
                >
                  {statusLabel}
                </span>
              </div>
              <div className="text-xs font-mono tabular-nums font-semibold text-on-surface-muted">
                {formatDatePt(p.startDate)} a {formatDatePt(p.endDate)}
              </div>
              <p className="text-[11px] text-on-surface-muted leading-snug">
                {p.phase === 1
                  ? 'Quinzena (01/02 a 15/11/2027) · Mín. 10, Máx. 11 dias úteis.'
                  : p.phase === 2
                  ? 'Quinzena · Mín. 7, Máx. 11 dias úteis.'
                  : 'Período livre para marcar os restantes dias em falta.'}
              </p>
              {myPeriod && (
                <div className="pt-1 text-[11px] font-semibold text-success-ink font-mono tabular-nums">
                  Marcado: {formatDateShort(myPeriod.startDate)} a {formatDateShort(myPeriod.endDate)} ({myPeriod.daysCount}d)
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* 3. Cartão Pessoal do Colaborador Efetivo (ou aviso para Contrato) */}
      {!isAdmin && currentUser.role !== 'ADMIN_2' && (
        overview.currentUserSummary ? (
          <div className="bg-surface-card rounded-xl border border-line p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-sm font-bold text-on-surface">
                As Suas Férias {overview.year} · {overview.currentUserSummary.shift === 'MANHA' ? 'Turno da Manhã' : 'Turno da Tarde'}
              </div>
              <div className="text-xs text-on-surface-muted flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono tabular-nums">
                <span>Direito: <strong className="text-on-surface">{overview.currentUserSummary.entitledDays} dias</strong></span>
                <span aria-hidden="true">·</span>
                <span>Marcados: <strong className="text-success-ink">{overview.currentUserSummary.bookedDays} dias</strong></span>
                <span aria-hidden="true">·</span>
                <span>Restam: <strong className="text-primary">{overview.currentUserSummary.remainingDays} dias</strong></span>
                <span aria-hidden="true">·</span>
                <span>Verão (Jun–Set): <strong className="text-on-surface">{overview.currentUserSummary.hasSummerPeriod ? 'Já marcado' : 'Disponível (máx. 1)'}</strong></span>
              </div>
              {!overview.canBookNow && overview.canBookReason && (
                <div className="text-xs text-on-surface-subtle pt-0.5 flex items-center gap-1.5">
                  <Info className="w-3.5 h-3.5 shrink-0" />
                  <span>{overview.canBookReason}</span>
                </div>
              )}
            </div>

            {overview.canBookNow && (
              <button
                type="button"
                onClick={handleOpenSelfBooking}
                className="px-4 py-2 rounded-lg bg-primary hover:bg-primary-hover text-on-primary text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                Escolher Período ({overview.activePhase?.label})
              </button>
            )}
          </div>
        ) : (
          <div className="bg-surface-card rounded-xl border border-line p-4 text-xs text-on-surface-muted flex items-center gap-2.5">
            <Info className="w-4 h-4 text-primary shrink-0" />
            <span>
              A marcação de férias para 2027 é exclusiva para colaboradores com vínculo <strong>Efetivo</strong>. Pode consultar abaixo o mapa de folgas e feriados oficiais de 2027.
            </span>
          </div>
        )
      )}

      {/* 4. Barra de Sub-navegação e Filtros */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-line p-1 bg-surface-container text-xs font-semibold self-start">
          <button
            type="button"
            onClick={() => setSubView('mapa')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
              subView === 'mapa'
                ? 'bg-surface-card text-on-surface shadow-xs'
                : 'text-on-surface-muted hover:text-on-surface'
            }`}
          >
            <Grid3X3 className="w-3.5 h-3.5" />
            <span>Mapa Mensal 2027</span>
          </button>
          <button
            type="button"
            onClick={() => setSubView('resumo')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
              subView === 'resumo'
                ? 'bg-surface-card text-on-surface shadow-xs'
                : 'text-on-surface-muted hover:text-on-surface'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Períodos &amp; Direitos</span>
          </button>
          <button
            type="button"
            onClick={() => setSubView('anual')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
              subView === 'anual'
                ? 'bg-surface-card text-on-surface shadow-xs'
                : 'text-on-surface-muted hover:text-on-surface'
            }`}
          >
            <CalendarRange className="w-3.5 h-3.5" />
            <span>Quinzenas &amp; Feriados</span>
          </button>
        </div>

        {subView !== 'anual' && (
          <div className="inline-flex rounded-xl border border-line p-1 bg-surface-container text-xs font-semibold self-start sm:self-auto">
            {(['TODOS', 'MANHA', 'TARDE'] as const).map(sf => (
              <button
                key={sf}
                type="button"
                onClick={() => setShiftFilter(sf)}
                className={`px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  shiftFilter === sf
                    ? 'bg-primary text-on-primary'
                    : 'text-on-surface-muted hover:text-on-surface'
                }`}
              >
                {sf === 'TODOS' ? 'Todos os Turnos' : sf === 'MANHA' ? 'Turno Manhã' : 'Turno Tarde'}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* ==================== VISTA 1: MAPA MENSAL 2027 ==================== */}
      {subView === 'mapa' && (
        <div className="bg-surface-card rounded-xl border border-line overflow-hidden">
          {/* Controlo de Mês + Legenda */}
          <div className="p-4 border-b border-line space-y-3">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedMonth(m => (m > 1 ? m - 1 : 12))}
                  className="p-1.5 rounded-lg border border-line bg-surface-container hover:bg-surface-hover text-on-surface cursor-pointer"
                  title="Mês anterior"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <h2 className="text-sm sm:text-base font-bold text-on-surface min-w-[160px] text-center">
                  {MONTH_NAMES_PT[selectedMonth - 1]} {overview.year}
                  {selectedMonth >= 6 && selectedMonth <= 9 && (
                    <span className="text-xs font-semibold text-amber-ink ml-1.5">· Verão</span>
                  )}
                </h2>
                <button
                  type="button"
                  onClick={() => setSelectedMonth(m => (m < 12 ? m + 1 : 1))}
                  className="p-1.5 rounded-lg border border-line bg-surface-container hover:bg-surface-hover text-on-surface cursor-pointer"
                  title="Mês seguinte"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-[11px] text-on-surface-muted">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-5 h-5 rounded-[4px] bg-success text-white font-mono font-bold text-[10px] inline-flex items-center justify-center">
                    F
                  </span>
                  <span>Férias</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-5 h-5 rounded-[4px] bg-surface-container border border-line text-on-surface-muted font-mono font-semibold text-[10px] inline-flex items-center justify-center">
                    FL
                  </span>
                  <span>Folga (Ciclo 6 sem.)</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-5 h-5 rounded-[4px] bg-amber-tint border border-amber-border text-amber-ink font-mono font-bold text-[10px] inline-flex items-center justify-center">
                    FR
                  </span>
                  <span>Feriado PT</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-5 h-5 rounded-[4px] bg-danger-tint border border-danger-border text-danger-ink font-mono font-bold text-[10px] inline-flex items-center justify-center">
                    P
                  </span>
                  <span>Páscoa Bloqueada</span>
                </span>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => exportVacationsPdf(overview, { selectedMonthOnly: selectedMonth })}
                    className="inline-flex items-center gap-1 text-primary hover:underline font-semibold cursor-pointer ml-1"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    <span>PDF {MONTH_SHORT_PT[selectedMonth - 1]}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Seletor rápido de meses Jan–Dez */}
            <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
              {MONTH_SHORT_PT.map((label, idx) => {
                const m = idx + 1;
                const isActive = selectedMonth === m;
                const isSummer = m >= 6 && m <= 9;
                return (
                  <button
                    key={label}
                    type="button"
                    onClick={() => setSelectedMonth(m)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-primary text-on-primary'
                        : isSummer
                        ? 'bg-amber-tint/50 text-amber-ink hover:bg-amber-tint'
                        : 'bg-surface-container text-on-surface-muted hover:text-on-surface'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Grelha Mensal Horizontal */}
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="bg-surface-container border-b border-line text-[10px] font-mono tabular-nums text-on-surface-muted">
                  <th className="py-2.5 px-3 sticky left-0 bg-surface-container z-20 border-r border-line text-left font-sans text-xs font-bold text-on-surface">
                    Colaborador
                  </th>
                  {monthDays.map(d => (
                    <th
                      key={d.iso}
                      title={
                        d.holidayName
                          ? `${formatDatePt(d.iso)} — ${d.holidayName}`
                          : d.isEasterBlocked
                          ? `${formatDatePt(d.iso)} — Semana da Páscoa (Bloqueada)`
                          : formatDatePt(d.iso)
                      }
                      className={`py-2 px-0.5 text-center border-r border-line-subtle/60 min-w-[28px] ${
                        d.holidayName
                          ? 'bg-amber-tint text-amber-ink font-bold'
                          : d.isEasterBlocked
                          ? 'bg-danger-tint text-danger-ink font-bold'
                          : d.isWeekend
                          ? 'bg-surface-hover/60 text-on-surface'
                          : ''
                      }`}
                    >
                      <div className="leading-tight font-bold">{String(d.day).padStart(2, '0')}</div>
                      <div className="text-[9px] opacity-75">{d.weekdayInitial}</div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {renderMonthShiftRows('Turno da Manhã', Sun, morningColabs)}
                {renderMonthShiftRows('Turno da Tarde', Moon, afternoonColabs)}
              </tbody>
            </table>
          </div>

          {/* Rodapé com feriados do mês selecionado */}
          <div className="px-4 py-3 bg-surface-container/50 border-t border-line text-xs text-on-surface-muted flex flex-wrap items-center gap-x-4 gap-y-1">
            {monthDays.some(d => d.holidayName) ? (
              <span>
                <strong className="text-on-surface">Feriados em {MONTH_NAMES_PT[selectedMonth - 1]}:</strong>{' '}
                {monthDays
                  .filter(d => d.holidayName)
                  .map(d => `${formatDateShort(d.iso)} (${d.holidayName})`)
                  .join(' · ')}
              </span>
            ) : (
              <span>Sem feriados nacionais oficiais em {MONTH_NAMES_PT[selectedMonth - 1]} de 2027.</span>
            )}
            {selectedMonth === 3 && (
              <span className="text-danger-ink font-semibold">
                Semana da Páscoa bloqueada: 22/03 a 28/03/2027.
              </span>
            )}
          </div>
        </div>
      )}

      {/* ==================== VISTA 2: PERÍODOS & DIREITOS ==================== */}
      {subView === 'resumo' && (
        <div className="bg-surface-card rounded-xl border border-line overflow-hidden">
          <div className="p-4 border-b border-line flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-on-surface">
                Colaboradores Efetivos — Direitos e Períodos Marcados ({overview.year})
              </h2>
              <p className="text-xs text-on-surface-muted">
                {isAdmin
                  ? 'Pode ajustar o direito de férias de cada colaborador (ex: 22 base + até 2 dias extras), marcar períodos em qualquer fase ou remover marcações.'
                  : 'Consulta dos períodos de férias marcados por turno e dias restantes.'}
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-surface-container border-b border-line text-on-surface-muted font-semibold">
                <tr>
                  <th className="py-2.5 px-3.5">Colaborador</th>
                  <th className="py-2.5 px-3.5">Folgas Sem. 1</th>
                  <th className="py-2.5 px-3.5 text-center">Direito</th>
                  <th className="py-2.5 px-3.5 text-center">Marcados</th>
                  <th className="py-2.5 px-3.5 text-center">Restam</th>
                  <th className="py-2.5 px-3.5">Períodos Marcados (Máx. 3)</th>
                  {isAdmin && <th className="py-2.5 px-3.5 text-right">Gestão</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-line-subtle">
                {[
                  { label: 'Turno da Manhã', icon: Sun, list: morningColabs },
                  { label: 'Turno da Tarde', icon: Moon, list: afternoonColabs },
                ].map(group => {
                  if (group.list.length === 0) return null;
                  const GroupIcon = group.icon;
                  return (
                    <React.Fragment key={group.label}>
                      <tr className="bg-surface-container/70">
                        <td
                          colSpan={isAdmin ? 7 : 6}
                          className="py-2 px-3.5 font-bold text-on-surface"
                        >
                          <div className="inline-flex items-center gap-1.5">
                            <GroupIcon className="w-3.5 h-3.5 text-primary" />
                            <span>{group.label}</span>
                            <span className="font-normal text-on-surface-muted">
                              ({group.list.length} efetivos)
                            </span>
                          </div>
                        </td>
                      </tr>
                      {group.list.map(c => (
                        <tr key={c.id} className="hover:bg-surface-container/40 transition-colors">
                          <td className="py-2.5 px-3.5">
                            <div className="font-semibold text-on-surface">{c.name}</div>
                            <div className="text-[11px] font-mono tabular-nums text-on-surface-subtle">
                              Nº {c.mecanographicNumber}
                            </div>
                          </td>
                          <td className="py-2.5 px-3.5 text-on-surface-muted whitespace-nowrap">
                            {c.restCycleWeek1Label}
                          </td>
                          <td className="py-2.5 px-3.5 text-center whitespace-nowrap">
                            {isAdmin ? (
                              <select
                                value={c.entitledDays}
                                disabled={savingColabId === c.id}
                                onChange={e => handleUpdateEntitlement(c, Number(e.target.value))}
                                title="Alterar total de dias de férias de direito (22 base + dias extras)"
                                className="px-2 py-1 text-xs font-mono tabular-nums font-bold bg-surface-container border border-line rounded-lg text-on-surface focus:outline-none focus:ring-2 focus:ring-primary/40 cursor-pointer disabled:opacity-50"
                              >
                                {ENTITLEMENT_OPTIONS.map(d => (
                                  <option key={d} value={d}>
                                    {d}d{d > 22 ? ` (+${d - 22})` : ''}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <span className="font-mono tabular-nums font-bold text-on-surface">
                                {c.entitledDays}d
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3.5 text-center font-mono tabular-nums font-bold text-success-ink">
                            {c.bookedDays}d
                          </td>
                          <td className="py-2.5 px-3.5 text-center font-mono tabular-nums font-bold text-primary">
                            {c.remainingDays}d
                          </td>
                          <td className="py-2.5 px-3.5">
                            {c.periods.length === 0 ? (
                              <span className="text-on-surface-subtle italic">Sem férias marcadas</span>
                            ) : (
                              <div className="space-y-1">
                                {c.periods.map(p => {
                                  const canDeleteSelf =
                                    !isAdmin &&
                                    p.mecanographicNumber === currentUser.mecanographicNumber &&
                                    overview.activePhase?.phase === p.phase;
                                  return (
                                    <div
                                      key={p.id}
                                      className="flex items-center justify-between gap-2 text-[11px] bg-surface-container/60 border border-line-subtle rounded-lg px-2.5 py-1"
                                    >
                                      <div className="min-w-0">
                                        <span className="font-bold text-on-surface">
                                          {p.phase}.ª Fase:
                                        </span>{' '}
                                        <span className="font-mono tabular-nums text-on-surface">
                                          {formatDatePt(p.startDate)} a {formatDatePt(p.endDate)}
                                        </span>{' '}
                                        <span className="font-mono tabular-nums font-semibold text-success-ink">
                                          ({p.daysCount}d)
                                        </span>
                                        {p.isSummerPeriod && (
                                          <span className="text-amber-ink font-semibold ml-1.5">
                                            · Verão
                                          </span>
                                        )}
                                      </div>
                                      {(isAdmin || canDeleteSelf) && (
                                        <button
                                          type="button"
                                          disabled={deletingPeriodId === p.id}
                                          onClick={() =>
                                            handleDeletePeriod(
                                              p.id,
                                              `${c.name} (${formatDateShort(p.startDate)}–${formatDateShort(p.endDate)})`
                                            )
                                          }
                                          title="Remover período de férias"
                                          className="p-1 rounded text-danger-ink hover:bg-danger-tint cursor-pointer disabled:opacity-50 shrink-0"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </td>
                          {isAdmin && (
                            <td className="py-2.5 px-3.5 text-right whitespace-nowrap">
                              {c.remainingDays > 0 && c.periods.length < 3 ? (
                                <button
                                  type="button"
                                  onClick={() => handleOpenAdminBooking(c)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-line bg-surface-container hover:bg-surface-hover text-xs font-semibold text-on-surface cursor-pointer"
                                >
                                  <Plus className="w-3.5 h-3.5 text-primary" />
                                  <span>Marcar</span>
                                </button>
                              ) : (
                                <span className="text-[11px] font-semibold text-success-ink">
                                  Completo
                                </span>
                              )}
                            </td>
                          )}
                        </tr>
                      ))}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ==================== VISTA 3: QUINZENAS & FERIADOS 2027 ==================== */}
      {subView === 'anual' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Ocupação por Quinzena */}
          <div className="lg:col-span-2 bg-surface-card rounded-xl border border-line overflow-hidden">
            <div className="p-4 border-b border-line">
              <h2 className="text-sm font-bold text-on-surface">
                Disponibilidade por Quinzena (Fev a Nov 2027)
              </h2>
              <p className="text-xs text-on-surface-muted">
                Apenas 1 colaborador do Turno da Manhã e 1 do Turno da Tarde podem gozar férias em simultâneo.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-surface-container border-b border-line text-on-surface-muted font-semibold">
                  <tr>
                    <th className="py-2.5 px-3.5">Quinzena</th>
                    <th className="py-2.5 px-3.5">Turno da Manhã</th>
                    <th className="py-2.5 px-3.5">Turno da Tarde</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-subtle">
                  {overview.quinzenas.map(q => {
                    const morningOccupants = overview.periods.filter(
                      p => p.shift === 'MANHA' && p.startDate <= q.endDate && p.endDate >= q.startDate
                    );
                    const afternoonOccupants = overview.periods.filter(
                      p => p.shift === 'TARDE' && p.startDate <= q.endDate && p.endDate >= q.startDate
                    );

                    return (
                      <tr
                        key={q.id}
                        className={q.isEasterBlocked ? 'bg-danger-tint/40' : 'hover:bg-surface-container/40'}
                      >
                        <td className="py-2.5 px-3.5 font-semibold text-on-surface whitespace-nowrap">
                          <span>{q.label}</span>
                          {q.isSummer && (
                            <span className="text-[11px] text-amber-ink font-semibold ml-1.5">
                              · Verão
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3.5">
                          {q.isEasterBlocked ? (
                            <span className="text-danger-ink font-semibold">
                              Bloqueada (Semana da Páscoa)
                            </span>
                          ) : morningOccupants.length > 0 ? (
                            <div className="space-y-0.5">
                              {morningOccupants.map(p => (
                                <div key={p.id} className="font-semibold text-on-surface">
                                  {p.collaboratorName}{' '}
                                  <span className="font-mono tabular-nums text-[11px] text-on-surface-muted font-normal">
                                    ({formatDateShort(p.startDate)}–{formatDateShort(p.endDate)})
                                  </span>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <span className="text-success-ink font-medium">Livre</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3.5">
                          {q.isEasterBlocked ? (
                            <span className="text-danger-ink font-semibold">
                              Bloqueada (Semana da Páscoa)
                            </span>
                          ) : afternoonOccupants.length > 0 ? (
                            <div className="space-y-0.5">
                              {afternoonOccupants.map(p => (
                                <div key={p.id} className="font-semibold text-on-surface">
                                  {p.collaboratorName}{' '}
                                  <span className="font-mono tabular-nums text-[11px] text-on-surface-muted font-normal">
                                    ({formatDateShort(p.startDate)}–{formatDateShort(p.endDate)})
                                  </span>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <span className="text-success-ink font-medium">Livre</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Feriados Oficiais de Portugal 2027 */}
          <div className="bg-surface-card rounded-xl border border-line overflow-hidden self-start">
            <div className="p-4 border-b border-line">
              <h2 className="text-sm font-bold text-on-surface">
                Feriados Oficiais Portugal {overview.year}
              </h2>
              <p className="text-xs text-on-surface-muted">
                Não contam como dias de férias no cálculo automático.
              </p>
            </div>
            <div className="divide-y divide-line-subtle text-xs">
              {overview.holidays.map(h => (
                <div key={h.date} className="px-4 py-2.5 flex items-center justify-between gap-3">
                  <span className="font-medium text-on-surface">{h.name}</span>
                  <span className="font-mono tabular-nums font-bold text-amber-ink shrink-0">
                    {formatDatePt(h.date)}
                  </span>
                </div>
              ))}
            </div>
            <div className="p-4 bg-danger-tint/60 border-t border-danger-border text-xs text-danger-ink space-y-1">
              <div className="font-bold">Semana da Páscoa Bloqueada</div>
              <div className="font-mono tabular-nums">
                {formatDatePt(overview.easterBlockedRange.startDate)} a{' '}
                {formatDatePt(overview.easterBlockedRange.endDate)}
              </div>
              <p className="text-[11px] opacity-90">
                Domingo de Páscoa a 28/03/2027. Nenhum colaborador pode marcar férias nesta semana.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Marcação / Pré-visualização */}
      {bookingState && activeModalColab && activeModalPhase && (
        <VacationBookingModal
          overview={overview}
          phase={activeModalPhase}
          collaborator={activeModalColab}
          isPreview={bookingState.mode === 'preview'}
          isAdminBooking={bookingState.mode === 'admin'}
          onChangePreviewPhase={
            bookingState.mode === 'preview'
              ? nextPhase => setBookingState(prev => (prev ? { ...prev, phase: nextPhase } : null))
              : undefined
          }
          onChangePreviewCollaborator={
            bookingState.mode === 'preview'
              ? nextNum =>
                  setBookingState(prev => (prev ? { ...prev, collaboratorNumber: nextNum } : null))
              : undefined
          }
          onBooked={nextOverview => {
            setOverview(nextOverview);
            setBookingState(null);
            setFeedback({
              success: true,
              text: `Período de férias de ${activeModalColab.name} registado com sucesso!`,
            });
          }}
          onClose={() => setBookingState(null)}
        />
      )}
    </div>
  );
};
