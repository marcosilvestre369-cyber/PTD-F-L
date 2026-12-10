import type {
  ChfCycleType,
  ChfGroup,
  ChfMemberSummary,
  ChfVacationPeriodBlock,
  ChfVacationRecord,
} from '../src/types/index.ts';
import {
  VACATION_YEAR,
  DEFAULT_VACATION_ENTITLEMENT,
  MIN_VACATION_ENTITLEMENT,
  MAX_VACATION_ENTITLEMENT,
  REST_CYCLE_ANCHOR_MONDAY,
  REST_CYCLE_SEQUENCE,
  PORTUGAL_HOLIDAYS_2027_MAP,
  EASTER_BLOCKED_RANGE,
  SUMMER_START_DATE,
  SUMMER_END_DATE,
  addDaysIso,
  diffDaysIso,
  getIsoWeekday,
  getMondayOfIsoWeek,
  isIsoDateValid,
  isRestDayForCollaborator,
  isEasterBlockedDate,
  isHoliday2027,
  isSummerDate,
  formatDatePtShort,
} from './vacationRules.ts';

export const CHF_VACATION_MIN_DATE = '2027-01-04';
export const CHF_VACATION_MAX_DATE = '2027-11-21';
export const CHF_DEFAULT_ENTITLEMENT = DEFAULT_VACATION_ENTITLEMENT; // 22 dias úteis
export const CHF_MIN_ENTITLEMENT = MIN_VACATION_ENTITLEMENT;
export const CHF_MAX_ENTITLEMENT = MAX_VACATION_ENTITLEMENT;

export interface ChfMemberDefinition {
  id: string;
  name: string;
  group: ChfGroup;
  groupLabel: string;
  cycleType: ChfCycleType;
  restCycleWeek1Index?: number; // Para SIX_WEEK_STANDARD
  restCycleWeek1Label: string;
  defaultEntitlement: number;
}

/**
 * Chefias do Departamento de Frescos de Cascais (2027)
 * Folgas na semana de referência 04/01/2027 a 10/01/2027:
 * - SANDRA SERRA: alterna semanalmente Quarta e Domingo <-> Quarta e Sábado (Semana 1: Quarta e Domingo)
 * - TIAGO VARANDAS: Quarta e Quinta (índice 2)
 * - LUCINDA BRITO: Quinta e Sexta (índice 1)
 * - PAULA QUENTAL: Quinta e Sexta (índice 1)
 * - MARCO SILVESTRE: Segunda e Terça (índice 4)
 * - ELSA QUENTAL: Segunda e Terça (índice 4)
 * - LUIS CABRAL: Segunda e Domingo (índice 5)
 */
export const CHF_MEMBERS_2027: ReadonlyArray<ChfMemberDefinition> = [
  {
    id: 'chf-sandra-serra',
    name: 'SANDRA SERRA',
    group: 'CHEFE_DEPARTAMENTO',
    groupLabel: 'Chefe Departamento Frescos',
    cycleType: 'SANDRA_ALTERNATING',
    restCycleWeek1Label: 'Qua/Dom ↔ Qua/Sáb',
    defaultEntitlement: 22,
  },
  {
    id: 'chf-tiago-varandas',
    name: 'TIAGO VARANDAS',
    group: 'CHEFIAS_FRESCOS',
    groupLabel: 'Chefias de Frescos',
    cycleType: 'SIX_WEEK_STANDARD',
    restCycleWeek1Index: 2, // Quarta e Quinta
    restCycleWeek1Label: REST_CYCLE_SEQUENCE[2].label,
    defaultEntitlement: 22,
  },
  {
    id: 'chf-lucinda-brito',
    name: 'LUCINDA BRITO',
    group: 'CHEFIAS_FRESCOS',
    groupLabel: 'Chefias de Frescos',
    cycleType: 'SIX_WEEK_STANDARD',
    restCycleWeek1Index: 1, // Quinta e Sexta
    restCycleWeek1Label: REST_CYCLE_SEQUENCE[1].label,
    defaultEntitlement: 22,
  },
  {
    id: 'chf-paula-quental',
    name: 'PAULA QUENTAL',
    group: 'CHEFIAS_FRESCOS',
    groupLabel: 'Chefias de Frescos',
    cycleType: 'SIX_WEEK_STANDARD',
    restCycleWeek1Index: 1, // Quinta e Sexta
    restCycleWeek1Label: REST_CYCLE_SEQUENCE[1].label,
    defaultEntitlement: 22,
  },
  {
    id: 'chf-marco-silvestre',
    name: 'MARCO SILVESTRE',
    group: 'CHEFIAS_FRESCOS',
    groupLabel: 'Chefias de Frescos',
    cycleType: 'SIX_WEEK_STANDARD',
    restCycleWeek1Index: 4, // Segunda e Terça
    restCycleWeek1Label: REST_CYCLE_SEQUENCE[4].label,
    defaultEntitlement: 22,
  },
  {
    id: 'chf-elsa-quental',
    name: 'ELSA QUENTAL',
    group: 'CHEFIAS_FRESCOS',
    groupLabel: 'Chefias de Frescos',
    cycleType: 'SIX_WEEK_STANDARD',
    restCycleWeek1Index: 4, // Segunda e Terça
    restCycleWeek1Label: REST_CYCLE_SEQUENCE[4].label,
    defaultEntitlement: 22,
  },
  {
    id: 'chf-luis-cabral',
    name: 'LUIS CABRAL',
    group: 'CHEFIAS_FRESCOS',
    groupLabel: 'Chefias de Frescos',
    cycleType: 'SIX_WEEK_STANDARD',
    restCycleWeek1Index: 5, // Segunda e Domingo
    restCycleWeek1Label: REST_CYCLE_SEQUENCE[5].label,
    defaultEntitlement: 22,
  },
];

export const CHF_SUMMER_QUINZENAS_2027: ReadonlyArray<{
  id: string;
  order: number;
  label: string;
  startDate: string;
  endDate: string;
}> = [
  { id: '2027-06-Q1', order: 0, label: '1.ª Quinzena Jun (01/06 a 15/06)', startDate: '2027-06-01', endDate: '2027-06-15' },
  { id: '2027-06-Q2', order: 1, label: '2.ª Quinzena Jun (16/06 a 30/06)', startDate: '2027-06-16', endDate: '2027-06-30' },
  { id: '2027-07-Q1', order: 2, label: '1.ª Quinzena Jul (01/07 a 15/07)', startDate: '2027-07-01', endDate: '2027-07-15' },
  { id: '2027-07-Q2', order: 3, label: '2.ª Quinzena Jul (16/07 a 31/07)', startDate: '2027-07-16', endDate: '2027-07-31' },
  { id: '2027-08-Q1', order: 4, label: '1.ª Quinzena Ago (01/08 a 15/08)', startDate: '2027-08-01', endDate: '2027-08-15' },
  { id: '2027-08-Q2', order: 5, label: '2.ª Quinzena Ago (16/08 a 31/08)', startDate: '2027-08-16', endDate: '2027-08-31' },
  { id: '2027-09-Q1', order: 6, label: '1.ª Quinzena Set (01/09 a 15/09)', startDate: '2027-09-01', endDate: '2027-09-15' },
  { id: '2027-09-Q2', order: 7, label: '2.ª Quinzena Set (16/09 a 30/09)', startDate: '2027-09-16', endDate: '2027-09-30' },
];

export function findChfMember(memberId: string): ChfMemberDefinition | undefined {
  return CHF_MEMBERS_2027.find(m => m.id === memberId);
}

/**
 * Calcula se uma data é folga para uma chefia em 2027 (a partir de 04/01/2027).
 * - SANDRA SERRA: semana 0 (04/01–10/01) = Quarta (3) e Domingo (7);
 *   semana 1 (11/01–17/01) = Quarta (3) e Sábado (6); alternando todas as semanas.
 * - Restantes chefias: ciclo de 6 semanas padrão idêntico à aba Férias.
 */
export function isRestDayForChfMember(dateStr: string, member: ChfMemberDefinition): boolean {
  if (dateStr < REST_CYCLE_ANCHOR_MONDAY) {
    return false;
  }
  if (member.cycleType === 'SANDRA_ALTERNATING') {
    const monday = getMondayOfIsoWeek(dateStr);
    const weekOffset = Math.floor(diffDaysIso(REST_CYCLE_ANCHOR_MONDAY, monday) / 7);
    const isEvenWeek = ((weekOffset % 2) + 2) % 2 === 0;
    const isoDay = getIsoWeekday(dateStr);
    // Semana par (0, 2, 4...): Quarta (3) e Domingo (7)
    // Semana ímpar (1, 3, 5...): Quarta (3) e Sábado (6)
    return isEvenWeek ? isoDay === 3 || isoDay === 7 : isoDay === 3 || isoDay === 6;
  }
  return isRestDayForCollaborator(dateStr, member.restCycleWeek1Index ?? 0);
}

export function computeChfRestDays2027(member: ChfMemberDefinition): string[] {
  const result: string[] = [];
  let cursor = REST_CYCLE_ANCHOR_MONDAY;
  const end = `${VACATION_YEAR}-12-31`;
  while (cursor <= end) {
    if (isRestDayForChfMember(cursor, member)) {
      result.push(cursor);
    }
    cursor = addDaysIso(cursor, 1);
  }
  return result;
}

/**
 * Agrupa os dias úteis marcados de uma chefia em blocos contínuos de férias
 * (saltando automaticamente folgas e feriados que fiquem no meio de dias consecutivos).
 */
export function groupChfVacationDatesIntoBlocks(
  vacationDates: string[],
  member: ChfMemberDefinition
): ChfVacationPeriodBlock[] {
  const sorted = Array.from(new Set(vacationDates)).sort();
  if (sorted.length === 0) return [];

  const blocks: ChfVacationPeriodBlock[] = [];
  let currentDates: string[] = [sorted[0]];

  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const next = sorted[i];

    // Verificar se todos os dias entre prev e next são folgas do membro ou feriados
    let onlyNonWorkingBetween = true;
    let cursor = addDaysIso(prev, 1);
    while (cursor < next) {
      if (!isRestDayForChfMember(cursor, member) && !isHoliday2027(cursor)) {
        onlyNonWorkingBetween = false;
        break;
      }
      cursor = addDaysIso(cursor, 1);
    }

    if (onlyNonWorkingBetween) {
      currentDates.push(next);
    } else {
      const startDate = currentDates[0];
      const endDate = currentDates[currentDates.length - 1];
      blocks.push({
        startDate,
        endDate,
        vacationDates: [...currentDates],
        daysCount: currentDates.length,
        isSummerPeriod: startDate <= SUMMER_END_DATE && endDate >= SUMMER_START_DATE,
      });
      currentDates = [next];
    }
  }

  const startDate = currentDates[0];
  const endDate = currentDates[currentDates.length - 1];
  blocks.push({
    startDate,
    endDate,
    vacationDates: [...currentDates],
    daysCount: currentDates.length,
    isSummerPeriod: startDate <= SUMMER_END_DATE && endDate >= SUMMER_START_DATE,
  });

  return blocks;
}

export function getSummerQuinzenaForDate(dateStr: string) {
  if (!isSummerDate(dateStr)) return undefined;
  return CHF_SUMMER_QUINZENAS_2027.find(q => dateStr >= q.startDate && dateStr <= q.endDate);
}

/**
 * Verifica se o conjunto de dias marcados de uma chefia respeita a regra de verão:
 * "Só pode ser escolhida uma quinzena por chefia nos meses de verão (Junho a Setembro)."
 * Permite transição normal de 1–2 dias numa quinzena adjacente caso marque 11 dias úteis
 * seguidos (span <= 18 dias de calendário e <= 11 dias úteis no verão), bloqueando
 * sempre uma segunda quinzena distinta no verão.
 */
export function validateChfSummerRule(dates: string[]): {
  valid: boolean;
  error?: string;
  summerQuinzenaLabel?: string;
} {
  const summerDates = dates.filter(d => isSummerDate(d)).sort();
  if (summerDates.length === 0) {
    return { valid: true };
  }

  const matchedQuinzenasMap = new Map<string, (typeof CHF_SUMMER_QUINZENAS_2027)[number]>();
  for (const d of summerDates) {
    const q = getSummerQuinzenaForDate(d);
    if (q) matchedQuinzenasMap.set(q.id, q);
  }
  const matched = Array.from(matchedQuinzenasMap.values()).sort((a, b) => a.order - b.order);

  if (matched.length === 1) {
    return { valid: true, summerQuinzenaLabel: matched[0].label };
  }

  if (matched.length === 2 && matched[1].order === matched[0].order + 1) {
    const first = summerDates[0];
    const last = summerDates[summerDates.length - 1];
    const spanDays = diffDaysIso(first, last) + 1;
    // Aceita apenas se for um único período de quinzena (<= 11 dias úteis e <= 18 dias de calendário)
    if (summerDates.length <= 11 && spanDays <= 18) {
      return { valid: true, summerQuinzenaLabel: matched[0].label };
    }
  }

  return {
    valid: false,
    error:
      'Só pode ser escolhida uma quinzena por chefia nos meses de verão (Junho a Setembro).',
  };
}

/**
 * Valida a marcação (ou desmarcação) de um dia de férias para uma chefia em FÉRIAS CHF 2027.
 */
export function validateChfToggleDay(params: {
  member: ChfMemberDefinition;
  date: string;
  recordsByMember: Map<string, ChfVacationRecord>;
}): {
  valid: boolean;
  action?: 'ADD' | 'REMOVE';
  nextDates?: string[];
  error?: string;
} {
  const { member, date, recordsByMember } = params;

  if (!isIsoDateValid(date)) {
    return { valid: false, error: 'Data inválida.' };
  }

  const record = recordsByMember.get(member.id);
  const currentDates = record ? [...record.vacationDates] : [];
  const entitledDays = record ? record.entitledDays : member.defaultEntitlement;

  // Se já está marcado, permitir sempre apagar (duplo clique para apagar)
  if (currentDates.includes(date)) {
    return {
      valid: true,
      action: 'REMOVE',
      nextDates: currentDates.filter(d => d !== date).sort(),
    };
  }

  // 1. Janela permitida: 04/01/2027 a 21/11/2027
  if (date < CHF_VACATION_MIN_DATE || date > CHF_VACATION_MAX_DATE) {
    return {
      valid: false,
      error: `As férias das chefias só podem ser marcadas entre ${formatDatePtShort(CHF_VACATION_MIN_DATE)} e ${formatDatePtShort(CHF_VACATION_MAX_DATE)}.`,
    };
  }

  // 2. Semana da Páscoa bloqueada
  if (isEasterBlockedDate(date)) {
    return {
      valid: false,
      error: `Não é permitido marcar férias na Semana da Páscoa de 2027 (${formatDatePtShort(EASTER_BLOCKED_RANGE.startDate)} a ${formatDatePtShort(EASTER_BLOCKED_RANGE.endDate)}).`,
    };
  }

  // 3. Feriados oficiais de Portugal 2027
  const holidayName = PORTUGAL_HOLIDAYS_2027_MAP.get(date);
  if (holidayName) {
    return {
      valid: false,
      error: `Não é permitido marcar férias em feriados oficiais (${formatDatePtShort(date)} — ${holidayName}).`,
    };
  }

  // 4. Folgas da chefia
  if (isRestDayForChfMember(date, member)) {
    return {
      valid: false,
      error: `Não é permitido marcar férias em cima de um dia de folga de ${member.name} (${formatDatePtShort(date)}).`,
    };
  }

  // 5. Direito de dias úteis disponíveis
  if (currentDates.length >= entitledDays) {
    return {
      valid: false,
      error: `${member.name} já atingiu o limite de ${entitledDays} dias úteis de férias. Aumente o direito de dias ou remova um dia marcado.`,
    };
  }

  const nextDates = [...currentDates, date].sort();

  // 6. Regra de Verão: só 1 quinzena nos meses de verão (Junho a Setembro)
  const summerCheck = validateChfSummerRule(nextDates);
  if (!summerCheck.valid) {
    return { valid: false, error: summerCheck.error };
  }

  // 7. Regra de Exclusividade: só pode estar 1 chefia de férias de cada vez
  // Verificar tanto o dia exato como os blocos contínuos de férias de todas as outras chefias
  const candidateBlocks = groupChfVacationDatesIntoBlocks(nextDates, member);

  for (const other of CHF_MEMBERS_2027) {
    if (other.id === member.id) continue;
    const otherRecord = recordsByMember.get(other.id);
    if (!otherRecord || otherRecord.vacationDates.length === 0) continue;

    if (otherRecord.vacationDates.includes(date)) {
      return {
        valid: false,
        error: `Conflito em ${formatDatePtShort(date)}: ${other.name} já tem férias marcadas neste dia. Só pode estar uma chefia de férias de cada vez.`,
      };
    }

    const otherBlocks = groupChfVacationDatesIntoBlocks(otherRecord.vacationDates, other);
    for (const cb of candidateBlocks) {
      for (const ob of otherBlocks) {
        if (cb.startDate <= ob.endDate && cb.endDate >= ob.startDate) {
          return {
            valid: false,
            error: `Conflito com ${other.name} (${formatDatePtShort(ob.startDate)} a ${formatDatePtShort(ob.endDate)}). Só pode estar uma chefia de férias de cada vez.`,
          };
        }
      }
    }
  }

  return {
    valid: true,
    action: 'ADD',
    nextDates,
  };
}

export function buildChfMemberSummary(
  member: ChfMemberDefinition,
  record?: ChfVacationRecord
): ChfMemberSummary {
  const entitledDays =
    record && Number.isInteger(record.entitledDays)
      ? record.entitledDays
      : member.defaultEntitlement;
  const vacationDates = record ? Array.from(new Set(record.vacationDates)).sort() : [];
  const periods = groupChfVacationDatesIntoBlocks(vacationDates, member);
  const bookedDays = vacationDates.length;
  const remainingDays = Math.max(0, entitledDays - bookedDays);
  const summerCheck = validateChfSummerRule(vacationDates);

  return {
    id: member.id,
    name: member.name,
    group: member.group,
    groupLabel: member.groupLabel,
    cycleType: member.cycleType,
    restCycleWeek1Index: member.restCycleWeek1Index,
    restCycleWeek1Label: member.restCycleWeek1Label,
    entitledDays,
    bookedDays,
    remainingDays,
    vacationDates,
    periods,
    hasSummerPeriod: Boolean(summerCheck.summerQuinzenaLabel),
    summerQuinzenaLabel: summerCheck.summerQuinzenaLabel,
    restDays2027: computeChfRestDays2027(member),
  };
}
