import type {
  Collaborator,
  ContractType,
  VacationCarryOverPeriod,
  VacationHoliday,
  VacationPeriod,
  VacationPhaseConfig,
  VacationPhaseNumber,
  VacationQuinzena,
  VacationShift,
} from '../src/types/index.ts';

export const VACATION_YEAR = 2027;
export const DEFAULT_VACATION_ENTITLEMENT = 22;
export const MIN_VACATION_ENTITLEMENT = 15;
export const MAX_VACATION_ENTITLEMENT = 30;

// Janela permitida para férias em 2027 (1.ª quinzena de Fevereiro 01/02–15/02 indisponível)
export const VACATION_ALLOWED_MIN_DATE = '2027-02-16';
export const VACATION_ALLOWED_MAX_DATE = '2027-11-21';
export const VACATION_PHASE1_MAX_DATE = '2027-11-15';

// Verão: Junho a Setembro (máximo 1 período por colaborador)
export const SUMMER_START_DATE = '2027-06-01';
export const SUMMER_END_DATE = '2027-09-30';

// Páscoa 2027: Domingo de Páscoa = 28/03/2027 -> Semana da Páscoa bloqueada = 22/03/2027 a 28/03/2027
export const EASTER_BLOCKED_RANGE = {
  startDate: '2027-03-22',
  endDate: '2027-03-28',
  easterSunday: '2027-03-28',
  label: 'Semana da Páscoa 2027 (22/03 a 28/03) — Marcação Bloqueada',
};

// Ciclo de 6 semanas de folgas (sempre a andar para trás):
// 0: Sábado e Domingo
// 1: Quinta e Sexta
// 2: Quarta e Quinta
// 3: Terça e Quarta
// 4: Segunda e Terça
// 5: Segunda e Domingo
// ISO weekday: 1=Seg, 2=Ter, 3=Qua, 4=Qui, 5=Sex, 6=Sáb, 7=Dom
export const REST_CYCLE_SEQUENCE: ReadonlyArray<{
  index: number;
  label: string;
  shortLabel: string;
  isoWeekdays: readonly [number, number];
}> = [
  { index: 0, label: 'Sábado e Domingo', shortLabel: 'Sáb/Dom', isoWeekdays: [6, 7] },
  { index: 1, label: 'Quinta e Sexta', shortLabel: 'Qui/Sex', isoWeekdays: [4, 5] },
  { index: 2, label: 'Quarta e Quinta', shortLabel: 'Qua/Qui', isoWeekdays: [3, 4] },
  { index: 3, label: 'Terça e Quarta', shortLabel: 'Ter/Qua', isoWeekdays: [2, 3] },
  { index: 4, label: 'Segunda e Terça', shortLabel: 'Seg/Ter', isoWeekdays: [1, 2] },
  { index: 5, label: 'Segunda e Domingo', shortLabel: 'Seg/Dom', isoWeekdays: [1, 7] },
];

// Segunda-feira da primeira semana de referência (04/01/2027 a 10/01/2027)
export const REST_CYCLE_ANCHOR_MONDAY = '2027-01-04';

// Feriados oficiais nacionais de Portugal em 2027 (13 feriados)
export const PORTUGAL_HOLIDAYS_2027: ReadonlyArray<VacationHoliday> = [
  { date: '2027-01-01', name: 'Ano Novo' },
  { date: '2027-03-26', name: 'Sexta-Feira Santa' },
  { date: '2027-03-28', name: 'Domingo de Páscoa' },
  { date: '2027-04-25', name: 'Dia da Liberdade' },
  { date: '2027-05-01', name: 'Dia do Trabalhador' },
  { date: '2027-05-27', name: 'Corpo de Deus' },
  { date: '2027-06-10', name: 'Dia de Portugal, de Camões e das Comunidades Portuguesas' },
  { date: '2027-08-15', name: 'Assunção de Nossa Senhora' },
  { date: '2027-10-05', name: 'Implantação da República' },
  { date: '2027-11-01', name: 'Dia de Todos os Santos' },
  { date: '2027-12-01', name: 'Restauração da Independência' },
  { date: '2027-12-08', name: 'Imaculada Conceição' },
  { date: '2027-12-25', name: 'Dia de Natal' },
];

export const PORTUGAL_HOLIDAYS_2027_MAP: ReadonlyMap<string, string> = new Map(
  PORTUGAL_HOLIDAYS_2027.map(h => [h.date, h.name])
);

// Configuração das 3 fases de marcação
export const VACATION_PHASES_2027: ReadonlyArray<VacationPhaseConfig> = [
  {
    phase: 1,
    label: '1.ª Fase',
    startDate: '2026-12-14',
    endDate: '2026-12-24',
    minDays: 10,
    maxDays: 11,
    usesQuinzena: true,
    allowedStartMin: '2027-02-16',
    allowedEndMax: '2027-11-15',
    description:
      'Escolha uma quinzena entre 16/02/2027 e 15/11/2027 (1.ª quinzena de Fevereiro indisponível) e indique entre 10 e 11 dias úteis de férias (período obrigatório mínimo de 10 dias).',
  },
  {
    phase: 2,
    label: '2.ª Fase',
    startDate: '2026-12-28',
    endDate: '2027-01-03',
    minDays: 7,
    maxDays: 11,
    usesQuinzena: true,
    allowedStartMin: '2027-02-16',
    allowedEndMax: '2027-11-21',
    description:
      'Escolha a sua segunda quinzena (a partir de 16/02/2027) e indique entre 7 e 11 dias úteis de férias.',
  },
  {
    phase: 3,
    label: '3.ª Fase',
    startDate: '2027-01-04',
    endDate: '2027-01-10',
    minDays: 1,
    maxDays: 15,
    usesQuinzena: false,
    allowedStartMin: '2027-02-16',
    allowedEndMax: '2027-11-21',
    description:
      'Escolha um período livre entre 16/02/2027 e 21/11/2027 para marcar os restantes dias de férias ainda por gozar.',
  },
];

// Definições iniciais fornecidas para os 13 colaboradores efetivos e folgas na semana 04/01/2027 - 10/01/2027
export interface DefaultVacationProfile {
  mecanographicNumber: string;
  normalizedName: string;
  contractType: ContractType;
  shift: VacationShift;
  restCycleWeek1Index: number;
  entitledDays: number;
}

export const DEFAULT_EFETIVO_PROFILES: ReadonlyArray<DefaultVacationProfile> = [
  // Turno da manhã
  { mecanographicNumber: '338118', normalizedName: 'ALVARO SANTOS', contractType: 'EFETIVO', shift: 'MANHA', restCycleWeek1Index: 2, entitledDays: 22 }, // quarta e quinta
  { mecanographicNumber: '35317', normalizedName: 'ANTONIO MOTA', contractType: 'EFETIVO', shift: 'MANHA', restCycleWeek1Index: 2, entitledDays: 22 }, // quarta e quinta
  { mecanographicNumber: '4624', normalizedName: 'FERNANDO VERISSIMO', contractType: 'EFETIVO', shift: 'MANHA', restCycleWeek1Index: 0, entitledDays: 22 }, // sábado e domingo
  { mecanographicNumber: '294114', normalizedName: 'GILBERTO LOPES', contractType: 'EFETIVO', shift: 'MANHA', restCycleWeek1Index: 1, entitledDays: 22 }, // quinta e sexta
  { mecanographicNumber: '50813', normalizedName: 'HENRIQUE SOUSA', contractType: 'EFETIVO', shift: 'MANHA', restCycleWeek1Index: 4, entitledDays: 22 }, // segunda e terça
  { mecanographicNumber: '109191', normalizedName: 'JOAO CARMONA', contractType: 'EFETIVO', shift: 'MANHA', restCycleWeek1Index: 3, entitledDays: 22 }, // terça e quarta
  { mecanographicNumber: '2789', normalizedName: 'MARILIA MESQUITA', contractType: 'EFETIVO', shift: 'MANHA', restCycleWeek1Index: 1, entitledDays: 22 }, // quinta e sexta
  { mecanographicNumber: '436450', normalizedName: 'YASMIN SILVA', contractType: 'EFETIVO', shift: 'MANHA', restCycleWeek1Index: 3, entitledDays: 22 }, // terça e quarta

  // Turno da tarde
  { mecanographicNumber: '3078', normalizedName: 'ANA DUARTE', contractType: 'EFETIVO', shift: 'TARDE', restCycleWeek1Index: 4, entitledDays: 22 }, // segunda e terça
  { mecanographicNumber: '223241', normalizedName: 'CARLOS CHAPELAS', contractType: 'EFETIVO', shift: 'TARDE', restCycleWeek1Index: 5, entitledDays: 22 }, // segunda e domingo
  { mecanographicNumber: '420639', normalizedName: 'DAVID ROMAO', contractType: 'EFETIVO', shift: 'TARDE', restCycleWeek1Index: 1, entitledDays: 22 }, // quinta e sexta
  { mecanographicNumber: '410771', normalizedName: 'ERICA SOARES', contractType: 'EFETIVO', shift: 'TARDE', restCycleWeek1Index: 2, entitledDays: 22 }, // quarta e quinta
  { mecanographicNumber: '415681', normalizedName: 'GABRYEL ALVES', contractType: 'EFETIVO', shift: 'TARDE', restCycleWeek1Index: 0, entitledDays: 22 }, // sábado e domingo
];

function normalizeNameBasic(value: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

export function findDefaultVacationProfile(colab: Pick<Collaborator, 'mecanographicNumber' | 'name'>): DefaultVacationProfile | undefined {
  const num = String(colab.mecanographicNumber || '').trim();
  const byNum = DEFAULT_EFETIVO_PROFILES.find(p => p.mecanographicNumber === num);
  if (byNum) return byNum;
  const normName = normalizeNameBasic(colab.name);
  return DEFAULT_EFETIVO_PROFILES.find(p => p.normalizedName === normName);
}

// Períodos de férias transitados do ano anterior (2026) a gozar no mapa de 2027.
// Não entram nas contas nem nas regras de marcação das férias de 2027.
export interface DefaultCarryOverVacationConfig {
  id: string;
  mecanographicNumber: string;
  normalizedName: string;
  originYear: number;
  startDate: string;
  endDate: string;
  note: string;
}

export const PREVIOUS_YEAR_VACATION_CARRYOVER_2027: ReadonlyArray<DefaultCarryOverVacationConfig> = [
  {
    id: 'carryover-436450-2026-1',
    mecanographicNumber: '436450',
    normalizedName: 'YASMIN SILVA',
    originYear: 2026,
    startDate: '2027-02-01',
    endDate: '2027-02-14',
    note: 'Férias por gozar do ano anterior (2026)',
  },
  {
    id: 'carryover-436450-2026-2',
    mecanographicNumber: '436450',
    normalizedName: 'YASMIN SILVA',
    originYear: 2026,
    startDate: '2027-03-15',
    endDate: '2027-03-21',
    note: 'Férias por gozar do ano anterior (2026)',
  },
];

export function getCarryOverVacationPeriodsForCollaborator(
  colab: Pick<Collaborator, 'mecanographicNumber' | 'name'>,
  restCycleWeek1Index: number,
  restDayOverrides?: Record<string, string[]>
): VacationCarryOverPeriod[] {
  const num = String(colab.mecanographicNumber || '').trim();
  const normName = normalizeNameBasic(colab.name);
  const matched = PREVIOUS_YEAR_VACATION_CARRYOVER_2027.filter(
    cfg => cfg.mecanographicNumber === num || cfg.normalizedName === normName
  );
  if (matched.length === 0) return [];

  return matched.map(cfg => {
    const vacationDates = enumerateDateSpan(cfg.startDate, cfg.endDate).filter(
      d => !isHoliday2027(d) && !isRestDayForCollaborator(d, restCycleWeek1Index, restDayOverrides)
    );
    return {
      id: cfg.id,
      mecanographicNumber: num || cfg.mecanographicNumber,
      collaboratorName: colab.name,
      originYear: cfg.originYear,
      startDate: cfg.startDate,
      endDate: cfg.endDate,
      vacationDates,
      daysCount: vacationDates.length,
      note: cfg.note,
    };
  });
}

// Trocas temporárias de turno no mapa mensal de 2027 (apenas no mês indicado)
export interface MonthlyVacationShiftOverride {
  mecanographicNumber: string;
  normalizedName: string;
  month: number; // 1..12
  shift: VacationShift;
}

export const MONTHLY_SHIFT_OVERRIDES_2027: ReadonlyArray<MonthlyVacationShiftOverride> = [
  {
    mecanographicNumber: '294114',
    normalizedName: 'GILBERTO LOPES',
    month: 2, // Apenas Fevereiro 2027
    shift: 'TARDE',
  },
  {
    mecanographicNumber: '415681',
    normalizedName: 'GABRYEL ALVES',
    month: 2, // Apenas Fevereiro 2027
    shift: 'MANHA',
  },
];

export function getMonthlyShiftOverridesForCollaborator(
  colab: Pick<Collaborator, 'mecanographicNumber' | 'name'>
): Record<number, VacationShift> | undefined {
  const num = String(colab.mecanographicNumber || '').trim();
  const normName = normalizeNameBasic(colab.name);
  const overrides: Record<number, VacationShift> = {};
  let hasAny = false;
  for (const cfg of MONTHLY_SHIFT_OVERRIDES_2027) {
    if (cfg.mecanographicNumber === num || cfg.normalizedName === normName) {
      overrides[cfg.month] = cfg.shift;
      hasAny = true;
    }
  }
  return hasAny ? overrides : undefined;
}

export function getEffectiveVacationShiftForMonth(
  colab: Pick<Collaborator, 'mecanographicNumber' | 'name'>,
  baseShift: VacationShift,
  month: number
): VacationShift {
  const overrides = getMonthlyShiftOverridesForCollaborator(colab);
  return overrides?.[month] ?? baseShift;
}

export function getEffectiveVacationShiftForDate(
  colab: Pick<Collaborator, 'mecanographicNumber' | 'name'>,
  baseShift: VacationShift,
  isoDate: string
): VacationShift {
  const parts = String(isoDate || '').split('-');
  if (parts.length !== 3) return baseShift;
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  if (year !== VACATION_YEAR || !Number.isInteger(month) || month < 1 || month > 12) {
    return baseShift;
  }
  return getEffectiveVacationShiftForMonth(colab, baseShift, month);
}

export function parseIsoDateUtc(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function formatUtcDateIso(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDaysIso(dateStr: string, deltaDays: number): string {
  const d = parseIsoDateUtc(dateStr);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return formatUtcDateIso(d);
}

export function diffDaysIso(startIso: string, endIso: string): number {
  const ms = parseIsoDateUtc(endIso).getTime() - parseIsoDateUtc(startIso).getTime();
  return Math.round(ms / 86400000);
}

export function getIsoWeekday(dateStr: string): number {
  const utcDay = parseIsoDateUtc(dateStr).getUTCDay();
  return utcDay === 0 ? 7 : utcDay; // 1=Seg .. 7=Dom
}

export function getMondayOfIsoWeek(dateStr: string): string {
  const isoDay = getIsoWeekday(dateStr);
  return addDaysIso(dateStr, -(isoDay - 1));
}

export function isIsoDateValid(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function getRestCycleIndexForDate(dateStr: string, week1CycleIndex: number): number {
  const monday = getMondayOfIsoWeek(dateStr);
  const weekOffset = Math.floor(diffDaysIso(REST_CYCLE_ANCHOR_MONDAY, monday) / 7);
  const safeBase = ((Math.trunc(week1CycleIndex) % 6) + 6) % 6;
  return (((safeBase + weekOffset) % 6) + 6) % 6;
}

export function isOriginalRestDayForCollaborator(
  dateStr: string,
  week1CycleIndex: number
): boolean {
  // As folgas do ciclo de 2027 só entram em vigor a partir de 04/01/2027
  if (dateStr < REST_CYCLE_ANCHOR_MONDAY) {
    return false;
  }
  const cycleIdx = getRestCycleIndexForDate(dateStr, week1CycleIndex);
  const isoDay = getIsoWeekday(dateStr);
  const pair = REST_CYCLE_SEQUENCE[cycleIdx].isoWeekdays;
  return isoDay === pair[0] || isoDay === pair[1];
}

export function isRestDayForCollaborator(
  dateStr: string,
  week1CycleIndex: number,
  restDayOverrides?: Record<string, string[]>
): boolean {
  // As folgas do ciclo de 2027 só entram em vigor a partir de 04/01/2027
  if (dateStr < REST_CYCLE_ANCHOR_MONDAY) {
    return false;
  }
  if (restDayOverrides) {
    const weekMonday = getMondayOfIsoWeek(dateStr);
    const customWeek = restDayOverrides[weekMonday];
    if (Array.isArray(customWeek)) {
      return customWeek.includes(dateStr);
    }
  }
  return isOriginalRestDayForCollaborator(dateStr, week1CycleIndex);
}

export function isHoliday2027(dateStr: string): boolean {
  return PORTUGAL_HOLIDAYS_2027_MAP.has(dateStr);
}

export function isEasterBlockedDate(dateStr: string): boolean {
  return dateStr >= EASTER_BLOCKED_RANGE.startDate && dateStr <= EASTER_BLOCKED_RANGE.endDate;
}

export function isSummerDate(dateStr: string): boolean {
  return dateStr >= SUMMER_START_DATE && dateStr <= SUMMER_END_DATE;
}

export function computeAllRestDaysForYear(
  year: number,
  week1CycleIndex: number,
  restDayOverrides?: Record<string, string[]>
): string[] {
  const result: string[] = [];
  let cursor = year === VACATION_YEAR ? REST_CYCLE_ANCHOR_MONDAY : `${year}-01-01`;
  const end = `${year}-12-31`;
  while (cursor <= end) {
    if (isRestDayForCollaborator(cursor, week1CycleIndex, restDayOverrides)) {
      result.push(cursor);
    }
    cursor = addDaysIso(cursor, 1);
  }
  return result;
}

export function computeMovedRestDaysForYear(
  year: number,
  week1CycleIndex: number,
  restDayOverrides?: Record<string, string[]>
): string[] {
  if (!restDayOverrides || Object.keys(restDayOverrides).length === 0) {
    return [];
  }
  const activeRestDays = computeAllRestDaysForYear(year, week1CycleIndex, restDayOverrides);
  return activeRestDays.filter(d => !isOriginalRestDayForCollaborator(d, week1CycleIndex));
}

const MONTH_ABBR_PT = [
  'Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun',
  'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez',
];

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function buildQuinzenas2027(): VacationQuinzena[] {
  const list: VacationQuinzena[] = [];
  for (let month = 2; month <= 11; month++) {
    const mm = String(month).padStart(2, '0');
    const lastDay = daysInMonth(VACATION_YEAR, month);
    const isSummer = month >= 6 && month <= 9;

    // A 1.ª quinzena de Fevereiro (01/02 a 15/02/2027) não está disponível para férias
    if (month > 2) {
      const q1Start = `${VACATION_YEAR}-${mm}-01`;
      const q1End = `${VACATION_YEAR}-${mm}-15`;
      const q1Easter =
        q1Start <= EASTER_BLOCKED_RANGE.endDate && q1End >= EASTER_BLOCKED_RANGE.startDate;
      list.push({
        id: `${VACATION_YEAR}-${mm}-Q1`,
        label: `1.ª Quinzena ${MONTH_ABBR_PT[month - 1]} (01/${mm} a 15/${mm})`,
        month,
        half: 1,
        startDate: q1Start,
        endDate: q1End,
        isSummer,
        isEasterBlocked: q1Easter,
      });
    }

    // Para Novembro, a segunda quinzena só vai até 21/11/2027 (e não entra na lista de quinzenas completas)
    const q2EndDay = month === 11 ? 21 : lastDay;
    const q2Start = `${VACATION_YEAR}-${mm}-16`;
    const q2End = `${VACATION_YEAR}-${mm}-${String(q2EndDay).padStart(2, '0')}`;
    const q2Easter =
      q2Start <= EASTER_BLOCKED_RANGE.endDate && q2End >= EASTER_BLOCKED_RANGE.startDate;

    if (month < 11) {
      list.push({
        id: `${VACATION_YEAR}-${mm}-Q2`,
        label: `2.ª Quinzena ${MONTH_ABBR_PT[month - 1]} (16/${mm} a ${String(q2EndDay).padStart(2, '0')}/${mm})`,
        month,
        half: 2,
        startDate: q2Start,
        endDate: q2End,
        isSummer,
        isEasterBlocked: q2Easter,
      });
    }
  }
  return list;
}

export const QUINZENAS_2027: ReadonlyArray<VacationQuinzena> = buildQuinzenas2027();

export function getActiveVacationPhase(todayLisbonDate: string): VacationPhaseConfig | null {
  for (const cfg of VACATION_PHASES_2027) {
    if (todayLisbonDate >= cfg.startDate && todayLisbonDate <= cfg.endDate) {
      return cfg;
    }
  }
  return null;
}

export function getPhaseConfig(phase: VacationPhaseNumber): VacationPhaseConfig {
  return VACATION_PHASES_2027.find(p => p.phase === phase) || VACATION_PHASES_2027[0];
}

export function enumerateDateSpan(startDate: string, endDate: string): string[] {
  const out: string[] = [];
  if (!isIsoDateValid(startDate) || !isIsoDateValid(endDate) || startDate > endDate) return out;
  let cur = startDate;
  while (cur <= endDate) {
    out.push(cur);
    cur = addDaysIso(cur, 1);
  }
  return out;
}

/**
 * Calcula exatamente `requestedDays` dias úteis de férias a partir de `startDate`,
 * saltando automaticamente as folgas do colaborador e os feriados oficiais de Portugal 2027.
 * Bloqueia se o período atravessar a Semana da Páscoa (22/03 a 28/03/2027) ou exceder o limite permitido.
 */
export function computeVacationDatesFromStart(params: {
  startDate: string;
  requestedDays: number;
  week1CycleIndex: number;
  restDayOverrides?: Record<string, string[]>;
  maxAllowedDate: string;
}): {
  valid: boolean;
  error?: string;
  startDate?: string;
  endDate?: string;
  vacationDates?: string[];
  skippedRestDays?: string[];
  skippedHolidays?: VacationHoliday[];
  touchesSummer?: boolean;
} {
  const { startDate, requestedDays, week1CycleIndex, restDayOverrides, maxAllowedDate } = params;

  if (!isIsoDateValid(startDate)) {
    return { valid: false, error: 'Data de início inválida.' };
  }
  if (!Number.isInteger(requestedDays) || requestedDays < 1 || requestedDays > 30) {
    return { valid: false, error: 'Número de dias de férias inválido.' };
  }
  if (startDate < VACATION_ALLOWED_MIN_DATE || startDate > maxAllowedDate) {
    return {
      valid: false,
      error: `A data de início tem de situar-se entre ${formatDatePtShort(VACATION_ALLOWED_MIN_DATE)} e ${formatDatePtShort(maxAllowedDate)}.`,
    };
  }

  const vacationDates: string[] = [];
  const skippedRestDays: string[] = [];
  const skippedHolidays: VacationHoliday[] = [];

  let cursor = startDate;
  let safetySteps = 0;

  while (vacationDates.length < requestedDays && safetySteps < 60) {
    safetySteps += 1;

    if (cursor > maxAllowedDate) {
      return {
        valid: false,
        error: `O período de ${requestedDays} dias úteis ultrapassa a data limite permitida (${formatDatePtShort(maxAllowedDate)}). Escolha uma data de início mais cedo.`,
      };
    }

    if (isEasterBlockedDate(cursor)) {
      return {
        valid: false,
        error: 'Não é permitido marcar férias na Semana da Páscoa de 2027 (22/03/2027 a 28/03/2027).',
      };
    }

    const holidayName = PORTUGAL_HOLIDAYS_2027_MAP.get(cursor);
    const isRest = isRestDayForCollaborator(cursor, week1CycleIndex, restDayOverrides);

    if (holidayName) {
      if (vacationDates.length > 0) {
        skippedHolidays.push({ date: cursor, name: holidayName });
      }
      cursor = addDaysIso(cursor, 1);
      continue;
    }

    if (isRest) {
      if (vacationDates.length > 0) {
        skippedRestDays.push(cursor);
      }
      cursor = addDaysIso(cursor, 1);
      continue;
    }

    vacationDates.push(cursor);
    cursor = addDaysIso(cursor, 1);
  }

  if (vacationDates.length < requestedDays) {
    return {
      valid: false,
      error: 'Não foi possível calcular todos os dias de férias solicitados dentro da janela permitida.',
    };
  }

  const firstDay = vacationDates[0];
  const lastDay = vacationDates[vacationDates.length - 1];

  // Garantir que nenhuma data do intervalo contínuo toca na Semana da Páscoa
  if (firstDay <= EASTER_BLOCKED_RANGE.endDate && lastDay >= EASTER_BLOCKED_RANGE.startDate) {
    return {
      valid: false,
      error: 'O período selecionado coincide com a Semana da Páscoa de 2027 (22/03 a 28/03), onde nenhum colaborador pode marcar férias.',
    };
  }

  const touchesSummer =
    firstDay <= SUMMER_END_DATE && lastDay >= SUMMER_START_DATE;

  return {
    valid: true,
    startDate: firstDay,
    endDate: lastDay,
    vacationDates,
    skippedRestDays,
    skippedHolidays,
    touchesSummer,
  };
}

export function formatDatePtShort(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

/**
 * Verifica se dois intervalos de férias [startA..endA] e [startB..endB] se sobrepõem.
 */
export function doVacationSpansOverlap(
  a: { startDate: string; endDate: string },
  b: { startDate: string; endDate: string }
): boolean {
  return a.startDate <= b.endDate && a.endDate >= b.startDate;
}

/**
 * Determina se um período de férias ocupa efetivamente uma quinzena.
 * Um período marcado noutra quinzena (ex: 11 dias cujo último dia entra na quinzena seguinte)
 * NÃO ocupa nem bloqueia a quinzena seguinte a outro colaborador.
 */
export function doesPeriodOccupyQuinzena(
  period: Pick<VacationPeriod, 'quinzenaId' | 'startDate' | 'endDate'>,
  quinzena: Pick<VacationQuinzena, 'id' | 'startDate' | 'endDate'>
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
  // Período livre (Fase 3) iniciado antes desta quinzena: só a ocupa se invadir 5+ dias
  return diffDaysIso(quinzena.startDate, period.endDate) >= 4;
}

/**
 * Devolve a primeira data livre dentro de uma quinzena tendo em conta eventuais dias
 * de transição vindos da quinzena anterior (ex: marcação de 11 dias que termina no início desta quinzena).
 */
export function getAvailableStartDateInQuinzena(
  quinzena: Pick<VacationQuinzena, 'id' | 'startDate' | 'endDate'>,
  relevantPeriods: ReadonlyArray<Pick<VacationPeriod, 'quinzenaId' | 'startDate' | 'endDate'>>
): string {
  let latestSpillEnd = '';
  for (const p of relevantPeriods) {
    if (
      !doesPeriodOccupyQuinzena(p, quinzena) &&
      p.startDate < quinzena.startDate &&
      p.endDate >= quinzena.startDate
    ) {
      if (!latestSpillEnd || p.endDate > latestSpillEnd) {
        latestSpillEnd = p.endDate;
      }
    }
  }
  if (!latestSpillEnd) return quinzena.startDate;
  const candidate = addDaysIso(latestSpillEnd, 1);
  return candidate <= quinzena.endDate ? candidate : quinzena.startDate;
}

/**
 * Validação completa de uma nova marcação de férias segundo todas as regras do regulamento de 2027.
 */
export function validateVacationBooking(params: {
  collaborator: {
    id: string;
    mecanographicNumber: string;
    name: string;
    contractType: ContractType;
    shift: VacationShift;
    restCycleWeek1Index: number;
    restDayOverrides?: Record<string, string[]>;
    entitledDays: number;
  };
  phase: VacationPhaseNumber;
  quinzenaId?: string;
  startDate?: string;
  requestedDays: number;
  existingPeriodsAll: VacationPeriod[];
  excludePeriodId?: string;
  todayLisbonDate: string;
  isAdminOverride: boolean;
}): {
  valid: boolean;
  error?: string;
  computed?: {
    startDate: string;
    endDate: string;
    vacationDates: string[];
    isSummerPeriod: boolean;
    quinzenaId?: string;
    quinzenaLabel?: string;
  };
} {
  const {
    collaborator,
    phase,
    quinzenaId,
    startDate: requestedStartDate,
    requestedDays,
    existingPeriodsAll,
    excludePeriodId,
    todayLisbonDate,
    isAdminOverride,
  } = params;

  const activePeriodsAll = excludePeriodId
    ? existingPeriodsAll.filter(p => p.id !== excludePeriodId)
    : existingPeriodsAll;

  if (collaborator.contractType !== 'EFETIVO') {
    return {
      valid: false,
      error: 'Apenas colaboradores efetivos podem marcar períodos de férias para 2027.',
    };
  }

  const phaseCfg = getPhaseConfig(phase);

  if (!isAdminOverride) {
    const activePhase = getActiveVacationPhase(todayLisbonDate);
    if (!activePhase || activePhase.phase !== phase) {
      return {
        valid: false,
        error: `A ${phaseCfg.label} decorre entre ${formatDatePtShort(phaseCfg.startDate)} e ${formatDatePtShort(phaseCfg.endDate)}.`,
      };
    }
  }

  const ownPeriods = activePeriodsAll.filter(
    p => p.year === VACATION_YEAR && p.mecanographicNumber === collaborator.mecanographicNumber
  );

  if (ownPeriods.length >= 3) {
    return {
      valid: false,
      error: 'Cada colaborador pode dividir as férias em, no máximo, 3 períodos.',
    };
  }

  if (ownPeriods.some(p => p.phase === phase)) {
    return {
      valid: false,
      error: `Já existe um período marcado na ${phaseCfg.label} para ${collaborator.name}.`,
    };
  }

  const bookedDays = ownPeriods.reduce((acc, p) => acc + p.daysCount, 0);
  const remainingDays = Math.max(0, collaborator.entitledDays - bookedDays);

  if (remainingDays <= 0) {
    return {
      valid: false,
      error: `Todos os ${collaborator.entitledDays} dias de férias de ${collaborator.name} já se encontram marcados.`,
    };
  }

  if (!Number.isInteger(requestedDays) || requestedDays < 1) {
    return { valid: false, error: 'Indique um número inteiro válido de dias de férias.' };
  }

  if (requestedDays > remainingDays) {
    return {
      valid: false,
      error: `Restam apenas ${remainingDays} dia(s) de férias por marcar (direito total: ${collaborator.entitledDays} dias).`,
    };
  }

  // Regras específicas de dias por fase
  if (phase === 1) {
    if (requestedDays < 10 || requestedDays > 11) {
      return {
        valid: false,
        error: 'Na 1.ª Fase é obrigatório marcar entre 10 e 11 dias úteis de férias.',
      };
    }
  } else if (phase === 2) {
    const minP2 = Math.min(7, remainingDays);
    if (requestedDays < minP2 || requestedDays > 11) {
      return {
        valid: false,
        error: `Na 2.ª Fase deve marcar entre ${minP2} e 11 dias úteis de férias.`,
      };
    }
  } else if (phase === 3) {
    if (!isAdminOverride && requestedDays !== remainingDays) {
      return {
        valid: false,
        error: `Na 3.ª Fase deve marcar todos os ${remainingDays} dias de férias restantes.`,
      };
    }
    const alreadyHas10 = ownPeriods.some(p => p.daysCount >= 10);
    if (!alreadyHas10 && requestedDays < 10 && (!isAdminOverride || ownPeriods.length >= 2)) {
      return {
        valid: false,
        error: 'É obrigatório que pelo menos um dos períodos tenha no mínimo 10 dias de férias.',
      };
    }
  }

  // Determinar quinzena e data de início
  let resolvedQuinzena: VacationQuinzena | undefined;
  let effectiveStartDate = requestedStartDate || '';

  const otherCollaboratorPeriods = activePeriodsAll.filter(
    p =>
      p.year === VACATION_YEAR &&
      p.mecanographicNumber !== collaborator.mecanographicNumber
  );

  if (phase === 1 || phase === 2) {
    if (quinzenaId) {
      resolvedQuinzena = QUINZENAS_2027.find(q => q.id === quinzenaId);
      if (!resolvedQuinzena) {
        return { valid: false, error: 'Quinzena selecionada inválida ou indisponível.' };
      }
      if (resolvedQuinzena.isEasterBlocked) {
        return {
          valid: false,
          error: 'Esta quinzena inclui a Semana da Páscoa (22/03 a 28/03/2027) e está bloqueada.',
        };
      }
      const effectiveColabShiftForQuinzena = getEffectiveVacationShiftForMonth(
        collaborator,
        collaborator.shift,
        resolvedQuinzena.month
      );
      const sameShiftForQuinzena = otherCollaboratorPeriods.filter(
        p =>
          getEffectiveVacationShiftForMonth(
            { mecanographicNumber: p.mecanographicNumber, name: p.collaboratorName },
            p.shift,
            resolvedQuinzena!.month
          ) === effectiveColabShiftForQuinzena
      );
      const qShiftOccupant = sameShiftForQuinzena.find(p =>
        doesPeriodOccupyQuinzena(p, resolvedQuinzena!)
      );
      if (qShiftOccupant) {
        const shiftLabel =
          effectiveColabShiftForQuinzena === 'MANHA' ? 'Turno da Manhã' : 'Turno da Tarde';
        return {
          valid: false,
          error: `A quinzena selecionada já está ocupada no ${shiftLabel} por ${qShiftOccupant.collaboratorName}.`,
        };
      }

      const suggestedStart = getAvailableStartDateInQuinzena(resolvedQuinzena, [
        ...sameShiftForQuinzena,
        ...ownPeriods,
      ]);

      if (!effectiveStartDate) {
        effectiveStartDate = suggestedStart;
      } else if (
        effectiveStartDate < resolvedQuinzena.startDate ||
        effectiveStartDate > resolvedQuinzena.endDate
      ) {
        return {
          valid: false,
          error: `A data de início tem de estar dentro da quinzena escolhida (${formatDatePtShort(resolvedQuinzena.startDate)} a ${formatDatePtShort(resolvedQuinzena.endDate)}).`,
        };
      } else if (effectiveStartDate < suggestedStart) {
        // Ajustar automaticamente o início para o dia seguinte ao término do período da quinzena anterior
        effectiveStartDate = suggestedStart;
      }
    } else if (!effectiveStartDate) {
      return { valid: false, error: 'Selecione uma quinzena para este período de férias.' };
    }
  } else {
    if (!effectiveStartDate) {
      return { valid: false, error: 'Selecione a data de início para marcar os restantes dias.' };
    }
  }

  // Janela permitida para o período (1.ª quinzena de Fev bloqueada; Fase 1 começa entre 16/02 e 15/11/2027)
  if (phase === 1 && effectiveStartDate > VACATION_PHASE1_MAX_DATE) {
    return {
      valid: false,
      error: `Na 1.ª Fase a quinzena/data de início deve situar-se entre ${formatDatePtShort(VACATION_ALLOWED_MIN_DATE)} e ${formatDatePtShort(VACATION_PHASE1_MAX_DATE)}.`,
    };
  }
  const maxAllowedDate = VACATION_ALLOWED_MAX_DATE;
  const calc = computeVacationDatesFromStart({
    startDate: effectiveStartDate,
    requestedDays,
    week1CycleIndex: collaborator.restCycleWeek1Index,
    restDayOverrides: collaborator.restDayOverrides,
    maxAllowedDate,
  });

  if (!calc.valid || !calc.startDate || !calc.endDate || !calc.vacationDates) {
    return { valid: false, error: calc.error || 'Período de férias inválido.' };
  }

  // Regra de Verão (Junho a Setembro): máximo 1 período por colaborador.
  // Para marcações por quinzena, conta o mês da quinzena escolhida (evita que 11 dias no fim de Maio contem como Verão).
  const isSummerPeriod = resolvedQuinzena ? resolvedQuinzena.isSummer : Boolean(calc.touchesSummer);
  const alreadyHasSummer = ownPeriods.some(p => p.isSummerPeriod);
  if (isSummerPeriod && alreadyHasSummer) {
    return {
      valid: false,
      error: 'Cada colaborador só pode escolher 1 período de férias nos meses de verão (Junho a Setembro).',
    };
  }

  // Verificar sobreposição com os próprios períodos já marcados
  const ownConflict = ownPeriods.find(p =>
    doVacationSpansOverlap(
      { startDate: p.startDate, endDate: p.endDate },
      { startDate: calc.startDate!, endDate: calc.endDate! }
    )
  );
  if (ownConflict) {
    return {
      valid: false,
      error: `O período escolhido sobrepõe-se a outro período já marcado (${formatDatePtShort(ownConflict.startDate)} a ${formatDatePtShort(ownConflict.endDate)}).`,
    };
  }

  // Regra de Turno: só pode ir 1 colaborador por turno de cada vez (respeitando trocas mensais temporárias)
  let shiftConflict: VacationPeriod | undefined;
  let conflictShift: VacationShift = collaborator.shift;

  for (const p of otherCollaboratorPeriods) {
    if (
      !doVacationSpansOverlap(
        { startDate: p.startDate, endDate: p.endDate },
        { startDate: calc.startDate!, endDate: calc.endDate! }
      )
    ) {
      continue;
    }
    const overlapStart = p.startDate > calc.startDate! ? p.startDate : calc.startDate!;
    const overlapEnd = p.endDate < calc.endDate! ? p.endDate : calc.endDate!;
    const overlapDates = enumerateDateSpan(overlapStart, overlapEnd);
    const matchedDate = overlapDates.find(
      d =>
        getEffectiveVacationShiftForDate(collaborator, collaborator.shift, d) ===
        getEffectiveVacationShiftForDate(
          { mecanographicNumber: p.mecanographicNumber, name: p.collaboratorName },
          p.shift,
          d
        )
    );
    if (matchedDate) {
      shiftConflict = p;
      conflictShift = getEffectiveVacationShiftForDate(collaborator, collaborator.shift, matchedDate);
      break;
    }
  }

  if (shiftConflict) {
    const shiftLabel = conflictShift === 'MANHA' ? 'Turno da Manhã' : 'Turno da Tarde';
    return {
      valid: false,
      error: `Conflito no ${shiftLabel}: ${shiftConflict.collaboratorName} já tem férias marcadas entre ${formatDatePtShort(shiftConflict.startDate)} e ${formatDatePtShort(shiftConflict.endDate)}. Só pode estar de férias 1 colaborador por turno de cada vez.`,
    };
  }

  return {
    valid: true,
    computed: {
      startDate: calc.startDate,
      endDate: calc.endDate,
      vacationDates: calc.vacationDates,
      isSummerPeriod,
      quinzenaId: resolvedQuinzena?.id,
      quinzenaLabel: resolvedQuinzena?.label,
    },
  };
}

export interface CollaboratorVacationBlock {
  startDate: string;
  endDate: string;
  vacationDates: string[];
  daysCount: number;
  isSummerPeriod: boolean;
  quinzenaId?: string;
  quinzenaLabel?: string;
}

/**
 * Agrupa uma lista de datas de férias de um colaborador em blocos contínuos,
 * tratando folgas do próprio ciclo e feriados nacionais oficiais como pontes internas
 * (mas nunca atravessando a Semana da Páscoa bloqueada).
 */
export function groupCollaboratorVacationDatesIntoBlocks(
  vacationDates: string[],
  week1CycleIndex: number,
  restDayOverrides?: Record<string, string[]>
): CollaboratorVacationBlock[] {
  const uniqueSorted = Array.from(new Set(vacationDates))
    .filter(d => isIsoDateValid(d))
    .sort();
  if (uniqueSorted.length === 0) return [];

  const rawBlocks: string[][] = [];
  let current: string[] = [uniqueSorted[0]];

  for (let i = 1; i < uniqueSorted.length; i++) {
    const prev = uniqueSorted[i - 1];
    const next = uniqueSorted[i];

    let allBridged = true;
    let cursor = addDaysIso(prev, 1);
    while (cursor < next) {
      if (
        !isRestDayForCollaborator(cursor, week1CycleIndex, restDayOverrides) &&
        !isHoliday2027(cursor)
      ) {
        allBridged = false;
        break;
      }
      cursor = addDaysIso(cursor, 1);
    }

    if (allBridged) {
      current.push(next);
    } else {
      rawBlocks.push(current);
      current = [next];
    }
  }
  rawBlocks.push(current);

  return rawBlocks.map(dates => {
    const startDate = dates[0];
    const endDate = dates[dates.length - 1];
    const matchedQuinzena = QUINZENAS_2027.find(
      q => !q.isEasterBlocked && startDate >= q.startDate && startDate <= q.endDate
    );

    // Consistente com validateVacationBooking: se começa numa quinzena fora de verão
    // e apenas 1-2 dias finais transbordam para Junho, não conta como período de verão.
    const summerDaysCount = dates.filter(d => isSummerDate(d)).length;
    const isSummerPeriod =
      matchedQuinzena && !matchedQuinzena.isSummer && summerDaysCount <= 2
        ? false
        : summerDaysCount > 0;

    return {
      startDate,
      endDate,
      vacationDates: dates,
      daysCount: dates.length,
      isSummerPeriod,
      quinzenaId: matchedQuinzena?.id,
      quinzenaLabel: matchedQuinzena?.label,
    };
  });
}

export interface ValidateCollaboratorToggleDayInput {
  collaborator: {
    id: string;
    mecanographicNumber: string;
    name: string;
    contractType: ContractType;
    shift: VacationShift;
    restCycleWeek1Index: number;
    restDayOverrides?: Record<string, string[]>;
    entitledDays: number;
  };
  date: string;
  existingPeriodsAll: VacationPeriod[];
}

export interface ValidateCollaboratorToggleDayResult {
  valid: boolean;
  error?: string;
  action?: 'ADD' | 'REMOVE';
  nextDates?: string[];
  blocks?: CollaboratorVacationBlock[];
}

/**
 * Valida a marcação/remoção direta (duplo clique no mapa pelo Administrador)
 * de 1 dia de férias para um colaborador efetivo.
 * Únicas regras aplicadas:
 * - Limite máximo de dias de férias do colaborador
 * - Não é permitido marcar férias num dia de folga
 * - Não é permitido marcar férias num feriado
 * (Apagar um dia já marcado é sempre permitido.)
 */
export function validateCollaboratorToggleDay(
  input: ValidateCollaboratorToggleDayInput
): ValidateCollaboratorToggleDayResult {
  const { collaborator, date, existingPeriodsAll } = input;

  if (collaborator.contractType !== 'EFETIVO') {
    return {
      valid: false,
      error: 'Apenas colaboradores com vínculo Efetivo podem ter férias marcadas no mapa 2027.',
    };
  }

  if (!isIsoDateValid(date) || !date.startsWith(`${VACATION_YEAR}-`)) {
    return { valid: false, error: `Data selecionada inválida para o mapa de ${VACATION_YEAR}.` };
  }

  const yearPeriods = existingPeriodsAll.filter(p => p.year === VACATION_YEAR);
  const ownPeriods = yearPeriods.filter(
    p => p.mecanographicNumber === collaborator.mecanographicNumber
  );

  const currentDatesSet = new Set<string>();
  for (const p of ownPeriods) {
    for (const d of p.vacationDates || []) {
      currentDatesSet.add(d);
    }
  }

  // Caso 1: dia já marcado -> apagar sempre permitido
  if (currentDatesSet.has(date)) {
    currentDatesSet.delete(date);
    const nextDates = Array.from(currentDatesSet).sort();
    const blocks = groupCollaboratorVacationDatesIntoBlocks(
      nextDates,
      collaborator.restCycleWeek1Index,
      collaborator.restDayOverrides
    );

    return {
      valid: true,
      action: 'REMOVE',
      nextDates,
      blocks,
    };
  }

  // Caso 2: adicionar dia de férias (apenas 3 regras: sem feriado, sem folga, respeitar limite de dias)
  const carryOverPeriods = getCarryOverVacationPeriodsForCollaborator(
    collaborator,
    collaborator.restCycleWeek1Index,
    collaborator.restDayOverrides
  );
  if (carryOverPeriods.some(p => p.vacationDates.includes(date))) {
    return {
      valid: false,
      error: `${formatDatePtShort(date)} já está assinalado como férias do ano anterior de ${collaborator.name} (não conta nos dias de ${VACATION_YEAR}).`,
    };
  }

  const holidayName = PORTUGAL_HOLIDAYS_2027_MAP.get(date);
  if (holidayName) {
    return {
      valid: false,
      error: `${formatDatePtShort(date)} é Feriado Oficial (${holidayName}) e não pode ser marcado como férias.`,
    };
  }

  if (isRestDayForCollaborator(date, collaborator.restCycleWeek1Index, collaborator.restDayOverrides)) {
    return {
      valid: false,
      error: `${formatDatePtShort(date)} é dia de folga de ${collaborator.name} e não pode ser marcado como férias.`,
    };
  }

  if (currentDatesSet.size >= collaborator.entitledDays) {
    return {
      valid: false,
      error: `${collaborator.name} já atingiu o limite máximo de ${collaborator.entitledDays} dias de férias.`,
    };
  }

  const nextDates = Array.from(new Set([...currentDatesSet, date])).sort();
  const blocks = groupCollaboratorVacationDatesIntoBlocks(
    nextDates,
    collaborator.restCycleWeek1Index,
    collaborator.restDayOverrides
  );

  return {
    valid: true,
    action: 'ADD',
    nextDates,
    blocks,
  };
}

export interface ValidateMoveRestDayInput {
  collaborator: {
    id: string;
    mecanographicNumber: string;
    name: string;
    contractType: ContractType;
    restCycleWeek1Index: number;
    restDayOverrides?: Record<string, string[]>;
  };
  fromDate: string;
  toDate: string;
  existingPeriodsAll: VacationPeriod[];
}

export interface ValidateMoveRestDayResult {
  valid: boolean;
  error?: string;
  weekMonday?: string;
  nextOverrides?: Record<string, string[]>;
  isNowMoved?: boolean;
}

/**
 * Valida e calcula a alteração de uma folga para outro dia da mesma semana ISO (Segunda a Domingo).
 * Se as folgas da semana voltarem a coincidir exatamente com as originais, limpa automaticamente o override dessa semana.
 */
export function validateAndComputeMoveRestDay(
  input: ValidateMoveRestDayInput
): ValidateMoveRestDayResult {
  const { collaborator, fromDate, toDate, existingPeriodsAll } = input;

  if (collaborator.contractType !== 'EFETIVO') {
    return {
      valid: false,
      error: 'Apenas colaboradores efetivos têm ciclo de folgas no mapa de 2027.',
    };
  }

  if (
    !isIsoDateValid(fromDate) ||
    !isIsoDateValid(toDate) ||
    !fromDate.startsWith(`${VACATION_YEAR}-`) ||
    !toDate.startsWith(`${VACATION_YEAR}-`)
  ) {
    return { valid: false, error: `Datas inválidas para o mapa de ${VACATION_YEAR}.` };
  }

  if (fromDate < REST_CYCLE_ANCHOR_MONDAY || toDate < REST_CYCLE_ANCHOR_MONDAY) {
    return {
      valid: false,
      error: `O ciclo de folgas de ${VACATION_YEAR} só entra em vigor a partir de ${formatDatePtShort(REST_CYCLE_ANCHOR_MONDAY)}.`,
    };
  }

  if (fromDate === toDate) {
    return { valid: false, error: 'Selecione um dia diferente para mover a folga.' };
  }

  const fromWeekMonday = getMondayOfIsoWeek(fromDate);
  const toWeekMonday = getMondayOfIsoWeek(toDate);
  if (fromWeekMonday !== toWeekMonday) {
    return {
      valid: false,
      error: 'Só é possível mover a folga para outro dia da mesma semana (Segunda a Domingo).',
    };
  }

  const currentOverrides = collaborator.restDayOverrides || {};
  if (!isRestDayForCollaborator(fromDate, collaborator.restCycleWeek1Index, currentOverrides)) {
    return {
      valid: false,
      error: `${formatDatePtShort(fromDate)} não é um dia de folga de ${collaborator.name}.`,
    };
  }

  if (isRestDayForCollaborator(toDate, collaborator.restCycleWeek1Index, currentOverrides)) {
    return {
      valid: false,
      error: `${formatDatePtShort(toDate)} já é dia de folga de ${collaborator.name}.`,
    };
  }

  const holidayName = PORTUGAL_HOLIDAYS_2027_MAP.get(toDate);
  if (holidayName) {
    return {
      valid: false,
      error: `Não é possível mover a folga para ${formatDatePtShort(toDate)} (Feriado Oficial: ${holidayName}).`,
    };
  }

  const ownPeriods = existingPeriodsAll.filter(
    p => p.year === VACATION_YEAR && p.mecanographicNumber === collaborator.mecanographicNumber
  );
  if (ownPeriods.some(p => (p.vacationDates || []).includes(toDate))) {
    return {
      valid: false,
      error: `Não é possível mover a folga para ${formatDatePtShort(toDate)} porque esse dia está marcado como férias de ${collaborator.name}.`,
    };
  }

  const carryOverPeriods = getCarryOverVacationPeriodsForCollaborator(
    collaborator,
    collaborator.restCycleWeek1Index,
    currentOverrides
  );
  if (carryOverPeriods.some(p => p.vacationDates.includes(toDate))) {
    return {
      valid: false,
      error: `Não é possível mover a folga para ${formatDatePtShort(toDate)} porque esse dia está marcado como férias do ano anterior.`,
    };
  }

  const weekDates = enumerateDateSpan(fromWeekMonday, addDaysIso(fromWeekMonday, 6)).filter(
    d => d >= REST_CYCLE_ANCHOR_MONDAY && d.startsWith(`${VACATION_YEAR}-`)
  );
  const originalWeekRestDays = weekDates
    .filter(d => isOriginalRestDayForCollaborator(d, collaborator.restCycleWeek1Index))
    .sort();
  const currentWeekRestDays = Array.isArray(currentOverrides[fromWeekMonday])
    ? [...currentOverrides[fromWeekMonday]].sort()
    : [...originalWeekRestDays];

  const nextWeekRestDays = Array.from(
    new Set(currentWeekRestDays.filter(d => d !== fromDate).concat(toDate))
  ).sort();

  const nextOverrides: Record<string, string[]> = { ...currentOverrides };
  const matchesOriginal =
    nextWeekRestDays.length === originalWeekRestDays.length &&
    nextWeekRestDays.every((d, i) => d === originalWeekRestDays[i]);

  if (matchesOriginal) {
    delete nextOverrides[fromWeekMonday];
  } else {
    nextOverrides[fromWeekMonday] = nextWeekRestDays;
  }

  const isNowMoved = !originalWeekRestDays.includes(toDate);

  return {
    valid: true,
    weekMonday: fromWeekMonday,
    nextOverrides,
    isNowMoved,
  };
}

