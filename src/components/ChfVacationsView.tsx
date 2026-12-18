import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Collaborator,
  ChfMemberSummary,
  ChfVacationOverviewResponse,
} from '../types/index.ts';
import { api } from '../services/api.ts';
import { exportChfVacationsPdf } from '../utils/chfVacationPdf.ts';
import {
  FileDown,
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Info,
  CalendarRange,
  Users,
  Grid3X3,
  Briefcase,
  Lock,
  MousePointerClick,
} from 'lucide-react';

interface ChfVacationsViewProps {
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

const ENTITLEMENT_OPTIONS = Array.from({ length: 16 }, (_, idx) => 15 + idx); // 15..30 dias úteis

const SUMMER_QUINZENAS_2027 = [
  { id: '2027-06-Q1', label: '1.ª Quinzena Jun', range: '01/06 a 15/06', startDate: '2027-06-01', endDate: '2027-06-15', month: 6 },
  { id: '2027-06-Q2', label: '2.ª Quinzena Jun', range: '16/06 a 30/06', startDate: '2027-06-16', endDate: '2027-06-30', month: 6 },
  { id: '2027-07-Q1', label: '1.ª Quinzena Jul', range: '01/07 a 15/07', startDate: '2027-07-01', endDate: '2027-07-15', month: 7 },
  { id: '2027-07-Q2', label: '2.ª Quinzena Jul', range: '16/07 a 31/07', startDate: '2027-07-16', endDate: '2027-07-31', month: 7 },
  { id: '2027-08-Q1', label: '1.ª Quinzena Ago', range: '01/08 a 15/08', startDate: '2027-08-01', endDate: '2027-08-15', month: 8 },
  { id: '2027-08-Q2', label: '2.ª Quinzena Ago', range: '16/08 a 31/08', startDate: '2027-08-16', endDate: '2027-08-31', month: 8 },
  { id: '2027-09-Q1', label: '1.ª Quinzena Set', range: '01/09 a 15/09', startDate: '2027-09-01', endDate: '2027-09-15', month: 9 },
  { id: '2027-09-Q2', label: '2.ª Quinzena Set', range: '16/09 a 30/09', startDate: '2027-09-16', endDate: '2027-09-30', month: 9 },
];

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

export const ChfVacationsView: React.FC<ChfVacationsViewProps> = ({ currentUser }) => {
  const [overview, setOverview] = useState<ChfVacationOverviewResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ success: boolean; text: string } | null>(null);

  const [subView, setSubView] = useState<'mapa' | 'resumo' | 'anual'>('mapa');
  const [selectedMonth, setSelectedMonth] = useState<number>(1); // Janeiro 2027 (janela inicia a 04/01/2027)
  const [busyCellKey, setBusyCellKey] = useState<string | null>(null);
  const [savingMemberId, setSavingMemberId] = useState<string | null>(null);

  // Suporte para duplo toque em ecrãs táteis (tablet / telemóvel) sem duplicar o onDoubleClick nativo
  const lastTouchTapRef = useRef<{ key: string; time: number } | null>(null);
  const lastToggleRef = useRef<{ key: string; time: number } | null>(null);

  const loadOverview = async (signal?: AbortSignal) => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await api.getChfVacationOverview(signal);
      setOverview(data);
    } catch (err: any) {
      if (api.isAbortError(err)) return;
      setError(err.message || 'Erro ao carregar o mapa de férias das chefias (Férias CHF).');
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

  const deptHeadMembers = useMemo(
    () => (overview?.members || []).filter(m => m.group === 'CHEFE_DEPARTAMENTO'),
    [overview?.members]
  );

  const freshChefMembers = useMemo(
    () => (overview?.members || []).filter(m => m.group === 'CHEFIAS_FRESCOS'),
    [overview?.members]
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
      isOutsideWindow: boolean;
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
        isOutsideWindow: iso < overview.allowedMinDate || iso > overview.allowedMaxDate,
      });
    }
    return days;
  }, [overview, selectedMonth, holidayMap]);

  // Mapa de ocupação de cada dia do mês por outras chefias (inclui dias intermédios dentro de blocos contínuos)
  const getOtherMemberBlockingDate = (memberId: string, dateIso: string): string | null => {
    if (!overview) return null;
    for (const other of overview.members) {
      if (other.id === memberId) continue;
      if (other.vacationDates.includes(dateIso)) {
        return other.name;
      }
      for (const block of other.periods) {
        if (dateIso >= block.startDate && dateIso <= block.endDate) {
          return other.name;
        }
      }
    }
    return null;
  };

  const handleToggleDay = async (member: ChfMemberSummary, dateIso: string) => {
    if (!overview?.canEdit) return;
    const cellKey = `${member.id}:${dateIso}`;
    const now = Date.now();
    if (
      lastToggleRef.current &&
      lastToggleRef.current.key === cellKey &&
      now - lastToggleRef.current.time < 450
    ) {
      return;
    }
    if (busyCellKey === cellKey) return;

    lastToggleRef.current = { key: cellKey, time: now };
    setBusyCellKey(cellKey);
    setFeedback(null);

    try {
      const res = await api.toggleChfVacationDay({ memberId: member.id, date: dateIso });
      setOverview(res.overview);
      setFeedback({
        success: true,
        text:
          res.action === 'ADD'
            ? `Férias marcadas para ${member.name} em ${formatDatePt(dateIso)}.`
            : `Dia de férias removido para ${member.name} (${formatDatePt(dateIso)}).`,
      });
    } catch (err: any) {
      setFeedback({
        success: false,
        text: err.message || 'Não foi possível atualizar o dia de férias.',
      });
    } finally {
      setBusyCellKey(null);
    }
  };

  const handleCellTouchEnd = (
    e: React.TouchEvent<HTMLButtonElement>,
    member: ChfMemberSummary,
    dateIso: string
  ) => {
    if (!overview?.canEdit) return;
    const cellKey = `${member.id}:${dateIso}`;
    const now = Date.now();
    if (
      lastTouchTapRef.current &&
      lastTouchTapRef.current.key === cellKey &&
      now - lastTouchTapRef.current.time < 380
    ) {
      e.preventDefault();
      lastTouchTapRef.current = null;
      handleToggleDay(member, dateIso);
    } else {
      lastTouchTapRef.current = { key: cellKey, time: now };
    }
  };

  const handleUpdateEntitlement = async (member: ChfMemberSummary, nextDays: number) => {
    if (!overview?.canEdit) return;
    setSavingMemberId(member.id);
    setFeedback(null);
    try {
      const res = await api.updateChfMemberEntitlement(member.id, nextDays);
      setOverview(res.overview);
      setFeedback({
        success: true,
        text: `Direito de férias de ${member.name} atualizado para ${nextDays} dias úteis.`,
      });
    } catch (err: any) {
      setFeedback({
        success: false,
        text: err.message || 'Não foi possível atualizar o número de dias de direito.',
      });
    } finally {
      setSavingMemberId(null);
    }
  };

  if (isLoading) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 text-center text-sm text-on-surface-muted">
        A carregar mapa de Férias CHF 2027...
      </div>
    );
  }

  if (error || !overview) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="p-4 rounded-xl bg-danger-tint border border-danger-border text-xs text-danger-ink flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error || 'Não foi possível carregar os dados de Férias CHF.'}</span>
        </div>
      </div>
    );
  }

  const canEdit = overview.canEdit;
  const totalEntitled = overview.members.reduce((acc, m) => acc + m.entitledDays, 0);
  const totalBooked = overview.members.reduce((acc, m) => acc + m.bookedDays, 0);
  const completedCount = overview.members.filter(m => m.remainingDays === 0).length;

  const renderGroupMonthRows = (
    groupTitle: string,
    GroupIcon: React.ComponentType<{ className?: string }>,
    list: ChfMemberSummary[]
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
              <GroupIcon className="w-3.5 h-3.5 text-primary" />
              <span>{groupTitle}</span>
              <span className="text-on-surface-muted font-normal">({list.length})</span>
            </div>
          </td>
        </tr>
        {list.map(m => {
          const restSet = new Set(m.restDays2027);
          const vacSet = new Set(m.vacationDates);

          return (
            <tr
              key={m.id}
              className="border-b border-line-subtle hover:bg-surface-container/40 transition-colors"
            >
              <td className="py-2 px-3 sticky left-0 bg-surface-card z-10 border-r border-line min-w-[178px] max-w-[210px]">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-on-surface truncate">
                    {m.name}
                  </div>
                  <div className="text-[10px] font-mono tabular-nums text-on-surface-subtle">
                    {m.bookedDays}/{m.entitledDays}d · {m.restCycleWeek1Label}
                  </div>
                </div>
              </td>

              {monthDays.map(d => {
                const isVac = vacSet.has(d.iso);
                const isRest = restSet.has(d.iso);
                const cellKey = `${m.id}:${d.iso}`;
                const isBusy = busyCellKey === cellKey;
                const blockingMember = !isVac ? getOtherMemberBlockingDate(m.id, d.iso) : null;

                const isBlockedFixed =
                  Boolean(d.holidayName) || d.isEasterBlocked || isRest || d.isOutsideWindow;
                const isInteractive =
                  canEdit && (isVac || (!isBlockedFixed && !blockingMember));

                let cellClass = 'bg-surface-card text-transparent';
                let cellCode = '';
                let cellTitle = `${m.name} · ${formatDatePt(d.iso)}`;

                if (isVac) {
                  cellClass = 'bg-success text-white font-bold';
                  cellCode = 'F';
                  cellTitle = `${m.name} · ${formatDatePt(d.iso)} — FÉRIAS${
                    canEdit ? ' (Duplo clique para apagar)' : ''
                  }`;
                } else if (d.holidayName) {
                  cellClass = 'bg-amber-tint text-amber-ink font-bold';
                  cellCode = 'FR';
                  cellTitle = `${formatDatePt(d.iso)} — Feriado Oficial: ${d.holidayName}${
                    isRest ? ' (também coincide com folga)' : ''
                  }`;
                } else if (d.isEasterBlocked) {
                  cellClass = 'bg-danger-tint text-danger-ink font-bold';
                  cellCode = isRest ? 'FL' : 'P';
                  cellTitle = `${formatDatePt(d.iso)} — Semana da Páscoa 2027 (Marcação Bloqueada)${
                    isRest ? ' · Folga' : ''
                  }`;
                } else if (isRest) {
                  cellClass = 'bg-surface-container text-on-surface-muted font-semibold';
                  cellCode = 'FL';
                  cellTitle = `${m.name} · ${formatDatePt(d.iso)} — Folga (${
                    m.cycleType === 'SANDRA_ALTERNATING'
                      ? 'ciclo alternado Qua/Dom ↔ Qua/Sáb'
                      : 'ciclo 6 semanas'
                  })`;
                } else if (d.isOutsideWindow) {
                  cellClass = 'bg-surface-container/45 text-on-surface-subtle/60';
                  cellCode = '·';
                  cellTitle = `${formatDatePt(d.iso)} — Fora da janela permitida (04/01/2027 a 21/11/2027)`;
                } else if (blockingMember) {
                  cellClass = 'bg-surface-container/60 text-on-surface-subtle/70';
                  cellCode = '×';
                  cellTitle = `${formatDatePt(d.iso)} — Indisponível: ${blockingMember} já está de férias (máx. 1 chefia de cada vez)`;
                } else {
                  cellTitle = `${m.name} · ${formatDatePt(d.iso)} — Dia disponível${
                    canEdit ? ' (Duplo clique para marcar férias)' : ''
                  }`;
                }

                return (
                  <td
                    key={d.iso}
                    title={cellTitle}
                    className={`p-0.5 text-center border-r border-line-subtle/60 select-none ${
                      d.isWeekend &&
                      !isVac &&
                      !d.holidayName &&
                      !d.isEasterBlocked &&
                      !isRest &&
                      !d.isOutsideWindow
                        ? 'bg-surface-container/30'
                        : ''
                    }`}
                  >
                    {canEdit ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onDoubleClick={() => handleToggleDay(m, d.iso)}
                        onTouchEnd={e => handleCellTouchEnd(e, m, d.iso)}
                        className={`w-full h-7 min-w-[24px] rounded-[5px] flex items-center justify-center text-[10px] font-mono tabular-nums transition-all focus:outline-none focus:ring-2 focus:ring-primary/50 ${cellClass} ${
                          isInteractive
                            ? isVac
                              ? 'cursor-pointer hover:brightness-110'
                              : 'cursor-pointer hover:bg-primary/15 hover:border hover:border-primary/40'
                            : 'cursor-not-allowed'
                        } ${isBusy ? 'opacity-50 animate-pulse' : ''}`}
                      >
                        {cellCode}
                      </button>
                    ) : (
                      <div
                        className={`h-7 min-w-[24px] rounded-[5px] flex items-center justify-center text-[10px] font-mono tabular-nums ${cellClass}`}
                      >
                        {cellCode}
                      </div>
                    )}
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
      {/* 1. Cabeçalho Principal e Ação PDF */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-line">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Briefcase className="w-5 h-5 text-primary shrink-0" />
            <h1 className="text-xl sm:text-2xl font-bold text-on-surface tracking-tight">
              Férias CHF {overview.year}
            </h1>
            <span className="text-xs text-on-surface-subtle font-medium">
              · Frescos de Cascais
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-on-surface-muted">
            <span className="font-mono tabular-nums">
              {overview.members.length} chefias
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {totalBooked} / {totalEntitled} dias marcados ({completedCount}/{overview.members.length} completas)
            </span>
            <span aria-hidden="true">·</span>
            <span>Máx. 1 chefia de férias de cada vez</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => exportChfVacationsPdf(overview)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary hover:bg-primary-hover text-on-primary text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileDown className="w-4 h-4" />
            <span>Baixar PDF Completo</span>
          </button>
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
            className="text-[11px] font-semibold underline cursor-pointer shrink-0"
          >
            Fechar
          </button>
        </div>
      )}

      {/* 2. Faixa de Regras & Instrução de Marcação */}
      <div className="bg-surface-card rounded-xl border border-line p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 text-xs text-on-surface-muted leading-relaxed">
          {canEdit ? (
            <MousePointerClick className="w-4 h-4 text-primary shrink-0 mt-0.5" />
          ) : (
            <Lock className="w-4 h-4 text-amber-ink shrink-0 mt-0.5" />
          )}
          <div className="space-y-0.5">
            {canEdit ? (
              <div className="text-on-surface font-semibold">
                Modo de Edição Ativo (Administrador 2): faça duplo clique sobre um dia disponível para marcar férias (F) ou duplo clique sobre um dia marcado para apagar.
              </div>
            ) : (
              <div className="text-on-surface font-semibold">
                Modo de Consulta: apenas o perfil Administrador 2 pode marcar/apagar dias de férias ou editar os dias de direito das chefias.
              </div>
            )}
            <div className="text-[11px] text-on-surface-muted">
              Janela permitida: <strong className="font-mono tabular-nums text-on-surface">04/01/2027 a 21/11/2027</strong> · Bloqueado em folgas, feriados PT e Semana da Páscoa (22/03 a 28/03/2027) · Verão (Jun–Set): máx. 1 quinzena por chefia.
            </div>
          </div>
        </div>
      </div>

      {/* 3. Barra de Sub-navegação */}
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
            <span>Chefias &amp; Direitos</span>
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
            <span>Verão &amp; Feriados</span>
          </button>
        </div>
      </div>

      {/* ==================== VISTA 1: MAPA MENSAL 2027 ==================== */}
      {subView === 'mapa' && (
        <div className="bg-surface-card rounded-xl border border-line overflow-hidden">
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
                <h2 className="text-sm sm:text-base font-bold text-on-surface min-w-[165px] text-center">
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
                  <span>Folga</span>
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
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-5 h-5 rounded-[4px] bg-surface-container/60 border border-line text-on-surface-subtle font-mono font-bold text-[10px] inline-flex items-center justify-center">
                    ×
                  </span>
                  <span>Outra Chefia</span>
                </span>
                <button
                  type="button"
                  onClick={() => exportChfVacationsPdf(overview, { selectedMonthOnly: selectedMonth })}
                  className="inline-flex items-center gap-1 text-primary hover:underline font-semibold cursor-pointer ml-1"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  <span>PDF {MONTH_SHORT_PT[selectedMonth - 1]}</span>
                </button>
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
                    Chefia
                  </th>
                  {monthDays.map(d => (
                    <th
                      key={d.iso}
                      title={
                        d.holidayName
                          ? `${formatDatePt(d.iso)} — ${d.holidayName}`
                          : d.isEasterBlocked
                          ? `${formatDatePt(d.iso)} — Semana da Páscoa (Bloqueada)`
                          : d.isOutsideWindow
                          ? `${formatDatePt(d.iso)} — Fora da janela permitida`
                          : formatDatePt(d.iso)
                      }
                      className={`py-2 px-0.5 text-center border-r border-line-subtle/60 min-w-[28px] ${
                        d.holidayName
                          ? 'bg-amber-tint text-amber-ink font-bold'
                          : d.isEasterBlocked
                          ? 'bg-danger-tint text-danger-ink font-bold'
                          : d.isOutsideWindow
                          ? 'bg-surface-container/80 text-on-surface-subtle'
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
                {renderGroupMonthRows('Chefe Departamento Frescos', Briefcase, deptHeadMembers)}
                {renderGroupMonthRows('Chefias de Frescos', Users, freshChefMembers)}
              </tbody>
            </table>
          </div>

          {/* Rodapé com notas do mês */}
          <div className="px-4 py-3 bg-surface-container/50 border-t border-line text-xs text-on-surface-muted flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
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
              {selectedMonth === 1 && (
                <span className="text-on-surface-subtle">
                  Folgas e marcação disponíveis a partir de 04/01/2027.
                </span>
              )}
              {selectedMonth === 3 && (
                <span className="text-danger-ink font-semibold">
                  Semana da Páscoa bloqueada: 22/03 a 28/03/2027.
                </span>
              )}
              {selectedMonth === 11 && (
                <span className="text-amber-ink font-semibold">
                  Último dia disponível para férias: 21/11/2027.
                </span>
              )}
              {selectedMonth === 12 && (
                <span className="text-on-surface-subtle">
                  Dezembro está fora da janela permitida para marcação de férias.
                </span>
              )}
            </div>
            {canEdit && (
              <span className="text-[11px] text-primary font-medium">
                Duplo clique num dia disponível para marcar (F) ou num dia marcado para apagar.
              </span>
            )}
          </div>
        </div>
      )}

      {/* ==================== VISTA 2: CHEFIAS & DIREITOS ==================== */}
      {subView === 'resumo' && (
        <div className="bg-surface-card rounded-xl border border-line overflow-hidden">
          <div className="p-4 border-b border-line">
            <h2 className="text-sm font-bold text-on-surface">
              Chefias de Frescos de Cascais — Direitos e Períodos Marcados ({overview.year})
            </h2>
            <p className="text-xs text-on-surface-muted mt-0.5">
              {canEdit
                ? 'Cada chefia tem direito base a 22 dias úteis, editável diretamente na coluna Direito. Clique num período para abrir o respetivo mês no mapa.'
                : 'Consulta dos direitos anuais e períodos marcados para cada chefia.'}
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-surface-container border-b border-line text-on-surface-muted font-semibold">
                <tr>
                  <th className="py-2.5 px-3.5">Chefia</th>
                  <th className="py-2.5 px-3.5">Ciclo de Folgas (Sem. 1)</th>
                  <th className="py-2.5 px-3.5 text-center">Direito</th>
                  <th className="py-2.5 px-3.5 text-center">Marcados</th>
                  <th className="py-2.5 px-3.5 text-center">Restam</th>
                  <th className="py-2.5 px-3.5">Verão (Jun–Set)</th>
                  <th className="py-2.5 px-3.5">Períodos Marcados</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-subtle">
                {[
                  { label: 'Chefe Departamento Frescos', icon: Briefcase, list: deptHeadMembers },
                  { label: 'Chefias de Frescos', icon: Users, list: freshChefMembers },
                ].map(group => {
                  const GroupIcon = group.icon;
                  return (
                    <React.Fragment key={group.label}>
                      <tr className="bg-surface-container/70">
                        <td colSpan={7} className="py-2 px-3.5 font-bold text-on-surface">
                          <div className="inline-flex items-center gap-1.5">
                            <GroupIcon className="w-3.5 h-3.5 text-primary" />
                            <span>{group.label}</span>
                            <span className="font-normal text-on-surface-muted">({group.list.length})</span>
                          </div>
                        </td>
                      </tr>
                      {group.list.map(m => (
                        <tr key={m.id} className="hover:bg-surface-container/40 transition-colors">
                          <td className="py-2.5 px-3.5 font-semibold text-on-surface whitespace-nowrap">
                            {m.name}
                          </td>
                          <td className="py-2.5 px-3.5 text-on-surface-muted whitespace-nowrap">
                            <div>{m.restCycleWeek1Label}</div>
                            <div className="text-[10px] text-on-surface-subtle">
                              {m.cycleType === 'SANDRA_ALTERNATING'
                                ? 'Alterna semanalmente'
                                : 'Ciclo 6 semanas (recua)'}
                            </div>
                          </td>
                          <td className="py-2.5 px-3.5 text-center whitespace-nowrap">
                            {canEdit ? (
                              <select
                                value={m.entitledDays}
                                disabled={savingMemberId === m.id}
                                onChange={e => handleUpdateEntitlement(m, Number(e.target.value))}
                                title={`Alterar direito de férias de ${m.name}`}
                                className="px-2 py-1 text-xs font-mono tabular-nums font-bold bg-surface-container border border-line rounded-lg text-on-surface focus:outline-none focus:ring-2 focus:ring-primary/40 cursor-pointer disabled:opacity-50"
                              >
                                {ENTITLEMENT_OPTIONS.map(d => (
                                  <option key={d} value={d} disabled={d < m.bookedDays}>
                                    {d}d{d === 22 ? ' (base)' : d > 22 ? ` (+${d - 22})` : ''}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <span className="font-mono tabular-nums font-bold text-on-surface">
                                {m.entitledDays}d
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3.5 text-center font-mono tabular-nums font-bold text-success-ink">
                            {m.bookedDays}d
                          </td>
                          <td className="py-2.5 px-3.5 text-center font-mono tabular-nums font-bold text-primary">
                            {m.remainingDays}d
                          </td>
                          <td className="py-2.5 px-3.5 whitespace-nowrap">
                            {m.summerQuinzenaLabel ? (
                              <span className="text-amber-ink font-semibold text-[11px]">
                                {m.summerQuinzenaLabel.replace(/\s*\(.+\)/, '')}
                              </span>
                            ) : (
                              <span className="text-on-surface-subtle text-[11px]">Disponível</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3.5">
                            {m.periods.length === 0 ? (
                              <span className="text-on-surface-subtle italic">Sem férias marcadas</span>
                            ) : (
                              <div className="flex flex-wrap gap-1.5">
                                {m.periods.map(p => {
                                  const monthNum = parseInt(p.startDate.split('-')[1], 10);
                                  return (
                                    <button
                                      key={`${m.id}-${p.startDate}`}
                                      type="button"
                                      onClick={() => {
                                        if (monthNum >= 1 && monthNum <= 12) {
                                          setSelectedMonth(monthNum);
                                          setSubView('mapa');
                                        }
                                      }}
                                      title="Abrir este período no Mapa Mensal"
                                      className="inline-flex items-center gap-1.5 text-[11px] bg-surface-container/70 hover:bg-surface-hover border border-line-subtle rounded-lg px-2.5 py-1 cursor-pointer transition-colors"
                                    >
                                      <span className="font-mono tabular-nums text-on-surface font-medium">
                                        {formatDateShort(p.startDate)} a {formatDateShort(p.endDate)}
                                      </span>
                                      <span className="font-mono tabular-nums font-bold text-success-ink">
                                        ({p.daysCount}d)
                                      </span>
                                      {p.isSummerPeriod && (
                                        <span className="text-amber-ink font-semibold">· Verão</span>
                                      )}
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </td>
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

      {/* ==================== VISTA 3: VERÃO & FERIADOS 2027 ==================== */}
      {subView === 'anual' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Ocupação das Quinzenas de Verão (Jun–Set 2027) */}
          <div className="bg-surface-card rounded-xl border border-line overflow-hidden">
            <div className="p-4 border-b border-line">
              <h2 className="text-sm font-bold text-on-surface">
                Quinzenas de Verão 2027 (Junho a Setembro)
              </h2>
              <p className="text-xs text-on-surface-muted mt-0.5">
                Cada chefia só pode escolher uma quinzena nos meses de verão. Clique numa quinzena para abrir o mês no mapa.
              </p>
            </div>
            <div className="divide-y divide-line-subtle">
              {SUMMER_QUINZENAS_2027.map(q => {
                const occupants = overview.members.filter(m =>
                  m.vacationDates.some(d => d >= q.startDate && d <= q.endDate)
                );
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => {
                      setSelectedMonth(q.month);
                      setSubView('mapa');
                    }}
                    className="w-full text-left px-4 py-3 hover:bg-surface-container/50 transition-colors flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <div>
                      <div className="text-xs font-bold text-on-surface">{q.label}</div>
                      <div className="text-[11px] font-mono tabular-nums text-on-surface-muted">
                        {q.range}
                      </div>
                    </div>
                    <div className="text-right text-xs">
                      {occupants.length > 0 ? (
                        <div className="font-semibold text-success-ink">
                          {occupants.map(o => o.name).join(', ')}
                        </div>
                      ) : (
                        <span className="text-on-surface-subtle text-[11px]">Livre</span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Feriados Oficiais de Portugal 2027 + Bloqueio Páscoa */}
          <div className="bg-surface-card rounded-xl border border-line overflow-hidden">
            <div className="p-4 border-b border-line">
              <h2 className="text-sm font-bold text-on-surface">
                Feriados Oficiais de Portugal 2027 &amp; Bloqueios
              </h2>
              <p className="text-xs text-on-surface-muted mt-0.5">
                Feriados oficiais e Semana da Páscoa estão bloqueados para marcação de férias.
              </p>
            </div>

            <div className="p-4 border-b border-line bg-danger-tint/60 flex items-start gap-2.5 text-xs text-danger-ink">
              <Info className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <div className="font-bold">Semana da Páscoa 2027 (Bloqueada)</div>
                <div className="font-mono tabular-nums text-[11px] mt-0.5">
                  {formatDatePt(overview.easterBlockedRange.startDate)} a{' '}
                  {formatDatePt(overview.easterBlockedRange.endDate)} (Domingo de Páscoa:{' '}
                  {formatDatePt(overview.easterBlockedRange.easterSunday)})
                </div>
              </div>
            </div>

            <div className="divide-y divide-line-subtle">
              {overview.holidays.map(h => {
                const monthNum = parseInt(h.date.split('-')[1], 10);
                return (
                  <button
                    key={h.date}
                    type="button"
                    onClick={() => {
                      if (monthNum >= 1 && monthNum <= 12) {
                        setSelectedMonth(monthNum);
                        setSubView('mapa');
                      }
                    }}
                    className="w-full text-left px-4 py-2.5 hover:bg-surface-container/50 transition-colors flex items-center justify-between gap-3 text-xs cursor-pointer"
                  >
                    <span className="font-semibold text-on-surface">{h.name}</span>
                    <span className="font-mono tabular-nums text-amber-ink font-semibold">
                      {formatDatePt(h.date)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
