import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Collaborator,
  VacationCollaboratorSummary,
  VacationOverviewResponse,
  VacationPeriod,
  VacationPhaseNumber,
} from '../types/index.ts';
import { api } from '../services/api.ts';
import { exportVacationsPdf } from '../utils/vacationPdf.ts';
import { VacationBookingModal } from './VacationBookingModal.tsx';
import {
  FileDown,
  Eye,
  Plus,
  Pencil,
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
  Palmtree,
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
const VACATION_ALLOWED_MIN_DATE = '2027-02-16';
const VACATION_ALLOWED_MAX_DATE = '2027-11-21';
const REST_CYCLE_ANCHOR_MONDAY = '2027-01-04';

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

function addDaysIso(iso: string, delta: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().split('T')[0];
}

function diffDaysIso(startIso: string, endIso: string): number {
  const [sy, sm, sd] = startIso.split('-').map(Number);
  const [ey, em, ed] = endIso.split('-').map(Number);
  return Math.round((Date.UTC(ey, em - 1, ed) - Date.UTC(sy, sm - 1, sd)) / 86400000);
}

function getMondayOfIsoWeek(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=Dom, 1=Seg..6=Sáb
  const isoDow = dow === 0 ? 7 : dow;
  return addDaysIso(iso, -(isoDow - 1));
}

function doesPeriodOccupyQuinzena(
  period: Pick<VacationPeriod, 'quinzenaId' | 'startDate' | 'endDate'>,
  quinzena: { id: string; startDate: string; endDate: string }
): boolean {
  if (period.quinzenaId) {
    return period.quinzenaId === quinzena.id;
  }
  if (period.startDate > quinzena.endDate || period.endDate < quinzena.startDate) {
    return false;
  }
  if (period.startDate >= quinzena.startDate && period.startDate <= quinzena.endDate) {
    return true;
  }
  return diffDaysIso(quinzena.startDate, period.endDate) >= 4;
}

function getEffectiveShiftForMonth(
  colab: Pick<VacationCollaboratorSummary, 'shift' | 'monthlyShiftOverrides'>,
  month: number
): 'MANHA' | 'TARDE' {
  return colab.monthlyShiftOverrides?.[month] ?? colab.shift;
}

function getEffectiveShiftForDate(
  colab: Pick<VacationCollaboratorSummary, 'shift' | 'monthlyShiftOverrides'>,
  dateIso: string
): 'MANHA' | 'TARDE' {
  const month = Number(dateIso.split('-')[1]);
  if (!Number.isInteger(month) || month < 1 || month > 12) return colab.shift;
  return getEffectiveShiftForMonth(colab, month);
}

export const VacationsView: React.FC<VacationsViewProps> = ({ currentUser }) => {
  const isAdmin = currentUser.role === 'ADMIN';
  const canViewPeriodsSummary = currentUser.role === 'ADMIN' || currentUser.role === 'ADMIN_2';

  const [overview, setOverview] = useState<VacationOverviewResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ success: boolean; text: string } | null>(null);

  const [subView, setSubView] = useState<'mapa' | 'resumo' | 'anual'>('mapa');
  const [selectedMonth, setSelectedMonth] = useState<number>(2); // Fevereiro 2027 (início do período de marcação)
  const [shiftFilter, setShiftFilter] = useState<'TODOS' | 'MANHA' | 'TARDE'>('TODOS');

  // Edição inline de dias de direito, duplo clique e arrastar folgas no calendário (Admin)
  const [savingColabId, setSavingColabId] = useState<string | null>(null);
  const [deletingPeriodId, setDeletingPeriodId] = useState<string | null>(null);
  const [busyCellKeys, setBusyCellKeys] = useState<Set<string>>(() => new Set());
  const [draggingRest, setDraggingRest] = useState<{
    collaboratorNumber: string;
    collaboratorName: string;
    fromDate: string;
    weekMonday: string;
  } | null>(null);
  const [pickedRest, setPickedRest] = useState<{
    collaboratorNumber: string;
    collaboratorName: string;
    fromDate: string;
    weekMonday: string;
  } | null>(null);
  const [dragOverCellKey, setDragOverCellKey] = useState<string | null>(null);

  // Controlo de duplo toque em ecrãs táteis, proteção contra duplo disparo e fila sequencial
  const lastTouchTapRef = useRef<{ key: string; ts: number } | null>(null);
  const lastToggleRef = useRef<{ key: string; ts: number } | null>(null);
  const toggleQueueRef = useRef<Promise<void>>(Promise.resolve());

  // Modais de marcação, edição e pré-visualização (apenas Administrador)
  const [bookingState, setBookingState] = useState<{
    mode: 'admin' | 'edit' | 'preview';
    phase: VacationPhaseNumber;
    collaboratorNumber: string;
    editingPeriodId?: string;
  } | null>(null);

  useEffect(() => {
    if (!canViewPeriodsSummary && subView === 'resumo') {
      setSubView('mapa');
    }
  }, [canViewPeriodsSummary, subView]);

  useEffect(() => {
    setPickedRest(null);
    setDraggingRest(null);
    setDragOverCellKey(null);
  }, [subView]);

  useEffect(() => {
    if (!pickedRest) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPickedRest(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [pickedRest]);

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

  // Turnos específicos do mês selecionado no Mapa Mensal 2027 (respeita trocas temporárias mensais, ex: Fevereiro)
  const monthMorningColabs = useMemo(() => {
    if (!overview) return [];
    if (shiftFilter === 'TARDE') return [];
    return overview.collaborators
      .filter(c => getEffectiveShiftForMonth(c, selectedMonth) === 'MANHA')
      .sort((a, b) => a.name.localeCompare(b.name, 'pt'));
  }, [overview, selectedMonth, shiftFilter]);

  const monthAfternoonColabs = useMemo(() => {
    if (!overview) return [];
    if (shiftFilter === 'MANHA') return [];
    return overview.collaborators
      .filter(c => getEffectiveShiftForMonth(c, selectedMonth) === 'TARDE')
      .sort((a, b) => a.name.localeCompare(b.name, 'pt'));
  }, [overview, selectedMonth, shiftFilter]);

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
        isOutsideWindow:
          iso < VACATION_ALLOWED_MIN_DATE || iso > VACATION_ALLOWED_MAX_DATE,
      });
    }
    return days;
  }, [overview, selectedMonth, holidayMap]);

  const getSameShiftBlocker = (
    colab: VacationCollaboratorSummary,
    dateIso: string
  ): string | null => {
    if (!overview) return null;
    const colabEffectiveShift = getEffectiveShiftForDate(colab, dateIso);
    for (const other of overview.collaborators) {
      if (getEffectiveShiftForDate(other, dateIso) !== colabEffectiveShift) continue;
      if (other.mecanographicNumber === colab.mecanographicNumber) continue;
      const blockingPeriod = other.periods.find(
        p =>
          (p.vacationDates && p.vacationDates.includes(dateIso)) ||
          (dateIso >= p.startDate && dateIso <= p.endDate)
      );
      if (blockingPeriod) {
        return other.name;
      }
    }
    return null;
  };

  const handleToggleDay = (colab: VacationCollaboratorSummary, dateIso: string) => {
    if (!isAdmin) return;
    const cellKey = `${colab.mecanographicNumber}:${dateIso}`;
    const now = Date.now();
    if (
      lastToggleRef.current &&
      lastToggleRef.current.key === cellKey &&
      now - lastToggleRef.current.ts < 350
    ) {
      return;
    }

    lastToggleRef.current = { key: cellKey, ts: now };
    setBusyCellKeys(prev => {
      const next = new Set(prev);
      next.add(cellKey);
      return next;
    });
    setFeedback(null);

    toggleQueueRef.current = toggleQueueRef.current
      .catch(() => {})
      .then(async () => {
        try {
          const res = await api.toggleCollaboratorVacationDay({
            collaboratorNumber: colab.mecanographicNumber,
            date: dateIso,
          });
          setOverview(res.overview);
          setFeedback({
            success: true,
            text:
              res.action === 'ADD'
                ? `Férias marcadas: ${colab.name} · ${formatDatePt(dateIso)}.`
                : `Dia de férias removido: ${colab.name} · ${formatDatePt(dateIso)}.`,
          });
        } catch (err: any) {
          setFeedback({
            success: false,
            text: err.message || 'Não foi possível atualizar o dia de férias.',
          });
        } finally {
          setBusyCellKeys(prev => {
            if (!prev.has(cellKey)) return prev;
            const next = new Set(prev);
            next.delete(cellKey);
            return next;
          });
        }
      });
  };

  const handleCellTouchEnd = (
    e: React.TouchEvent,
    colab: VacationCollaboratorSummary,
    dateIso: string
  ) => {
    if (!isAdmin) return;
    const key = `${colab.mecanographicNumber}:${dateIso}`;
    const now = Date.now();
    if (
      lastTouchTapRef.current &&
      lastTouchTapRef.current.key === key &&
      now - lastTouchTapRef.current.ts < 380
    ) {
      e.preventDefault();
      lastTouchTapRef.current = null;
      handleToggleDay(colab, dateIso);
    } else {
      lastTouchTapRef.current = { key, ts: now };
    }
  };

  const handleMoveRestDay = (
    colab: VacationCollaboratorSummary,
    fromDate: string,
    toDate: string
  ) => {
    if (!isAdmin || fromDate === toDate) return;
    const fromKey = `${colab.mecanographicNumber}:${fromDate}`;
    const toKey = `${colab.mecanographicNumber}:${toDate}`;

    setDraggingRest(null);
    setPickedRest(null);
    setDragOverCellKey(null);
    setBusyCellKeys(prev => {
      const next = new Set(prev);
      next.add(fromKey);
      next.add(toKey);
      return next;
    });
    setFeedback(null);

    toggleQueueRef.current = toggleQueueRef.current
      .catch(() => {})
      .then(async () => {
        try {
          const res = await api.moveCollaboratorRestDay({
            collaboratorNumber: colab.mecanographicNumber,
            fromDate,
            toDate,
          });
          setOverview(res.overview);
          setFeedback({
            success: true,
            text: res.isNowMoved
              ? `Folga alterada: ${colab.name} · ${formatDatePt(fromDate)} → ${formatDatePt(toDate)} (assinalada a vermelho).`
              : `Folga reposta no dia original: ${colab.name} · ${formatDatePt(toDate)}.`,
          });
        } catch (err: any) {
          setFeedback({
            success: false,
            text: err.message || 'Não foi possível mover a folga para o dia selecionado.',
          });
        } finally {
          setBusyCellKeys(prev => {
            if (!prev.has(fromKey) && !prev.has(toKey)) return prev;
            const next = new Set(prev);
            next.delete(fromKey);
            next.delete(toKey);
            return next;
          });
        }
      });
  };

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

  const handleOpenAdminBooking = (colab: VacationCollaboratorSummary, phase?: VacationPhaseNumber) => {
    if (!isAdmin) return;
    setBookingState({
      mode: 'admin',
      phase: phase || getNextAvailablePhaseFor(colab),
      collaboratorNumber: colab.mecanographicNumber,
    });
  };

  const handleOpenAdminEditPeriod = (
    colab: VacationCollaboratorSummary,
    period?: VacationPeriod
  ) => {
    if (!isAdmin) return;
    const mm = String(selectedMonth).padStart(2, '0');
    const monthPrefix = `${overview?.year || 2027}-${mm}-`;
    const targetPeriod =
      period ||
      colab.periods.find(p => p.vacationDates.some(d => d.startsWith(monthPrefix))) ||
      colab.periods[0];
    if (!targetPeriod) return;
    setBookingState({
      mode: 'edit',
      phase: targetPeriod.phase,
      collaboratorNumber: colab.mecanographicNumber,
      editingPeriodId: targetPeriod.id,
    });
  };

  const handleOpenPreviewPopup = () => {
    if (!isAdmin || !overview || overview.collaborators.length === 0) return;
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
  const activeEditingPeriod =
    bookingState?.mode === 'edit' && bookingState.editingPeriodId && activeModalColab
      ? activeModalColab.periods.find(p => p.id === bookingState.editingPeriodId) || null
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
          const movedRestSet = new Set(c.movedRestDays2027 || []);
          const vacDateToPeriod = new Map<string, (typeof c.periods)[number]>();
          for (const p of c.periods) {
            for (const vd of p.vacationDates) {
              vacDateToPeriod.set(vd, p);
            }
          }
          const carryOverDateToPeriod = new Map<
            string,
            NonNullable<typeof c.carryOverPeriods>[number]
          >();
          for (const cp of c.carryOverPeriods || []) {
            for (const cd of cp.vacationDates) {
              carryOverDateToPeriod.set(cd, cp);
            }
          }
          const isMe = c.mecanographicNumber === currentUser.mecanographicNumber;
          const activeMoveSource = draggingRest || pickedRest;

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
                  {isAdmin && (
                    <div className="flex items-center gap-0.5 shrink-0">
                      {c.periods.length > 0 && (
                        <button
                          type="button"
                          onClick={() => handleOpenAdminEditPeriod(c)}
                          title={`Editar períodos de férias de ${c.name}`}
                          className="p-1 rounded-md text-on-surface-muted hover:text-primary hover:bg-surface-container cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {c.remainingDays > 0 && c.periods.length < 3 && (
                        <button
                          type="button"
                          onClick={() => handleOpenAdminBooking(c)}
                          title={`Marcar férias para ${c.name}`}
                          className="p-1 rounded-md text-primary hover:bg-surface-container cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </td>

              {monthDays.map(d => {
                const vacPeriod = vacDateToPeriod.get(d.iso);
                const carryOverPeriod = carryOverDateToPeriod.get(d.iso);
                const isRest = restSet.has(d.iso);
                const isMovedRest = isRest && movedRestSet.has(d.iso);
                const cellKey = `${c.mecanographicNumber}:${d.iso}`;
                const isCellBusy = busyCellKeys.has(cellKey);
                const blockedByOther =
                  !vacPeriod &&
                  !carryOverPeriod &&
                  !d.holidayName &&
                  !d.isEasterBlocked &&
                  !isRest &&
                  !d.isOutsideWindow
                    ? getSameShiftBlocker(c, d.iso)
                    : null;

                const canDragRest =
                  isAdmin &&
                  isRest &&
                  !d.holidayName &&
                  !vacPeriod &&
                  !carryOverPeriod &&
                  d.iso >= REST_CYCLE_ANCHOR_MONDAY;

                const isBeingMovedSource =
                  !!activeMoveSource &&
                  activeMoveSource.collaboratorNumber === c.mecanographicNumber &&
                  activeMoveSource.fromDate === d.iso;

                const isValidDropTarget =
                  isAdmin &&
                  !!activeMoveSource &&
                  activeMoveSource.collaboratorNumber === c.mecanographicNumber &&
                  activeMoveSource.fromDate !== d.iso &&
                  getMondayOfIsoWeek(d.iso) === activeMoveSource.weekMonday &&
                  !isRest &&
                  !d.holidayName &&
                  !vacPeriod &&
                  !carryOverPeriod &&
                  d.iso >= REST_CYCLE_ANCHOR_MONDAY;

                const isDragOverTarget = isValidDropTarget && dragOverCellKey === cellKey;

                let cellClass = 'bg-surface-card text-transparent';
                let cellCode = '';
                let cellTitle = `${c.name} · ${formatDatePt(d.iso)} — Dia de trabalho${isAdmin ? ' (duplo clique para marcar férias)' : ''}`;
                let isInteractiveHighlight = false;

                if (vacPeriod) {
                  cellClass = 'bg-success text-white font-bold';
                  cellCode = 'F';
                  cellTitle = `${c.name} · ${formatDatePt(d.iso)} — FÉRIAS (${formatDateShort(vacPeriod.startDate)} a ${formatDateShort(vacPeriod.endDate)}, ${vacPeriod.daysCount} dias)${isAdmin ? ' — Duplo clique para apagar' : ''}`;
                  isInteractiveHighlight = true;
                } else if (carryOverPeriod) {
                  cellClass = 'bg-blue-600 dark:bg-blue-500 text-white font-bold';
                  cellCode = 'FA';
                  cellTitle = `${c.name} · ${formatDatePt(d.iso)} — FÉRIAS ANO ANTERIOR (${formatDateShort(carryOverPeriod.startDate)} a ${formatDateShort(carryOverPeriod.endDate)}, ${carryOverPeriod.daysCount} dias úteis · não entra nas contas de ${overview.year})`;
                  isInteractiveHighlight = false;
                } else if (d.holidayName) {
                  cellClass = 'bg-amber-tint text-amber-ink font-bold';
                  cellCode = 'FR';
                  cellTitle = `${formatDatePt(d.iso)} — Feriado Oficial: ${d.holidayName}${isRest ? ' (também coincide com folga)' : ''}`;
                } else if (isRest) {
                  if (isMovedRest) {
                    cellClass = 'bg-red-600 dark:bg-red-500 text-white font-bold';
                    cellCode = 'FL';
                    cellTitle = `${c.name} · ${formatDatePt(d.iso)} — Folga Alterada (fora do dia original)${d.isEasterBlocked ? ' · Semana da Páscoa' : ''}${isAdmin ? ' · Arraste ou clique para mover na mesma semana' : ''}`;
                  } else {
                    cellClass = d.isEasterBlocked
                      ? 'bg-danger-tint text-danger-ink font-bold'
                      : 'bg-surface-container text-on-surface-muted font-semibold';
                    cellCode = 'FL';
                    cellTitle = `${c.name} · ${formatDatePt(d.iso)} — Folga (ciclo 6 semanas)${d.isEasterBlocked ? ' · Semana da Páscoa' : ''}${isAdmin ? ' · Arraste ou clique para mover na mesma semana' : ''}`;
                  }
                } else if (d.isEasterBlocked) {
                  cellClass = 'bg-danger-tint text-danger-ink font-bold';
                  cellCode = 'P';
                  cellTitle = `${formatDatePt(d.iso)} — Semana da Páscoa 2027${isAdmin ? ' (duplo clique para marcar férias)' : ' (Marcação Bloqueada)'}`;
                  isInteractiveHighlight = isAdmin;
                } else if (d.isOutsideWindow) {
                  cellClass = 'bg-surface-container/50 text-on-surface-subtle/40';
                  cellCode = '·';
                  cellTitle = `${formatDatePt(d.iso)} — ${isAdmin ? 'Duplo clique para marcar férias' : 'Fora do período permitido (16/02/2027 a 21/11/2027)'}`;
                  isInteractiveHighlight = isAdmin;
                } else if (blockedByOther) {
                  cellClass = 'bg-surface-container/60 text-on-surface-subtle/70';
                  cellCode = '×';
                  cellTitle = `${formatDatePt(d.iso)} — ${blockedByOther} tem férias no ${getEffectiveShiftForDate(c, d.iso) === 'MANHA' ? 'Turno da Manhã' : 'Turno da Tarde'}${isAdmin ? ' (duplo clique para marcar férias)' : ''}`;
                  isInteractiveHighlight = isAdmin;
                } else {
                  isInteractiveHighlight = true;
                }

                if (isValidDropTarget && activeMoveSource) {
                  cellTitle = `Largar ou clicar para mover a folga de ${formatDateShort(activeMoveSource.fromDate)} para ${formatDatePt(d.iso)}`;
                }

                const hoverClass = isValidDropTarget
                  ? isDragOverTarget
                    ? 'ring-2 ring-primary bg-primary/25 text-primary scale-105 cursor-pointer'
                    : 'ring-1 ring-primary/70 border border-dashed border-primary/80 bg-primary/10 hover:bg-primary/20 cursor-pointer'
                  : canDragRest
                  ? `cursor-grab active:cursor-grabbing hover:brightness-95 dark:hover:brightness-110 hover:ring-1 hover:ring-primary/60 ${
                      isBeingMovedSource
                        ? 'ring-2 ring-primary ring-offset-1 ring-offset-surface-card opacity-80'
                        : ''
                    }`
                  : isAdmin && isInteractiveHighlight
                  ? vacPeriod
                    ? 'hover:brightness-110 cursor-pointer'
                    : 'hover:bg-primary/15 hover:text-primary hover:ring-1 hover:ring-primary/40 cursor-pointer'
                  : isAdmin
                  ? 'cursor-not-allowed'
                  : '';

                return (
                  <td
                    key={d.iso}
                    title={cellTitle}
                    onDragOver={
                      isValidDropTarget
                        ? e => {
                            e.preventDefault();
                            e.dataTransfer.dropEffect = 'move';
                            if (dragOverCellKey !== cellKey) {
                              setDragOverCellKey(cellKey);
                            }
                          }
                        : undefined
                    }
                    onDragLeave={
                      isValidDropTarget
                        ? () => {
                            if (dragOverCellKey === cellKey) {
                              setDragOverCellKey(null);
                            }
                          }
                        : undefined
                    }
                    onDrop={
                      isValidDropTarget
                        ? e => {
                            e.preventDefault();
                            let src: { collaboratorNumber: string; fromDate: string } | null =
                              draggingRest;
                            if (!src) {
                              try {
                                const raw = e.dataTransfer.getData('text/plain');
                                if (raw) {
                                  const parsed = JSON.parse(raw);
                                  if (parsed?.collaboratorNumber && parsed?.fromDate) {
                                    src = parsed;
                                  }
                                }
                              } catch {
                                // ignore invalid transfer data
                              }
                            }
                            setDraggingRest(null);
                            setDragOverCellKey(null);
                            if (
                              src &&
                              src.collaboratorNumber === c.mecanographicNumber &&
                              src.fromDate !== d.iso
                            ) {
                              handleMoveRestDay(c, src.fromDate, d.iso);
                            }
                          }
                        : undefined
                    }
                    className={`p-0.5 text-center border-r border-line-subtle/60 select-none ${
                      d.isWeekend &&
                      !vacPeriod &&
                      !carryOverPeriod &&
                      !d.holidayName &&
                      !d.isEasterBlocked &&
                      !isRest &&
                      !d.isOutsideWindow
                        ? 'bg-surface-container/30'
                        : ''
                    }`}
                  >
                    {isAdmin ? (
                      <button
                        type="button"
                        draggable={canDragRest && !isCellBusy}
                        onDragStart={
                          canDragRest
                            ? e => {
                                e.dataTransfer.effectAllowed = 'move';
                                e.dataTransfer.setData(
                                  'text/plain',
                                  JSON.stringify({
                                    collaboratorNumber: c.mecanographicNumber,
                                    fromDate: d.iso,
                                  })
                                );
                                setPickedRest(null);
                                setDraggingRest({
                                  collaboratorNumber: c.mecanographicNumber,
                                  collaboratorName: c.name,
                                  fromDate: d.iso,
                                  weekMonday: getMondayOfIsoWeek(d.iso),
                                });
                              }
                            : undefined
                        }
                        onDragEnd={
                          canDragRest
                            ? () => {
                                setDraggingRest(null);
                                setDragOverCellKey(null);
                              }
                            : undefined
                        }
                        onClick={
                          canDragRest
                            ? () => {
                                if (isCellBusy) return;
                                setPickedRest(prev =>
                                  prev &&
                                  prev.collaboratorNumber === c.mecanographicNumber &&
                                  prev.fromDate === d.iso
                                    ? null
                                    : {
                                        collaboratorNumber: c.mecanographicNumber,
                                        collaboratorName: c.name,
                                        fromDate: d.iso,
                                        weekMonday: getMondayOfIsoWeek(d.iso),
                                      }
                                );
                              }
                            : isValidDropTarget && pickedRest
                            ? e => {
                                e.stopPropagation();
                                handleMoveRestDay(c, pickedRest.fromDate, d.iso);
                              }
                            : undefined
                        }
                        onDoubleClick={() => {
                          if (canDragRest || pickedRest) return;
                          handleToggleDay(c, d.iso);
                        }}
                        onTouchEnd={e => {
                          if (canDragRest || pickedRest) return;
                          handleCellTouchEnd(e, c, d.iso);
                        }}
                        disabled={isCellBusy}
                        aria-label={cellTitle}
                        className={`w-full h-7 min-w-[24px] rounded-[5px] flex items-center justify-center text-[10px] font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/60 transition-all ${cellClass} ${hoverClass} ${
                          isCellBusy ? 'opacity-50 animate-pulse' : ''
                        }`}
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
      {/* 1. Cabeçalho Principal e Ações */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-line">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Palmtree className="w-5 h-5 text-primary shrink-0" />
            <h1 className="text-xl sm:text-2xl font-bold text-on-surface tracking-tight">
              Férias {overview.year}
            </h1>
          </div>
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

        {isAdmin && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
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
          </div>
        )}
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
                  ? 'Quinzena (16/02 a 15/11/2027) · Mín. 10, Máx. 11 dias úteis.'
                  : p.phase === 2
                  ? 'Quinzena (a partir de 16/02/2027) · Mín. 7, Máx. 11 dias úteis.'
                  : 'Período livre (16/02 a 21/11/2027) para marcar os restantes dias em falta.'}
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

      {/* 3. Cartão Pessoal do Colaborador Efetivo (só consulta; marcação via pop-up automático) */}
      {!isAdmin && currentUser.role !== 'ADMIN_2' && (
        overview.currentUserSummary ? (
          <div className="bg-surface-card rounded-xl border border-line p-4 space-y-1.5">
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
            {(overview.currentUserSummary.carryOverPeriods || []).length > 0 && (
              <div className="text-xs text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-lg px-3 py-1.5 font-medium">
                Férias por gozar do ano anterior (não descontam nos {overview.currentUserSummary.entitledDays} dias de {overview.year}):{' '}
                <span className="font-mono tabular-nums font-semibold">
                  {overview.currentUserSummary.carryOverPeriods
                    .map(cp => `${formatDateShort(cp.startDate)} a ${formatDateShort(cp.endDate)} (${cp.daysCount}d úteis)`)
                    .join(' · ')}
                </span>
              </div>
            )}
            <div className="text-xs text-on-surface-subtle pt-0.5 flex items-center gap-1.5">
              <Info className="w-3.5 h-3.5 shrink-0" />
              <span>
                {overview.canBookNow
                  ? `A ${overview.activePhase?.label} encontra-se aberta. A marcação é feita exclusivamente através do pop-up diário que surge no primeiro acesso do dia.`
                  : overview.canBookReason ||
                    'A marcação de férias é feita exclusivamente através do pop-up automático de cada fase.'}
              </span>
            </div>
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
          {canViewPeriodsSummary && (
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
          )}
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
                  <span>Férias {overview.year}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-5 h-5 rounded-[4px] bg-blue-600 dark:bg-blue-500 text-white font-mono font-bold text-[9px] inline-flex items-center justify-center">
                    FA
                  </span>
                  <span>Férias Ano Anterior</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-5 h-5 rounded-[4px] bg-surface-container border border-line text-on-surface-muted font-mono font-semibold text-[10px] inline-flex items-center justify-center">
                    FL
                  </span>
                  <span>Folga (Ciclo 6 sem.)</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-5 h-5 rounded-[4px] bg-red-600 dark:bg-red-500 text-white font-mono font-bold text-[10px] inline-flex items-center justify-center">
                    FL
                  </span>
                  <span>Folga Alterada</span>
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
                  <span>Ocupado no turno</span>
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

          {/* Barra contextual ao selecionar uma folga para mover (suporte clique/toque) */}
          {isAdmin && pickedRest && (
            <div className="px-4 py-2.5 bg-primary/10 border-b border-primary/30 text-xs text-on-surface flex flex-wrap items-center justify-between gap-2">
              <span>
                A mover folga de <strong>{pickedRest.collaboratorName}</strong> (
                <span className="font-mono font-semibold">{formatDatePt(pickedRest.fromDate)}</span>) — selecione outro dia assinalado na mesma semana (Segunda a Domingo).
              </span>
              <button
                type="button"
                onClick={() => setPickedRest(null)}
                className="px-2.5 py-1 rounded-md border border-line bg-surface-card hover:bg-surface-container text-[11px] font-semibold text-on-surface cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          )}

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
                {renderMonthShiftRows('Turno da Manhã', Sun, monthMorningColabs)}
                {renderMonthShiftRows('Turno da Tarde', Moon, monthAfternoonColabs)}
              </tbody>
            </table>
          </div>

          {/* Rodapé com feriados e notas do mês selecionado */}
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
                  Ciclo de folgas de 2027 visível a partir de 04/01/2027.
                </span>
              )}
              {selectedMonth === 2 && (
                <>
                  <span className="text-amber-ink font-semibold">
                    1.ª quinzena de Fevereiro (01/02 a 15/02/2027) indisponível para férias.
                  </span>
                  <span className="text-on-surface-subtle">
                    Troca temporária em Fevereiro: Gilberto Lopes (Tarde) e Gabryel Alves (Manhã).
                  </span>
                </>
              )}
              {selectedMonth === 3 && (
                <span className="text-danger-ink font-semibold">
                  Semana da Páscoa bloqueada: 22/03 a 28/03/2027.
                </span>
              )}
            </div>
            {isAdmin && (
              <span className="text-[11px] text-primary font-medium">
                Duplo clique num dia útil para adicionar/apagar férias · Arraste (ou clique) numa folga FL para a mover para outro dia da mesma semana (fica a vermelho fora do dia original).
              </span>
            )}
          </div>
        </div>
      )}

      {/* ==================== VISTA 2: PERÍODOS & DIREITOS ==================== */}
      {subView === 'resumo' && canViewPeriodsSummary && (
        <div className="bg-surface-card rounded-xl border border-line overflow-hidden">
          <div className="p-4 border-b border-line flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-on-surface">
                Colaboradores Efetivos — Direitos e Períodos Marcados ({overview.year})
              </h2>
              <p className="text-xs text-on-surface-muted">
                {isAdmin
                  ? 'Pode ajustar o direito de férias de cada colaborador (ex: 22 base + até 2 dias extras), marcar, editar ou remover marcações.'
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
                  <th className="py-2.5 px-3.5">Períodos Marcados</th>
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
                            <div className="space-y-1">
                              {c.periods.length === 0 ? (
                                <span className="text-on-surface-subtle italic">Sem férias {overview.year} marcadas</span>
                              ) : (
                                c.periods.map(p => (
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
                                    {isAdmin && (
                                      <div className="flex items-center gap-0.5 shrink-0">
                                        <button
                                          type="button"
                                          onClick={() => handleOpenAdminEditPeriod(c, p)}
                                          title="Editar período de férias"
                                          className="p-1 rounded text-on-surface-muted hover:text-primary hover:bg-surface-container cursor-pointer"
                                        >
                                          <Pencil className="w-3.5 h-3.5" />
                                        </button>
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
                                          className="p-1 rounded text-danger-ink hover:bg-danger-tint cursor-pointer disabled:opacity-50"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                ))
                              )}
                              {(c.carryOverPeriods || []).map(cp => (
                                <div
                                  key={cp.id}
                                  className="flex items-center justify-between gap-2 text-[11px] bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-lg px-2.5 py-1 text-blue-800 dark:text-blue-200"
                                >
                                  <div className="min-w-0">
                                    <span className="font-bold">Ano Anterior:</span>{' '}
                                    <span className="font-mono tabular-nums">
                                      {formatDatePt(cp.startDate)} a {formatDatePt(cp.endDate)}
                                    </span>{' '}
                                    <span className="font-mono tabular-nums font-semibold">
                                      ({cp.daysCount}d úteis)
                                    </span>
                                    <span className="opacity-80 ml-1.5">· não conta em {overview.year}</span>
                                  </div>
                                </div>
                              ))}
                            </div>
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
                              ) : c.remainingDays > 0 ? (
                                <span className="text-[11px] font-medium text-primary">
                                  Restam {c.remainingDays}d (mapa)
                                </span>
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
                Disponibilidade por Quinzena (16/02 a 15/11/2027)
              </h2>
              <p className="text-xs text-on-surface-muted">
                Apenas 1 colaborador do Turno da Manhã e 1 do Turno da Tarde podem gozar férias em simultâneo. A 1.ª quinzena de Fevereiro (01/02 a 15/02) não está disponível.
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
                    const getPeriodShiftForQuinzena = (p: VacationPeriod) => {
                      const colab = overview.collaborators.find(
                        c => c.mecanographicNumber === p.mecanographicNumber
                      );
                      return colab ? getEffectiveShiftForMonth(colab, q.month) : p.shift;
                    };
                    const morningOccupants = overview.periods.filter(
                      p => getPeriodShiftForQuinzena(p) === 'MANHA' && doesPeriodOccupyQuinzena(p, q)
                    );
                    const afternoonOccupants = overview.periods.filter(
                      p => getPeriodShiftForQuinzena(p) === 'TARDE' && doesPeriodOccupyQuinzena(p, q)
                    );
                    const getSpilloverStart = (shift: 'MANHA' | 'TARDE') => {
                      let latestEnd = '';
                      for (const p of overview.periods) {
                        if (
                          getPeriodShiftForQuinzena(p) === shift &&
                          !doesPeriodOccupyQuinzena(p, q) &&
                          p.startDate < q.startDate &&
                          p.endDate >= q.startDate
                        ) {
                          if (!latestEnd || p.endDate > latestEnd) latestEnd = p.endDate;
                        }
                      }
                      if (!latestEnd) return null;
                      const next = addDaysIso(latestEnd, 1);
                      return next <= q.endDate ? next : null;
                    };
                    const morningSpillStart =
                      morningOccupants.length === 0 ? getSpilloverStart('MANHA') : null;
                    const afternoonSpillStart =
                      afternoonOccupants.length === 0 ? getSpilloverStart('TARDE') : null;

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
                            <span className="text-success-ink font-medium">
                              {morningSpillStart
                                ? `Livre (a partir de ${formatDateShort(morningSpillStart)})`
                                : 'Livre'}
                            </span>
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
                            <span className="text-success-ink font-medium">
                              {afternoonSpillStart
                                ? `Livre (a partir de ${formatDateShort(afternoonSpillStart)})`
                                : 'Livre'}
                            </span>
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

      {/* Modal de Marcação / Edição / Pré-visualização (apenas Administrador) */}
      {isAdmin && bookingState && activeModalColab && activeModalPhase && (
        <VacationBookingModal
          overview={overview}
          phase={activeModalPhase}
          collaborator={activeModalColab}
          editingPeriod={activeEditingPeriod}
          isPreview={bookingState.mode === 'preview'}
          isAdminBooking={bookingState.mode === 'admin' || bookingState.mode === 'edit'}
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
          onChangeAdminPhase={
            bookingState.mode === 'admin' || bookingState.mode === 'edit'
              ? nextPhase => setBookingState(prev => (prev ? { ...prev, phase: nextPhase } : null))
              : undefined
          }
          onSelectEditingPeriod={
            bookingState.mode === 'edit'
              ? period =>
                  setBookingState(prev =>
                    prev
                      ? { ...prev, phase: period.phase, editingPeriodId: period.id }
                      : null
                  )
              : undefined
          }
          onBooked={nextOverview => {
            const wasEditing = bookingState.mode === 'edit';
            setOverview(nextOverview);
            setBookingState(null);
            setFeedback({
              success: true,
              text: wasEditing
                ? `Período de férias de ${activeModalColab.name} atualizado com sucesso!`
                : `Período de férias de ${activeModalColab.name} registado com sucesso!`,
            });
          }}
          onDeleted={(nextOverview, deletedPeriod) => {
            setOverview(nextOverview);
            setBookingState(null);
            setFeedback({
              success: true,
              text: `Período removido: ${activeModalColab.name} (${formatDateShort(deletedPeriod.startDate)}–${formatDateShort(deletedPeriod.endDate)}).`,
            });
          }}
          onClose={() => setBookingState(null)}
        />
      )}
    </div>
  );
};
