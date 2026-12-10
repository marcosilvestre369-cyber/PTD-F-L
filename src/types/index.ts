export type Role = 'ADMIN' | 'ADMIN_2' | 'COLABORADOR' | 'GESTOR_STOCKS_PDE';

export type CollaboratorStatus = 'PENDENTE_ATIVACAO' | 'ATIVO' | 'DESATIVADO';

export type ContractType = 'EFETIVO' | 'CONTRATO';
export type VacationShift = 'MANHA' | 'TARDE';

export interface Collaborator {
  id: string;
  mecanographicNumber: string; // Guardado como texto
  name: string;
  role: Role;
  status: CollaboratorStatus;
  contractType?: ContractType; // Efetivo ou Contrato
  vacationShift?: VacationShift; // Turno para mapa de férias (Manhã / Tarde)
  restCycleWeek1Index?: number; // Índice 0..5 na semana 04/01/2027 a 10/01/2027
  vacationDaysEntitlement?: number; // Direito anual de dias de férias (defeito: 22, ajustável ex: +2 extra = 24)
  ipaLevel?: number; // Nível de multiplicação IPA (0.01 a 0.05), aplicável apenas a COLABORADOR
  pin?: string; // Armazenado no servidor (hash ou PIN individual)
  createdAt: string;
  updatedAt: string;
  lastLoginAt?: string;
  failedAttempts?: number;
  lockedUntil?: string;
}

export type TaskType = 'PRINCIPAL' | 'SECUNDARIA' | 'ADICIONAL';
export type TaskSource = 'PTD' | 'PTS' | 'ADMINISTRADOR';
export type TaskStatus = 'POR_ASSINALAR' | 'FEITA' | 'NAO_FEITA';

export interface TaskHistoryEntry {
  status: TaskStatus;
  observation?: string;
  answeredAt: string;
  answeredBy: string;
}

export interface TaskIpaPoints {
  pending: number; // POR_ASSINALAR (-1.0 a 1.0, passo 0.1)
  done: number; // FEITA (-1.0 a 1.0, passo 0.1)
  notDone: number; // NAO_FEITA (-1.0 a 1.0, passo 0.1)
}

export interface DailyTask {
  id: string;
  collaboratorId: string;
  mecanographicNumber: string;
  collaboratorName: string;
  date: string; // YYYY-MM-DD
  description: string;
  type: TaskType;
  source: TaskSource;
  time?: string; // Horário facultativo da fonte (ex: "07:50", "12:00")
  ipaPoints?: TaskIpaPoints; // Pontos IPA atribuídos pelo administrador (-1 a 1, passo 0.1)
  importId?: string;
  status: TaskStatus;
  observation?: string;
  answeredAt?: string;
  answeredBy?: string;
  updatedAt?: string;
  history: TaskHistoryEntry[];
}

export interface MealSchedule {
  id: string;
  collaboratorId: string;
  mecanographicNumber: string;
  collaboratorName: string;
  date: string; // YYYY-MM-DD
  time: string; // ex: "09:00" ou intervalo "12:00 - 13:00"
  startTime?: string;
  endTime?: string;
  source: 'PTD' | 'PTS' | 'MANUAL';
  importId?: string;
  hasConflict?: boolean;
  conflictDetails?: string;
}

export type ShiftSituation = 'TRABALHO' | 'FOLGA' | 'FÉRIAS' | 'AUSÊNCIA';

export interface ShiftStatusInfo {
  date: string;
  collaboratorNumber: string;
  collaboratorName: string;
  shiftStatus: ShiftSituation;
  label: string;
  description: string;
  mealTime?: string;
  tasksCount: number;
}

export interface Article {
  id: string;
  sku: string; // Código único
  description: string;
  unit: string; // KG ou EA
  barcode?: string;
  category: string; // Frutas, Legumes, Especialidades, Bio, etc.
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export type StockType = 'EXCESSO' | 'ROTURA';
export type StockStatus = 'POR_TRATAR' | 'TRATADO' | 'NAO_CONSIDERADO';
export type StockDateType = "R's" | "Validade";
export type StockExcessAction = 'REVISAO_PARAMETROS' | 'PEDIDO_ACAO';

export interface StockHistoryEntry {
  timestamp: string;
  authorName: string;
  action: string;
  details: string;
}

export interface StockRecord {
  id: string;
  articleId: string;
  articleSku: string;
  articleDescription: string;
  type: StockType;
  registrationDate: string; // YYYY-MM-DD (data do registo operacional)
  treatmentDate: string; // YYYY-MM-DD (data atribuída para tratamento, defeito = registrationDate)
  status: StockStatus;
  authorId: string;
  authorNumber: string;
  authorName: string;
  createdAt: string;
  updatedAt: string;
  // Campos de excesso
  boxes?: number; // Caixas inteiras > 0
  dateType?: StockDateType; // "R's" ou "Validade"
  stockDate?: string; // YYYY-MM-DD
  excessAction?: StockExcessAction; // Revisão de Parâmetros ou Pedido de Ação
  lot?: string; // Legado (não utilizado em novos registos de excesso)
  // Campos de rotura/revisão
  needsReview?: boolean;
  // Observação geral
  observation?: string;
  // Tratamento
  assignedTo?: string; // Responsável facultativo
  resolutionNote?: string;
  resolvedAt?: string;
  resolvedBy?: string;
  history: StockHistoryEntry[];
}

export type ImportStatus = 'CARREGADO' | 'EM_REVISAO' | 'PUBLICADO' | 'ANULADO' | 'FALHOU';

export interface ImportedRowPreview {
  rawLine: string;
  collaboratorName?: string;
  mecanographicNumber?: string;
  date?: string;
  taskType: TaskType;
  description: string;
  time?: string;
  mealTime?: string;
  isMatched: boolean;
  warning?: string;
}

export interface ImportRecord {
  id: string;
  sourceType: 'PTD' | 'PTS';
  week: string; // ex: "9/11 a 15/11"
  fileName: string;
  fileHash: string;
  version: number;
  status: ImportStatus;
  supersededByVersion?: number;
  uploadedAt: string;
  uploadedBy: string;
  publishedAt?: string;
  publishedBy?: string;
  rowCount: number;
  warnings: string[];
  rows: ImportedRowPreview[];
}

export interface AuditLog {
  id: string;
  timestamp: string;
  authorNumber: string;
  authorName: string;
  action: string;
  entity: string;
  details: string;
}

export interface WeeklyTaskCompletion {
  weekStart: string;
  weekEnd: string;
  weekLabel: string;
  totalTasks: number;
  completedTasks: number;
  notDoneTasks: number;
  pendingTasks: number;
  completionRate: number;
}

export interface CollaboratorAnnualScore {
  year: string;
  eligible: boolean;
  taskTotalCount: number;
  taskCompletedCount: number;
  taskNotDoneCount: number;
  taskPendingCount: number;
  taskCompletionRate: number;
  taskCompletedPoints: number;
  taskNotDonePoints: number;
  taskPendingPoints: number;
  daily100Count: number;
  daily100Points: number;
  weeklyOver95Count: number;
  weeklyOver95Points: number;
  tasksNetPoints: number;
  stockAddedCount: number;
  stockAddedPoints: number;
  stockTreatedCount: number;
  stockTreatedPoints: number;
  stockNotConsideredCount?: number;
  stockNotConsideredPoints?: number;
  stockNetPoints: number;
  pdeAddedCount: number;
  pdeAddedPoints: number;
  pdeResolvedCount: number;
  pdeResolvedPoints: number;
  pdeNetPoints: number;
  ipaLevel?: number;
  rawTotalPoints?: number;
  adjustmentPoints?: number;
  totalPoints: number;
}

export interface IpaTaskSnapshot {
  taskId: string;
  description: string;
  type: TaskType;
  source: TaskSource;
  status: TaskStatus;
  ipaPoints?: TaskIpaPoints;
  answeredAt?: string;
  updatedAt?: string;
}

export interface IpaDaySnapshot {
  id: string; // ipa-day-{mecanographicNumber}-{date}
  docType?: 'IPA_DAY_SNAPSHOT';
  mecanographicNumber: string;
  date: string; // YYYY-MM-DD
  tasks: IpaTaskSnapshot[];
  updatedAt: string;
}

export interface IpaManualAdjustment {
  id: string; // ipa-adj-{mecanographicNumber}-{year}
  docType?: 'IPA_ADJUSTMENT';
  mecanographicNumber: string;
  year: string; // YYYY
  pointsDelta: number; // Ajuste direto na pontuação IPA final
  note?: string;
  updatedAt: string;
  updatedByName?: string;
}

export interface WorkingCollaboratorDailyProgress {
  mecanographicNumber: string;
  name: string;
  mealTime?: string;
  totalTasks: number;
  completedTasks: number;
  notDoneTasks: number;
  pendingTasks: number;
  completionRate: number;
  annualScore: CollaboratorAnnualScore;
}

export interface TaskPerformanceResponse {
  collaboratorNumber?: string;
  collaboratorName?: string;
  role?: Role;
  currentWeek: WeeklyTaskCompletion;
  selectedWeek: WeeklyTaskCompletion;
  annualScore: CollaboratorAnnualScore | null;
  workingCollaboratorsDaily?: WorkingCollaboratorDailyProgress[];
}

export interface CollaboratorTaskSummary {
  mecanographicNumber: string;
  name: string;
  role?: Role;
  totalTasks: number;
  completedTasks: number;
  notDoneTasks: number;
  pendingTasks: number;
  completionRate: number;
  weeklyCompletionRate?: number;
  weeklyCompletedTasks?: number;
  weeklyTotalTasks?: number;
  weeklyLabel?: string;
  annualScore?: CollaboratorAnnualScore;
}

export type ReportScope = 'STOCKS' | 'PDE' | 'TAREFAS' | 'TODOS';
export type ReportPeriod = 'DIA' | 'SEMANA' | 'MES' | 'ANO';

export interface DailyReportSummary {
  reportDate: string;
  period?: ReportPeriod;
  reportScope?: ReportScope;
  periodLabel?: string;
  sectionName: string;
  generatedAt: string;
  filters: {
    articleQuery?: string;
    type?: string;
    status?: string;
    period?: ReportPeriod;
    reportScope?: ReportScope;
  };
  metrics: {
    excessCount: number;
    excessBoxesTotal: number;
    distinctArticlesExcess: number;
    ruptureCount: number;
    pendingTreatmentCount: number;
  };
  dayExcessRecords: StockRecord[];
  dayRuptureRecords: StockRecord[];
  previousPendingRecords: StockRecord[];
  previousPendingMetrics: {
    count: number;
    excessCount: number;
    excessBoxesTotal: number;
    ruptureCount: number;
  };
  // Dados de PDE no Relatório Diário
  pdeMetrics?: {
    totalCount: number;
    pendingCount: number;
    resolvedCount: number;
    notConsideredCount?: number;
  };
  pdeRecords?: PdeRequest[];
  // Desempenho de tarefas por colaborador
  collaboratorTasks?: CollaboratorTaskSummary[];
  tasksMetrics?: {
    totalTasks: number;
    completedTasks: number;
    notDoneTasks: number;
    pendingTasks: number;
    globalCompletionRate: number;
  };
}

export interface UserSession {
  token: string;
  user: Collaborator;
}

export interface DailyStatistic {
  id: string;
  date: string;
  totalTasks: number;
  completedTasks: number;
  notDoneTasks: number;
  pendingTasks: number;
  completionRate: number;
  totalExcessItems: number;
  totalExcessBoxes: number;
  totalRuptures: number;
  resolvedStocks: number;
  pendingStocks: number;
  activeCollaboratorsCount: number;
  updatedAt: string;
}

export type PdeStatus = 'PENDENTE' | 'RESOLVIDO' | 'NAO_CONSIDERADO';

export interface PdeHistoryEntry {
  timestamp: string;
  authorNumber?: string;
  authorName: string;
  action: string;
  previousStatus?: PdeStatus;
  newStatus?: PdeStatus;
  details: string;
}

export interface PdeRequest {
  id: string;
  articleId: string;
  sku: string;
  articleDescription: string;
  category?: string;
  unit?: string;
  quantityUnits?: number; // quantidade em unidades (inteiro > 0)
  batchNumber: string; // lote do artigo
  arrivalDate: string; // dia em que chegou (YYYY-MM-DD, estritamente do próprio dia)
  expirationDate: string; // validade do artigo (YYYY-MM-DD)
  defectReason: string; // motivo de qualidade
  notes?: string; // observações adicionais
  photos: string[]; // até 5 fotografias (apagadas quando dado como resolvido ou não considerado)
  submittedByNumber: string;
  submittedByName: string;
  submittedAt: string;
  updatedAt?: string;
  status: PdeStatus;
  resolvedAt?: string;
  resolvedByNumber?: string;
  resolvedByName?: string;
  resolutionNotes?: string;
  resolutionAction?: string;
  history?: PdeHistoryEntry[];
}

export type NotificationCategory = 'TAREFA' | 'STOCK' | 'PDE';

export interface InAppNotification {
  id: string;
  recipientNumber: string; // Número mecanográfico do colaborador destinatário
  recipientName?: string;
  senderNumber: string;
  senderName: string;
  category?: NotificationCategory;
  title: string;
  message: string;
  taskId?: string;
  stockId?: string;
  pdeId?: string;
  date: string; // YYYY-MM-DD
  createdAt: string; // ISO String
  read: boolean;
}

export interface DailySalesEntry {
  id: string; // sales-day-YYYY-MM-DD
  docType?: 'SALES_ENTRY';
  date: string; // 2026-12-01 .. 2026-12-31
  amount: number; // EUR
  updatedAt: string; // ISO String
  updatedByNumber: string;
  updatedByName: string;
}

export interface SalesPopupAck {
  id: string; // sales-ack-{mecanographicNumber}
  docType?: 'SALES_POPUP_ACK';
  mecanographicNumber: string;
  lastSeenSaleDate: string; // YYYY-MM-DD
  lastSeenSaleUpdatedAt: string; // ISO String
  seenAt: string; // ISO String
}

export interface SalesDayRow {
  day: number;
  date2025: string;
  date2026: string;
  sales2025: number;
  cumulative2025: number;
  sales2026: number | null;
  cumulative2026: number | null;
  dayGrowthAmount: number | null;
  dayGrowthPct: number | null;
  cumulativeGrowthAmount: number | null;
  cumulativeGrowthPct: number | null;
  updatedAt?: string;
  updatedByName?: string;
}

export interface SalesDashboardSummary {
  year: number;
  month: number;
  suggestedYesterdayDate: string;
  todayDate: string;
  december2025Total: number;
  december2026Total: number;
  decemberTarget: number;
  decemberRemaining: number;
  decemberSurplus: number;
  decemberProgressPct: number;
  annualBaseNov: number;
  annual2026Total: number;
  annualTarget: number;
  annualRemaining: number;
  annualSurplus: number;
  annualProgressPct: number;
  enteredDaysCount: number;
  comparable2025Total: number;
  cumulative2025ToLastEntered: number;
  cumulativeGrowthAmount: number | null;
  cumulativeGrowthPct: number | null;
  latestDay: SalesDayRow | null;
  days: SalesDayRow[];
}

export interface CollaboratorSalesPopupData {
  saleDate: string;
  saleUpdatedAt: string;
  saleDaySales2026: number;
  saleDaySales2025: number;
  dayGrowthAmount: number;
  dayGrowthPct: number | null;
  december2026Total: number;
  decemberTarget: number;
  decemberRemaining: number;
  decemberSurplus: number;
  decemberProgressPct: number;
  annualBaseNov: number;
  annual2026Total: number;
  annualTarget: number;
  annualRemaining: number;
  annualSurplus: number;
  annualProgressPct: number;
  enteredDaysCount: number;
  cumulativeGrowthPct: number | null;
}

export interface SalesPopupResponse {
  shouldShow: boolean;
  popup: CollaboratorSalesPopupData | null;
}

// ---------------- FÉRIAS 2027 ----------------

export type VacationPhaseNumber = 1 | 2 | 3;

export interface VacationPhaseConfig {
  phase: VacationPhaseNumber;
  label: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  minDays: number;
  maxDays: number;
  usesQuinzena: boolean;
  allowedStartMin: string;
  allowedEndMax: string;
  description: string;
}

export interface VacationHoliday {
  date: string; // YYYY-MM-DD
  name: string;
}

export interface VacationQuinzena {
  id: string; // ex: "2027-02-Q1"
  label: string; // ex: "1.ª Quinzena Fev (01/02 a 15/02)"
  month: number; // 2..11
  half: 1 | 2;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  isSummer: boolean; // Junho a Setembro
  isEasterBlocked: boolean;
}

export interface VacationPeriod {
  id: string; // vac-period-{mecanographicNumber}-{year}-p{phase}-{ts}
  docType?: 'VACATION_PERIOD';
  year: number; // 2027
  phase: VacationPhaseNumber;
  collaboratorId: string;
  mecanographicNumber: string;
  collaboratorName: string;
  shift: VacationShift;
  quinzenaId?: string;
  quinzenaLabel?: string;
  startDate: string; // YYYY-MM-DD (primeiro dia útil de férias)
  endDate: string; // YYYY-MM-DD (último dia útil de férias)
  vacationDates: string[]; // Lista exata dos dias úteis contados como férias (exclui folgas e feriados)
  daysCount: number;
  isSummerPeriod: boolean; // Toca Junho..Setembro
  createdAt: string;
  createdByNumber: string;
  createdByName: string;
  updatedAt: string;
}

export interface VacationPopupAck {
  id: string; // vac-ack-{mecanographicNumber}-{year}
  docType?: 'VACATION_POPUP_ACK';
  year: number;
  mecanographicNumber: string;
  phase: VacationPhaseNumber;
  lastSeenDate: string; // YYYY-MM-DD (Lisboa)
  seenAt: string; // ISO
}

export interface VacationCollaboratorSummary {
  id: string;
  mecanographicNumber: string;
  name: string;
  role: Role;
  contractType: ContractType;
  shift: VacationShift;
  restCycleWeek1Index: number;
  restCycleWeek1Label: string;
  entitledDays: number;
  bookedDays: number;
  remainingDays: number;
  hasTenDayPeriod: boolean;
  hasSummerPeriod: boolean;
  periods: VacationPeriod[];
  restDays2027: string[]; // Todas as folgas calculadas em 2027 (YYYY-MM-DD)
}

export interface VacationOverviewResponse {
  year: number;
  todayDate: string;
  activePhase: VacationPhaseConfig | null;
  phases: VacationPhaseConfig[];
  holidays: VacationHoliday[];
  easterBlockedRange: {
    startDate: string;
    endDate: string;
    easterSunday: string;
    label: string;
  };
  quinzenas: VacationQuinzena[];
  collaborators: VacationCollaboratorSummary[];
  periods: VacationPeriod[];
  currentUserSummary: VacationCollaboratorSummary | null;
  canBookNow: boolean;
  canBookReason?: string;
}

export interface VacationPopupResponse {
  shouldShow: boolean;
  phase: VacationPhaseConfig | null;
  todayDate: string;
  collaborator: VacationCollaboratorSummary | null;
  overview?: VacationOverviewResponse;
}

// ---------------- FÉRIAS CHF 2027 (Chefias Frescos Cascais) ----------------

export type ChfGroup = 'CHEFE_DEPARTAMENTO' | 'CHEFIAS_FRESCOS';
export type ChfCycleType = 'SIX_WEEK_STANDARD' | 'SANDRA_ALTERNATING';

export interface ChfVacationRecord {
  id: string; // chf-vac-{memberId}-2027
  docType?: 'CHF_VACATION_RECORD';
  year: number; // 2027
  memberId: string;
  entitledDays: number;
  vacationDates: string[]; // YYYY-MM-DD ordenados
  updatedAt: string;
  updatedByNumber?: string;
  updatedByName?: string;
}

export interface ChfVacationPeriodBlock {
  startDate: string;
  endDate: string;
  vacationDates: string[];
  daysCount: number;
  isSummerPeriod: boolean;
}

export interface ChfMemberSummary {
  id: string;
  name: string;
  group: ChfGroup;
  groupLabel: string;
  cycleType: ChfCycleType;
  restCycleWeek1Index?: number;
  restCycleWeek1Label: string;
  entitledDays: number;
  bookedDays: number;
  remainingDays: number;
  vacationDates: string[];
  periods: ChfVacationPeriodBlock[];
  hasSummerPeriod: boolean;
  summerQuinzenaLabel?: string;
  restDays2027: string[];
}

export interface ChfVacationOverviewResponse {
  year: number;
  todayDate: string;
  allowedMinDate: string; // 2027-01-04
  allowedMaxDate: string; // 2027-11-21
  canEdit: boolean; // Apenas ADMINISTRADOR 2
  holidays: VacationHoliday[];
  easterBlockedRange: {
    startDate: string;
    endDate: string;
    easterSunday: string;
    label: string;
  };
  members: ChfMemberSummary[];
}


