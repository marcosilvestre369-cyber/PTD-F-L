import type {
  CollaboratorIpScore,
  DailyTask,
  IpDayBreakdown,
  IpTaskRecord,
} from '../src/types/index.ts';

export const IP_PRINCIPAL_POOL = 5;
export const IP_ADDITIONAL_POOL = 5;
export const IP_SECONDARY_POOL_5_PLUS = 5;
export const IP_SECONDARY_POOL_3_TO_4 = 4.5;
export const IP_SECONDARY_POOL_UNDER_3 = 4;
export const IP_PENALTY_UNMARKED_AFTER_2AM = -0.5;
export const IP_PENALTY_MANUAL_NOT_DONE = -0.1;
export const IP_BONUS_PDE = 0.2;
export const IP_BONUS_STOCK = 0.2;

export function roundIp(value: number): number {
  const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
  return Object.is(rounded, -0) || rounded === 0 ? 0 : rounded;
}

export function normalizeIpTaskText(value: string): string {
  return String(value || '')
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
}

/**
 * Verifica se a tarefa secundária corresponde a "ANÁLISE EXCESSO STOCK".
 * Colaboradores que tenham esta tarefa secundária no dia não recebem o bónus de +0,2
 * por registos de excesso de stock / rotura / revisão nesse dia.
 */
export function isExcessStockAnalysisSecondaryTask(
  task: Pick<DailyTask | IpTaskRecord, 'type' | 'description'>
): boolean {
  if (task.type !== 'SECUNDARIA') return false;
  const norm = normalizeIpTaskText(task.description);
  return (
    norm === 'ANALISE EXCESSO STOCK' ||
    (norm.includes('EXCESSO') && norm.includes('STOCK'))
  );
}

/**
 * Calcula os pontos da categoria de tarefas secundárias conforme o número de tarefas no dia:
 * - >= 5 tarefas: pool total = 5,0 pontos (dividido pelo nº de tarefas)
 * - 3 ou 4 tarefas: pool total = 4,5 pontos (dividido pelo nº de tarefas)
 * - < 3 tarefas (1 ou 2): pool total = 4,0 pontos (dividido pelo nº de tarefas)
 */
export function getSecondaryPool(secondaryCount: number): number {
  if (secondaryCount >= 5) return IP_SECONDARY_POOL_5_PLUS;
  if (secondaryCount >= 3) return IP_SECONDARY_POOL_3_TO_4;
  if (secondaryCount > 0) return IP_SECONDARY_POOL_UNDER_3;
  return 0;
}

export interface DailyIpComputationResult {
  hasTasks: boolean;
  ipDia: number | null;
  breakdown?: IpDayBreakdown;
}

/**
 * Calcula o IP Dia para um colaborador numa data específica.
 *
 * Regras:
 * 1. Tarefas principais: valem 5 pontos se forem feitas (divididos pelo nº de tarefas principais no dia).
 * 2. Tarefas secundárias: valem 5 (>=5 tarefas), 4,5 (3 ou 4 tarefas) ou 4 (<3 tarefas), divididos pelo nº de tarefas secundárias.
 * 3. Tarefas adicionais: valem 5 pontos divididos pelo nº de tarefas adicionais no dia.
 * 4. IP base do dia = média entre as categorias presentes nesse dia (principais, secundárias, adicionais).
 * 5. Penalizações:
 *    - Tarefas por assinalar depois das 02:00 (que passam automaticamente a Não Feitas): -0,5 por tarefa.
 *    - Tarefas assinaladas manualmente como Não Feitas: -0,1 por tarefa.
 * 6. Bónus:
 *    - 1 ou mais pedidos de PDE nesse dia: +0,2 pontos.
 *    - 1 ou mais pedidos de Excesso de Stock ou Rotura/Revisão nesse dia (desde que não tenha a tarefa secundária "ANÁLISE EXCESSO STOCK"): +0,2 pontos.
 */
export function computeDailyIp(params: {
  tasks: Array<Pick<IpTaskRecord, 'type' | 'description' | 'status' | 'autoNotDoneAfterDeadline'>>;
  pdeCount: number;
  stockCount: number;
  isDayClosedAfter2am: boolean;
}): DailyIpComputationResult {
  const { tasks, pdeCount, stockCount, isDayClosedAfter2am } = params;
  if (!tasks || tasks.length === 0) {
    return { hasTasks: false, ipDia: null };
  }

  const principalTasks = tasks.filter(t => t.type === 'PRINCIPAL');
  const secondaryTasks = tasks.filter(t => t.type === 'SECUNDARIA');
  const additionalTasks = tasks.filter(t => t.type === 'ADICIONAL');

  const categoryScores: number[] = [];

  let principalPoints: number | null = null;
  if (principalTasks.length > 0) {
    const doneCount = principalTasks.filter(t => t.status === 'FEITA').length;
    const perTask = IP_PRINCIPAL_POOL / principalTasks.length;
    principalPoints = doneCount * perTask;
    categoryScores.push(principalPoints);
  }

  let secondaryPoints: number | null = null;
  if (secondaryTasks.length > 0) {
    const doneCount = secondaryTasks.filter(t => t.status === 'FEITA').length;
    const pool = getSecondaryPool(secondaryTasks.length);
    const perTask = pool / secondaryTasks.length;
    secondaryPoints = doneCount * perTask;
    categoryScores.push(secondaryPoints);
  }

  let additionalPoints: number | null = null;
  if (additionalTasks.length > 0) {
    const doneCount = additionalTasks.filter(t => t.status === 'FEITA').length;
    const perTask = IP_ADDITIONAL_POOL / additionalTasks.length;
    additionalPoints = doneCount * perTask;
    categoryScores.push(additionalPoints);
  }

  const tasksAverage =
    categoryScores.length > 0
      ? categoryScores.reduce((acc, v) => acc + v, 0) / categoryScores.length
      : 0;

  let unmarkedAfter2amCount = 0;
  let manualNotDoneCount = 0;

  for (const t of tasks) {
    if (t.status === 'NAO_FEITA' && t.autoNotDoneAfterDeadline) {
      unmarkedAfter2amCount += 1;
    } else if (t.status === 'POR_ASSINALAR' && isDayClosedAfter2am) {
      unmarkedAfter2amCount += 1;
    } else if (t.status === 'NAO_FEITA') {
      manualNotDoneCount += 1;
    }
  }

  const unmarkedPenalty = unmarkedAfter2amCount * IP_PENALTY_UNMARKED_AFTER_2AM;
  const manualNotDonePenalty = manualNotDoneCount * IP_PENALTY_MANUAL_NOT_DONE;

  const pdeBonus = pdeCount >= 1 ? IP_BONUS_PDE : 0;
  const hasExcessStockAnalysisTask = secondaryTasks.some(isExcessStockAnalysisSecondaryTask);
  const stockBonus = stockCount >= 1 && !hasExcessStockAnalysisTask ? IP_BONUS_STOCK : 0;

  const ipDia = roundIp(
    tasksAverage + unmarkedPenalty + manualNotDonePenalty + pdeBonus + stockBonus
  );

  return {
    hasTasks: true,
    ipDia,
    breakdown: {
      principalPoints: principalPoints !== null ? roundIp(principalPoints) : null,
      secondaryPoints: secondaryPoints !== null ? roundIp(secondaryPoints) : null,
      additionalPoints: additionalPoints !== null ? roundIp(additionalPoints) : null,
      tasksAverage: roundIp(tasksAverage),
      unmarkedAfter2amCount,
      manualNotDoneCount,
      pdeBonus,
      stockBonus,
    },
  };
}

/**
 * Calcula IP Dia, IP Mês e IP Ano de um colaborador para uma data de referência.
 * - IP Dia: pontuação do dia de referência (null se sem tarefas ou data futura).
 * - IP Mês: média dos IP Dia dos dias de trabalho contabilizados no mês de referência.
 * - IP Ano: média dos IP Mês dos meses com trabalho contabilizado no ano de referência (reset automático na mudança de ano).
 */
export function computeCollaboratorIpScore(params: {
  eligible: boolean;
  referenceDate: string; // YYYY-MM-DD
  todayStr: string; // YYYY-MM-DD (Lisboa)
  officialLaunchDate: string; // YYYY-MM-DD
  tasksByDate: Map<string, IpTaskRecord[]>;
  pdeCountByDate: Map<string, number>;
  stockCountByDate: Map<string, number>;
  isDayClosedAfter2am: (date: string) => boolean;
}): CollaboratorIpScore {
  const {
    eligible,
    referenceDate,
    todayStr,
    officialLaunchDate,
    tasksByDate,
    pdeCountByDate,
    stockCountByDate,
    isDayClosedAfter2am,
  } = params;

  const year = referenceDate.slice(0, 4);
  const month = referenceDate.slice(0, 7);

  if (!eligible) {
    return {
      year,
      month,
      date: referenceDate,
      eligible: false,
      ipDia: null,
      ipMes: 0,
      ipAno: 0,
      monthWorkdaysCount: 0,
      yearMonthsCount: 0,
    };
  }

  const yearPrefix = `${year}-`;
  const dailyScoresByMonth = new Map<string, Array<{ date: string; ipDia: number }>>();

  // 1. Calcular todos os dias do ano <= hoje (nunca incluir dias futuros na média mensal/anual)
  const sortedDates = Array.from(tasksByDate.keys())
    .filter(d => d.startsWith(yearPrefix) && d >= officialLaunchDate && d <= todayStr)
    .sort();

  // Identificar se cada mês já possui dias fechados (anteriores a hoje ou pós-02:00)
  const monthHasClosedDays = new Set<string>();
  for (const d of sortedDates) {
    if (d < todayStr || isDayClosedAfter2am(d)) {
      const dayTasks = tasksByDate.get(d);
      if (dayTasks && dayTasks.length > 0) {
        monthHasClosedDays.add(d.slice(0, 7));
      }
    }
  }

  const computedByDate = new Map<string, DailyIpComputationResult>();

  for (const d of sortedDates) {
    const dayTasks = tasksByDate.get(d) || [];
    if (dayTasks.length === 0) continue;

    const closed = isDayClosedAfter2am(d);
    const pdeCount = pdeCountByDate.get(d) || 0;
    const stockCount = stockCountByDate.get(d) || 0;
    const result = computeDailyIp({
      tasks: dayTasks,
      pdeCount,
      stockCount,
      isDayClosedAfter2am: closed,
    });
    computedByDate.set(d, result);

    if (result.ipDia === null) continue;

    const mKey = d.slice(0, 7);
    const isTodayInProgress = d === todayStr && !closed;
    if (isTodayInProgress) {
      const hasActivityToday =
        dayTasks.some(t => t.status !== 'POR_ASSINALAR') || pdeCount > 0 || stockCount > 0;
      // Só inclui o dia de hoje na média mensal se já teve atividade ou se for o único dia do mês até agora
      if (!hasActivityToday && monthHasClosedDays.has(mKey)) {
        continue;
      }
    }

    const list = dailyScoresByMonth.get(mKey) || [];
    list.push({ date: d, ipDia: result.ipDia });
    dailyScoresByMonth.set(mKey, list);
  }

  // 2. IP Dia para a data de referência selecionada
  let ipDia: number | null = null;
  let dayBreakdown: IpDayBreakdown | undefined = undefined;
  if (referenceDate <= todayStr && referenceDate >= officialLaunchDate) {
    const existingRef = computedByDate.get(referenceDate);
    if (existingRef && existingRef.hasTasks) {
      ipDia = existingRef.ipDia;
      dayBreakdown = existingRef.breakdown;
    } else {
      const refTasks = tasksByDate.get(referenceDate) || [];
      if (refTasks.length > 0) {
        const res = computeDailyIp({
          tasks: refTasks,
          pdeCount: pdeCountByDate.get(referenceDate) || 0,
          stockCount: stockCountByDate.get(referenceDate) || 0,
          isDayClosedAfter2am: isDayClosedAfter2am(referenceDate),
        });
        ipDia = res.ipDia;
        dayBreakdown = res.breakdown;
      }
    }
  }

  // 3. IP Mês (média dos IP Dia do mês de referência)
  const monthAverages = new Map<string, number>();
  for (const [mKey, entries] of dailyScoresByMonth.entries()) {
    if (entries.length === 0) continue;
    const avg = entries.reduce((acc, e) => acc + e.ipDia, 0) / entries.length;
    monthAverages.set(mKey, roundIp(avg));
  }

  const refMonthEntries = dailyScoresByMonth.get(month) || [];
  const ipMes = monthAverages.get(month) ?? 0;

  // 4. IP Ano (média dos IP Mês no ano de referência)
  const activeMonthValues = Array.from(monthAverages.values());
  const ipAno =
    activeMonthValues.length > 0
      ? roundIp(activeMonthValues.reduce((acc, v) => acc + v, 0) / activeMonthValues.length)
      : 0;

  return {
    year,
    month,
    date: referenceDate,
    eligible: true,
    ipDia,
    ipMes,
    ipAno,
    monthWorkdaysCount: refMonthEntries.length,
    yearMonthsCount: activeMonthValues.length,
    dayBreakdown,
  };
}
