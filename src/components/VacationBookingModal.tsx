import React, { useState, useMemo, useEffect } from 'react';
import {
  VacationCollaboratorSummary,
  VacationOverviewResponse,
  VacationPhaseConfig,
  VacationPhaseNumber,
} from '../types/index.ts';
import { api } from '../services/api.ts';
import {
  X,
  Calendar,
  AlertCircle,
  CheckCircle2,
  Sun,
  ShieldAlert,
  Eye,
  Clock,
  Info,
} from 'lucide-react';

interface VacationBookingModalProps {
  overview: VacationOverviewResponse;
  phase: VacationPhaseConfig;
  collaborator: VacationCollaboratorSummary;
  isPreview?: boolean;
  isAdminBooking?: boolean;
  onChangePreviewPhase?: (phase: VacationPhaseNumber) => void;
  onChangePreviewCollaborator?: (mecanographicNumber: string) => void;
  onBooked?: (nextOverview: VacationOverviewResponse) => void;
  onClose: () => void | Promise<void>;
  isClosing?: boolean;
}

const formatDatePt = (iso: string): string => {
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
};

const formatDateShort = (iso: string): string => {
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}`;
};

const addDaysIso = (iso: string, delta: number): string => {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().split('T')[0];
};

export const VacationBookingModal: React.FC<VacationBookingModalProps> = ({
  overview,
  phase,
  collaborator,
  isPreview = false,
  isAdminBooking = false,
  onChangePreviewPhase,
  onChangePreviewCollaborator,
  onBooked,
  onClose,
  isClosing = false,
}) => {
  const holidayMap = useMemo(
    () => new Map(overview.holidays.map(h => [h.date, h.name])),
    [overview.holidays]
  );

  const restDaySet = useMemo(() => new Set(collaborator.restDays2027), [collaborator.restDays2027]);

  // Calcular limites de dias para a fase atual
  const { minDays, maxDays, defaultDays } = useMemo(() => {
    const rem = Math.max(0, collaborator.remainingDays);
    if (phase.phase === 1) {
      return { minDays: 10, maxDays: Math.min(11, Math.max(10, rem)), defaultDays: 10 };
    }
    if (phase.phase === 2) {
      const minP2 = Math.min(7, Math.max(1, rem));
      const maxP2 = Math.min(11, Math.max(minP2, rem));
      return { minDays: minP2, maxDays: maxP2, defaultDays: Math.min(10, maxP2) };
    }
    // Fase 3: marcar todos os dias restantes
    const exact = Math.max(1, rem);
    return { minDays: exact, maxDays: exact, defaultDays: exact };
  }, [phase.phase, collaborator.remainingDays]);

  const [selectedQuinzenaId, setSelectedQuinzenaId] = useState<string>('');
  const [startDate, setStartDate] = useState<string>('2027-02-01');
  const [requestedDays, setRequestedDays] = useState<number>(defaultDays);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Períodos de colegas do MESMO turno
  const sameShiftPeriods = useMemo(
    () =>
      overview.periods.filter(
        p => p.shift === collaborator.shift && p.mecanographicNumber !== collaborator.mecanographicNumber
      ),
    [overview.periods, collaborator.shift, collaborator.mecanographicNumber]
  );

  // Avaliar disponibilidade de cada quinzena para este colaborador e turno
  const quinzenaOptions = useMemo(() => {
    return overview.quinzenas.map(q => {
      const shiftConflict = sameShiftPeriods.find(
        p => p.startDate <= q.endDate && p.endDate >= q.startDate
      );
      const ownConflict = collaborator.periods.find(
        p => p.startDate <= q.endDate && p.endDate >= q.startDate
      );
      const summerBlocked = q.isSummer && collaborator.hasSummerPeriod;
      const disabled =
        q.isEasterBlocked || Boolean(shiftConflict) || Boolean(ownConflict) || summerBlocked;

      let reason = '';
      if (q.isEasterBlocked) reason = 'Semana da Páscoa (bloqueada)';
      else if (summerBlocked) reason = 'Já tem 1 período no Verão (Jun–Set)';
      else if (ownConflict) reason = 'Já marcado por si';
      else if (shiftConflict) reason = `Ocupada (${shiftConflict.collaboratorName})`;

      return {
        ...q,
        disabled,
        reason,
        conflictName: shiftConflict?.collaboratorName,
      };
    });
  }, [overview.quinzenas, sameShiftPeriods, collaborator.periods, collaborator.hasSummerPeriod]);

  // Inicializar seleção ao mudar fase ou colaborador
  useEffect(() => {
    setSubmitError(null);
    setRequestedDays(defaultDays);
    if (phase.usesQuinzena) {
      const firstAvailable = quinzenaOptions.find(q => !q.disabled);
      if (firstAvailable) {
        setSelectedQuinzenaId(firstAvailable.id);
        setStartDate(firstAvailable.startDate);
      } else {
        setSelectedQuinzenaId('');
      }
    } else {
      setSelectedQuinzenaId('');
      // Para Fase 3, sugerir uma data livre (preferencialmente a partir de 15/02/2027)
      let candidate = '2027-02-15';
      for (let i = 0; i < 240; i++) {
        const d = addDaysIso('2027-02-15', i);
        if (d > '2027-11-10') break;
        const isEaster =
          d >= overview.easterBlockedRange.startDate && d <= overview.easterBlockedRange.endDate;
        const isSummer = d >= '2027-06-01' && d <= '2027-09-30';
        const hasShiftConflict = sameShiftPeriods.some(p => d >= p.startDate && d <= p.endDate);
        const hasOwnConflict = collaborator.periods.some(p => d >= p.startDate && d <= p.endDate);
        if (
          !isEaster &&
          !(isSummer && collaborator.hasSummerPeriod) &&
          !hasShiftConflict &&
          !hasOwnConflict &&
          !restDaySet.has(d) &&
          !holidayMap.has(d)
        ) {
          candidate = d;
          break;
        }
      }
      setStartDate(candidate);
    }
  }, [phase.phase, collaborator.mecanographicNumber]);

  const selectedQuinzena = useMemo(
    () => quinzenaOptions.find(q => q.id === selectedQuinzenaId) || null,
    [quinzenaOptions, selectedQuinzenaId]
  );

  // Pré-visualização em tempo real dos dias úteis contados vs folgas e feriados saltados
  const livePreview = useMemo(() => {
    if (!startDate || !/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
      return { valid: false, error: 'Selecione uma data de início válida.' };
    }
    if (requestedDays < 1) {
      return { valid: false, error: 'Indique pelo menos 1 dia de férias.' };
    }
    if (phase.phase === 1 && startDate > '2027-11-15') {
      return { valid: false, error: 'Na 1.ª Fase o início deve situar-se entre 01/02/2027 e 15/11/2027.' };
    }
    if (startDate < '2027-02-01' || startDate > '2027-11-21') {
      return { valid: false, error: 'O período deve situar-se entre 01/02/2027 e 21/11/2027.' };
    }

    const vacationDates: string[] = [];
    const skippedRest: string[] = [];
    const skippedHolidays: Array<{ date: string; name: string }> = [];
    let cursor = startDate;
    let steps = 0;

    while (vacationDates.length < requestedDays && steps < 55) {
      steps += 1;
      if (cursor > '2027-11-21') {
        return {
          valid: false,
          error: 'O período escolhido ultrapassa o limite de 21/11/2027. Escolha uma data mais cedo.',
        };
      }
      if (
        cursor >= overview.easterBlockedRange.startDate &&
        cursor <= overview.easterBlockedRange.endDate
      ) {
        return {
          valid: false,
          error: 'O período coincide com a Semana da Páscoa (22/03 a 28/03/2027), onde não é permitido marcar férias.',
        };
      }
      const hName = holidayMap.get(cursor);
      const isRest = restDaySet.has(cursor);
      if (hName) {
        if (vacationDates.length > 0) skippedHolidays.push({ date: cursor, name: hName });
        cursor = addDaysIso(cursor, 1);
        continue;
      }
      if (isRest) {
        if (vacationDates.length > 0) skippedRest.push(cursor);
        cursor = addDaysIso(cursor, 1);
        continue;
      }
      vacationDates.push(cursor);
      cursor = addDaysIso(cursor, 1);
    }

    if (vacationDates.length < requestedDays) {
      return { valid: false, error: 'Não foi possível calcular os dias solicitados.' };
    }

    const first = vacationDates[0];
    const last = vacationDates[vacationDates.length - 1];
    const touchesSummer = first <= '2027-09-30' && last >= '2027-06-01';

    if (touchesSummer && collaborator.hasSummerPeriod) {
      return {
        valid: false,
        error: 'Já tem 1 período marcado nos meses de verão (Junho a Setembro).',
      };
    }

    const ownConflict = collaborator.periods.find(p => p.startDate <= last && p.endDate >= first);
    if (ownConflict) {
      return {
        valid: false,
        error: `Sobreposição com o período já marcado (${formatDateShort(ownConflict.startDate)} a ${formatDateShort(ownConflict.endDate)}).`,
      };
    }

    const shiftConflict = sameShiftPeriods.find(p => p.startDate <= last && p.endDate >= first);
    if (shiftConflict) {
      const shiftLabel = collaborator.shift === 'MANHA' ? 'Turno da Manhã' : 'Turno da Tarde';
      return {
        valid: false,
        error: `Conflito no ${shiftLabel}: ${shiftConflict.collaboratorName} já tem férias marcadas de ${formatDateShort(shiftConflict.startDate)} a ${formatDateShort(shiftConflict.endDate)}.`,
      };
    }

    return {
      valid: true,
      first,
      last,
      vacationDates,
      skippedRest,
      skippedHolidays,
      touchesSummer,
    };
  }, [
    startDate,
    requestedDays,
    phase.phase,
    overview.easterBlockedRange,
    holidayMap,
    restDaySet,
    collaborator.hasSummerPeriod,
    collaborator.periods,
    collaborator.shift,
    sameShiftPeriods,
  ]);

  const handleSelectQuinzena = (qId: string) => {
    const q = quinzenaOptions.find(item => item.id === qId);
    if (!q || q.disabled) return;
    setSelectedQuinzenaId(q.id);
    setStartDate(q.startDate);
    setSubmitError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPreview) return;
    if (!livePreview.valid) {
      setSubmitError(livePreview.error || 'Verifique os dados da marcação.');
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await api.bookVacationPeriod({
        collaboratorNumber: isAdminBooking ? collaborator.mecanographicNumber : undefined,
        phase: phase.phase,
        quinzenaId: phase.usesQuinzena ? selectedQuinzenaId || undefined : undefined,
        startDate,
        requestedDays,
      });
      if (onBooked && res.overview) {
        onBooked(res.overview);
      }
    } catch (err: any) {
      setSubmitError(err.message || 'Erro ao registar período de férias.');
    } finally {
      setSubmitting(false);
    }
  };

  const dayOptions = useMemo(() => {
    const arr: number[] = [];
    for (let d = minDays; d <= maxDays; d++) arr.push(d);
    return arr;
  }, [minDays, maxDays]);

  const shiftLabel = collaborator.shift === 'MANHA' ? 'Turno da Manhã' : 'Turno da Tarde';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="vacation-modal-title"
    >
      <div className="bg-surface-card border border-line rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden my-auto flex flex-col max-h-[92vh]">
        {/* Cabeçalho */}
        <div className="px-5 py-4 bg-surface-container border-b border-line flex items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 text-xs text-on-surface-muted flex-wrap">
              <span className="font-bold text-primary">{phase.label} · Férias {overview.year}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {formatDatePt(phase.startDate)} a {formatDatePt(phase.endDate)}
              </span>
              {isPreview && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-amber-ink inline-flex items-center gap-1">
                    <Eye className="w-3.5 h-3.5" />
                    Modo Pré-visualização
                  </span>
                </>
              )}
            </div>
            <h2
              id="vacation-modal-title"
              className="text-base sm:text-lg font-bold text-on-surface tracking-tight"
            >
              {isAdminBooking
                ? `Marcar Férias — ${collaborator.name}`
                : `Escolha o seu Período de Férias (${phase.label})`}
            </h2>
            <p className="text-xs text-on-surface-muted leading-relaxed">
              {phase.description}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isClosing || submitting}
            className="p-1.5 rounded-lg text-on-surface-muted hover:text-on-surface hover:bg-surface-card border border-transparent hover:border-line transition-colors cursor-pointer shrink-0"
            title="Fechar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Controlos de Pré-visualização (apenas para Administrador em modo preview) */}
        {isPreview && onChangePreviewPhase && onChangePreviewCollaborator && (
          <div className="px-5 py-3 bg-amber-tint/60 border-b border-amber-border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-semibold text-amber-ink mr-1">Simular fase:</span>
              {([1, 2, 3] as VacationPhaseNumber[]).map(p => (
                <button
                  key={p}
                  type="button"
                  onClick={() => onChangePreviewPhase(p)}
                  className={`px-2.5 py-1 rounded-lg font-semibold transition-colors cursor-pointer ${
                    phase.phase === p
                      ? 'bg-primary text-on-primary'
                      : 'bg-surface-card text-on-surface-muted border border-line hover:text-on-surface'
                  }`}
                >
                  {p}.ª Fase
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <span className="font-semibold text-amber-ink shrink-0">Colaborador:</span>
              <select
                value={collaborator.mecanographicNumber}
                onChange={e => onChangePreviewCollaborator(e.target.value)}
                className="px-2.5 py-1 bg-surface-card border border-line rounded-lg text-xs font-semibold text-on-surface focus:outline-none focus:ring-2 focus:ring-primary/40"
              >
                {overview.collaborators.map(c => (
                  <option key={c.mecanographicNumber} value={c.mecanographicNumber}>
                    {c.name} ({c.shift === 'MANHA' ? 'Manhã' : 'Tarde'})
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {/* Corpo com scroll */}
        <form onSubmit={handleSubmit} className="overflow-y-auto p-5 space-y-5 flex-1">
          {/* Dados do Colaborador e Saldo */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs border-b border-line pb-4">
            <div>
              <div className="text-on-surface-subtle">Colaborador</div>
              <div className="font-bold text-on-surface mt-0.5 truncate">{collaborator.name}</div>
              <div className="text-[11px] text-on-surface-muted">{shiftLabel}</div>
            </div>
            <div>
              <div className="text-on-surface-subtle">Direito Anual</div>
              <div className="font-mono tabular-nums font-bold text-base text-on-surface mt-0.5">
                {collaborator.entitledDays} dias
              </div>
            </div>
            <div>
              <div className="text-on-surface-subtle">Já Marcados</div>
              <div className="font-mono tabular-nums font-bold text-base text-success-ink mt-0.5">
                {collaborator.bookedDays} dias
              </div>
            </div>
            <div>
              <div className="text-on-surface-subtle">Por Marcar</div>
              <div className="font-mono tabular-nums font-bold text-base text-primary mt-0.5">
                {collaborator.remainingDays} dias
              </div>
            </div>
          </div>

          {/* Aviso se sem dias restantes */}
          {collaborator.remainingDays <= 0 ? (
            <div className="p-4 rounded-xl bg-success-tint border border-success-border text-xs text-success-ink flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                Este colaborador já tem todos os <strong>{collaborator.entitledDays} dias</strong> de férias de {overview.year} marcados.
                {phase.phase === 3 && ' Na 3.ª Fase, este pop-up não aparece a quem já completou os seus dias.'}
              </span>
            </div>
          ) : (
            <>
              {/* Seleção de Quinzena (Fases 1 e 2) */}
              {phase.usesQuinzena && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-bold text-on-surface">
                      1. Escolha a Quinzena pretendida ({shiftLabel})
                    </label>
                    <span className="text-[11px] text-on-surface-muted">
                      {collaborator.hasSummerPeriod
                        ? 'Verão (Jun–Set) já utilizado'
                        : 'Máx. 1 período em Jun–Set'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-1">
                    {quinzenaOptions.map(q => {
                      const isSelected = selectedQuinzenaId === q.id;
                      return (
                        <button
                          key={q.id}
                          type="button"
                          disabled={q.disabled}
                          onClick={() => handleSelectQuinzena(q.id)}
                          className={`text-left px-3 py-2 rounded-xl border text-xs transition-colors flex flex-col gap-0.5 ${
                            isSelected
                              ? 'bg-primary/10 border-primary text-on-surface ring-1 ring-primary'
                              : q.disabled
                              ? 'bg-surface-container/50 border-line-subtle text-on-surface-subtle cursor-not-allowed opacity-70'
                              : 'bg-surface-card border-line text-on-surface hover:bg-surface-container cursor-pointer'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="font-semibold truncate">{q.label}</span>
                            {q.isSummer && !q.isEasterBlocked && (
                              <span className="text-[10px] font-semibold text-amber-ink inline-flex items-center gap-0.5 shrink-0">
                                <Sun className="w-3 h-3" />
                                Verão
                              </span>
                            )}
                          </div>
                          {q.disabled ? (
                            <span className="text-[11px] text-danger-ink truncate">
                              {q.reason}
                            </span>
                          ) : (
                            <span className="text-[11px] text-success-ink">
                              Disponível no {shiftLabel.toLowerCase()}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Data de início + Número de Dias Úteis */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-on-surface mb-1.5">
                    {phase.usesQuinzena
                      ? '2. Data de Início (dentro da quinzena)'
                      : '1. Data de Início do Período Livre'}
                  </label>
                  <input
                    type="date"
                    value={startDate}
                    min={selectedQuinzena ? selectedQuinzena.startDate : '2027-02-01'}
                    max={selectedQuinzena ? selectedQuinzena.endDate : '2027-11-21'}
                    onChange={e => {
                      setStartDate(e.target.value);
                      setSubmitError(null);
                    }}
                    className="w-full px-3 py-2 bg-surface-container border border-line rounded-xl text-xs font-mono tabular-nums font-semibold text-on-surface focus:bg-surface-card focus:outline-none focus:ring-2 focus:ring-primary/40"
                    required
                  />
                  <p className="text-[11px] text-on-surface-subtle mt-1">
                    Se o dia escolhido for folga ou feriado, a contagem inicia no primeiro dia útil seguinte.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-on-surface mb-1.5">
                    {phase.usesQuinzena
                      ? `3. Quantos dias de férias marcar? (${minDays} a ${maxDays} dias)`
                      : `2. Dias restantes a marcar`}
                  </label>
                  {dayOptions.length > 1 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {dayOptions.map(d => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => {
                            setRequestedDays(d);
                            setSubmitError(null);
                          }}
                          className={`min-w-[44px] py-2 px-3 rounded-xl border text-xs font-mono tabular-nums font-bold transition-colors cursor-pointer ${
                            requestedDays === d
                              ? 'bg-primary text-on-primary border-primary'
                              : 'bg-surface-container text-on-surface border-line hover:bg-surface-hover'
                          }`}
                        >
                          {d}d
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="px-3 py-2 bg-surface-container border border-line rounded-xl text-xs font-mono tabular-nums font-bold text-on-surface">
                      {requestedDays} {requestedDays === 1 ? 'dia útil restante' : 'dias úteis restantes'}
                    </div>
                  )}
                  <p className="text-[11px] text-on-surface-subtle mt-1">
                    Folgas e feriados oficiais de Portugal não consomem dias de férias.
                  </p>
                </div>
              </div>

              {/* Pré-visualização Calculada do Período */}
              <div
                className={`p-4 rounded-xl border text-xs space-y-2 ${
                  livePreview.valid
                    ? 'bg-surface-container border-line'
                    : 'bg-danger-tint border-danger-border text-danger-ink'
                }`}
              >
                {!livePreview.valid ? (
                  <div className="flex items-start gap-2 font-medium">
                    <ShieldAlert className="w-4 h-4 text-danger shrink-0 mt-0.5" />
                    <span>{livePreview.error}</span>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-bold text-on-surface">
                        <Calendar className="w-4 h-4 text-primary shrink-0" />
                        <span>
                          Período calculado:{' '}
                          <span className="font-mono tabular-nums">
                            {formatDatePt(livePreview.first!)} a {formatDatePt(livePreview.last!)}
                          </span>
                        </span>
                      </div>
                      <span className="font-mono tabular-nums font-bold text-success-ink">
                        {livePreview.vacationDates!.length} dias úteis de férias
                      </span>
                    </div>

                    <div className="text-[11px] text-on-surface-muted flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span>
                        Folgas saltadas no intervalo:{' '}
                        <strong className="font-mono tabular-nums text-on-surface">
                          {livePreview.skippedRest!.length}
                        </strong>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        Feriados saltados:{' '}
                        <strong className="font-mono tabular-nums text-on-surface">
                          {livePreview.skippedHolidays!.length > 0
                            ? livePreview.skippedHolidays!.map(h => `${formatDateShort(h.date)} (${h.name})`).join(', ')
                            : '0'}
                        </strong>
                      </span>
                      {livePreview.touchesSummer && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-amber-ink">
                            Conta como o seu período de Verão (Jun–Set)
                          </span>
                        </>
                      )}
                    </div>
                  </>
                )}
              </div>
            </>
          )}

          {submitError && (
            <div className="p-3 rounded-xl bg-danger-tint border border-danger-border text-xs text-danger-ink flex items-center gap-2 font-medium">
              <AlertCircle className="w-4 h-4 text-danger shrink-0" />
              <span>{submitError}</span>
            </div>
          )}

          {/* Nota do lembrete diário */}
          {!isAdminBooking && !isPreview && (
            <div className="flex items-start gap-2 text-[11px] text-on-surface-subtle">
              <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>
                Se fechar agora sem marcar, este aviso voltará a aparecer no primeiro acesso do dia seguinte até concluir a marcação da {phase.label}.
              </span>
            </div>
          )}

          {/* Rodapé de Ações */}
          <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2.5 pt-2 border-t border-line">
            <button
              type="button"
              onClick={onClose}
              disabled={isClosing || submitting}
              className="px-4 py-2 rounded-xl border border-line bg-surface-container hover:bg-surface-hover text-xs font-semibold text-on-surface transition-colors cursor-pointer disabled:opacity-50"
            >
              {isPreview
                ? 'Fechar Pré-visualização'
                : isAdminBooking
                ? 'Cancelar'
                : isClosing
                ? 'A fechar...'
                : 'Marcar Mais Tarde'}
            </button>

            {!isPreview && collaborator.remainingDays > 0 && (
              <button
                type="submit"
                disabled={submitting || !livePreview.valid}
                className="px-5 py-2 rounded-xl bg-primary hover:bg-primary-hover disabled:bg-surface-container disabled:text-on-surface-subtle text-on-primary text-xs font-bold transition-colors cursor-pointer disabled:cursor-not-allowed inline-flex items-center justify-center gap-2"
              >
                <Clock className="w-3.5 h-3.5" />
                <span>
                  {submitting
                    ? 'A confirmar marcação...'
                    : `Confirmar ${requestedDays} dias (${phase.label})`}
                </span>
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};
