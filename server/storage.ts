import fs from 'fs';
import path from 'path';
import type {
  Collaborator,
  Article,
  DailyTask,
  MealSchedule,
  StockRecord,
  StockStatus,
  StockExcessAction,
  ImportRecord,
  AuditLog,
  TaskStatus,
  DailyReportSummary,
  ShiftStatusInfo,
  PdeRequest,
  PdeStatus,
  PdeHistoryEntry,
  Role,
  ReportScope,
  ReportPeriod,
  InAppNotification,
  WeeklyTaskCompletion,
  CollaboratorIpScore,
  TaskPerformanceResponse,
  DailySalesEntry,
  SalesPopupAck,
  SalesDashboardSummary,
  SalesPopupResponse,
  IpTaskRecord,
  IpDayRecord,
  ContractType,
  VacationShift,
  VacationPeriod,
  VacationPopupAck,
  VacationPhaseNumber,
  VacationCollaboratorSummary,
  VacationOverviewResponse,
  VacationPopupResponse,
  ChfVacationRecord,
  ChfVacationOverviewResponse,
} from '../src/types/index.ts';
import {
  buildSalesDashboardSummary,
  buildCollaboratorSalesPopupData,
} from './salesData.ts';
import {
  isAutoManagedGestorDataRTask,
  matchesGestorDataRTargetTask,
  normalizeIntegrationText,
  parseGestorDataREventPayload,
  type ParsedGestorDataREvent,
} from './gestorDataRIntegration.ts';
import {
  VACATION_YEAR,
  DEFAULT_VACATION_ENTITLEMENT,
  MIN_VACATION_ENTITLEMENT,
  MAX_VACATION_ENTITLEMENT,
  EASTER_BLOCKED_RANGE,
  PORTUGAL_HOLIDAYS_2027,
  QUINZENAS_2027,
  REST_CYCLE_SEQUENCE,
  VACATION_PHASES_2027,
  findDefaultVacationProfile,
  getCarryOverVacationPeriodsForCollaborator,
  getMonthlyShiftOverridesForCollaborator,
  computeAllRestDaysForYear,
  computeMovedRestDaysForYear,
  getActiveVacationPhase,
  getPhaseConfig,
  validateVacationBooking,
  validateCollaboratorToggleDay,
  validateAndComputeMoveRestDay,
  formatDatePtShort,
} from './vacationRules.ts';
import {
  CHF_MEMBERS_2027,
  CHF_VACATION_MIN_DATE,
  CHF_VACATION_MAX_DATE,
  CHF_DEFAULT_ENTITLEMENT,
  CHF_MIN_ENTITLEMENT,
  CHF_MAX_ENTITLEMENT,
  findChfMember,
  validateChfToggleDay,
  buildChfMemberSummary,
} from './chfVacationRules.ts';
import {
  computeCollaboratorIpScore,
  normalizeIpTaskText,
  roundIp,
} from './ipRules.ts';
import {
  INITIAL_COLLABORATORS,
  INITIAL_ARTICLES,
  CATALOG_VERSION,
  CATALOG_UPDATED_AT,
  REMOVED_CATALOG_IDS,
  REMOVED_COLLABORATOR_NUMBERS,
  REMOVED_COLLABORATOR_IDS,
} from './initialData.ts';
import {
  ALL_SYNC_COLLECTIONS,
  DELTA_SUPPORTED_COLLECTIONS,
  syncAllToFirestore,
  syncDocument,
  deleteDocument,
  syncDocumentsBatch,
  deleteDocumentsBatch,
  deleteDocumentsByField,
  fetchFirestoreSyncMeta,
  updateFirestoreSyncMeta,
  loadCollectionsFromFirestore,
  loadAuditsFromFirestore,
  loadPendingGestorDataREventsFromFirestore,
  loadTodayGestorDataREventsFromFirestore,
  loadProcessedGestorDataREventsFromFirestore,
  subscribePendingGestorDataREvents,
  markGestorDataREventProcessedInFirestore,
  hasExternalGestorDataRFirebaseConfig,
  getFirebaseConfigInfo,
  isFirestoreInQuotaBackoff,
} from './firebaseSync.ts';
import type {
  DailyStatistic,
  SyncCollectionName,
  FirestoreGestorDataREventDoc,
} from './firebaseSync.ts';

export interface LisbonDateTimeParts {
  dateStr: string;
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  isoDay: number; // 1 = Segunda ... 7 = Domingo
}

const LISBON_DATE_TIME_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Lisbon',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

export function getLisbonDateTimeParts(now: Date = new Date()): LisbonDateTimeParts {
  const formatter = LISBON_DATE_TIME_FORMATTER;
  const parts = formatter.formatToParts(now);
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const year = parseInt(map.year, 10);
  const month = parseInt(map.month, 10);
  const day = parseInt(map.day, 10);
  const hour = parseInt(map.hour, 10) % 24;
  const minute = parseInt(map.minute, 10);
  const second = parseInt(map.second, 10);
  const dateStr = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const utcDay = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  const isoDay = utcDay === 0 ? 7 : utcDay;
  return { dateStr, year, month, day, hour, minute, second, isoDay };
}

function shiftDateIso(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) + deltaDays * 86400000).toISOString().split('T')[0];
}

export function getWeekBoundsFromDate(dateStr: string, referenceYear?: number): {
  weekStart: string;
  weekEnd: string;
  weekLabel: string;
} {
  const [y, m, d] = dateStr.split('-').map(Number);
  const utcDate = new Date(Date.UTC(y, m - 1, d));
  const utcDay = utcDate.getUTCDay();
  const isoDay = utcDay === 0 ? 7 : utcDay;
  const mon = new Date(utcDate.getTime() - (isoDay - 1) * 86400000);
  const sun = new Date(mon.getTime() + 6 * 86400000);
  const refYear = referenceYear ?? getLisbonDateTimeParts().year;
  const crossesYear = mon.getUTCFullYear() !== sun.getUTCFullYear();
  const fmtDay = (dt: Date) =>
    `${String(dt.getUTCDate()).padStart(2, '0')}/${String(dt.getUTCMonth() + 1).padStart(2, '0')}${
      crossesYear || dt.getUTCFullYear() !== refYear ? `/${dt.getUTCFullYear()}` : ''
    }`;
  return {
    weekStart: mon.toISOString().split('T')[0],
    weekEnd: sun.toISOString().split('T')[0],
    weekLabel: `Semana ${fmtDay(mon)} a ${fmtDay(sun)}`,
  };
}

export function getSuggestedNextWeekLabel(now: Date = new Date()): string {
  const lisbon = getLisbonDateTimeParts(now);
  const currentWeek = getWeekBoundsFromDate(lisbon.dateStr, lisbon.year);
  const [cy, cm, cd] = currentWeek.weekStart.split('-').map(Number);
  const nextMonStr = new Date(Date.UTC(cy, cm - 1, cd) + 7 * 86400000).toISOString().split('T')[0];
  return getWeekBoundsFromDate(nextMonStr, lisbon.year).weekLabel;
}

export function getCollaboratorVisibleWeekWindow(now: Date = new Date()) {
  const lisbon = getLisbonDateTimeParts(now);
  const currentWeek = getWeekBoundsFromDate(lisbon.dateStr, lisbon.year);
  const [cy, cm, cd] = currentWeek.weekStart.split('-').map(Number);
  const prevMonStr = new Date(Date.UTC(cy, cm - 1, cd) - 7 * 86400000).toISOString().split('T')[0];
  const previousWeek = getWeekBoundsFromDate(prevMonStr, lisbon.year);
  // Sempre que uma semana termina, fica disponível para o colaborador apenas nas 3 primeiras horas da semana que se inicia (Segunda 00:00:00 a 02:59:59)
  const isInPreviousWeekGracePeriod = lisbon.isoDay === 1 && lisbon.hour < 3;
  return {
    todayStr: lisbon.dateStr,
    currentYear: lisbon.year,
    currentWeek,
    previousWeek,
    isInPreviousWeekGracePeriod,
  };
}

/**
 * Colaboradores só podem alterar o estado das tarefas de um dia até às 02:00 (hora de Lisboa) do dia seguinte.
 * A partir das 02:00 do dia seguinte, o estado fica bloqueado para colaboradores.
 */
export function isTaskStatusLockedForCollaborator(taskDate: string, now: Date = new Date()): boolean {
  if (!taskDate || !/^\d{4}-\d{2}-\d{2}$/.test(taskDate)) return false;
  const [y, m, d] = taskDate.split('-').map(Number);
  const nextDayStr = new Date(Date.UTC(y, m - 1, d) + 86400000).toISOString().split('T')[0];
  const lisbon = getLisbonDateTimeParts(now);

  if (lisbon.dateStr > nextDayStr) return true;
  if (lisbon.dateStr === nextDayStr && lisbon.hour >= 2) return true;
  return false;
}

/**
 * Início oficial de utilização da aplicação: 23/11/2026 (00:00 hora de Lisboa = WET UTC+0).
 * Todos os processos abertos e registos de teste anteriores a esta data são limpos
 * e a contagem do IP inicia a partir de 23/11/2026.
 */
export const OFFICIAL_LAUNCH_DATE = '2026-11-23';
export const OFFICIAL_LAUNCH_CUTOFF_ISO = '2026-11-23T00:00:00.000Z';

function normalizeStockStatus(raw: string | undefined): StockStatus {
  if (raw === 'TRATADO' || raw === 'RESOLVIDO') return 'TRATADO';
  if (raw === 'NAO_CONSIDERADO') return 'NAO_CONSIDERADO';
  return 'POR_TRATAR';
}

function normalizePdeStatus(raw: string | undefined): PdeStatus {
  if (raw === 'RESOLVIDO') return 'RESOLVIDO';
  if (raw === 'NAO_CONSIDERADO' || raw === 'REJEITADO') return 'NAO_CONSIDERADO';
  return 'PENDENTE';
}

const IP_HISTORY_RECOVERY_VERSION = '2026-12-13-ip-v1';

interface AppStore {
  catalogVersion?: string;
  officialLaunchResetApplied?: string;
  ipHistoryRecoveryVersion?: string;
  collaborators: Collaborator[];
  articles: Article[];
  tasks: DailyTask[];
  meals: MealSchedule[];
  stocks: StockRecord[];
  imports: ImportRecord[];
  audits: AuditLog[];
  pdes: PdeRequest[];
  notifications: InAppNotification[];
  salesEntries: DailySalesEntry[];
  salesPopupAcks: SalesPopupAck[];
  ipDayRecords: IpDayRecord[];
  vacationPeriods: VacationPeriod[];
  vacationPopupAcks: VacationPopupAck[];
  chfVacationRecords: ChfVacationRecord[];
  deletedImportIds?: string[];
  processedGestorEventIds?: string[];
  firestoreSyncMeta?: {
    collections: Partial<Record<SyncCollectionName, string>>;
    deletions?: Partial<Record<SyncCollectionName, string>>;
    lastFullSyncAt?: string;
  };
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DATA_FILE = path.join(DATA_DIR, 'store.json');
const SYNC_META_FULL_REFRESH_MS = 7 * 24 * 60 * 60 * 1000;

class StorageManager {
  private store: AppStore;
  private isLoaded = false;
  private hadLocalStore = false;
  private hydrationPromise: Promise<void> = Promise.resolve();
  private mutatedKeys = new Set<string>();
  private pendingSyncUpserts = new Map<string, { collection: string; id: string; data: any }>();
  private pendingSyncDeletes = new Map<string, { collection: string; id: string }>();
  private pendingFlushTimer: ReturnType<typeof setTimeout> | null = null;
  private deadlineSweepTimer: ReturnType<typeof setInterval> | null = null;
  private lastDeadlineSweepMinute = '';
  private isFlushingPending = false;
  private readonly instanceId = `srv-${Math.random().toString(36).slice(2, 10)}`;
  private dataRevision = 0;
  private performanceCache = new Map<string, TaskPerformanceResponse>();
  private principalAutoCheckCache = new Map<string, 'DONE' | 'NONE'>();
  private dirtySyncMetaCollections = new Set<SyncCollectionName>();
  private dirtySyncMetaDeletions = new Set<SyncCollectionName>();
  private syncMetaFlushTimer: ReturnType<typeof setTimeout> | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private isSavingDisk = false;
  private needsSaveAgain = false;
  private gestorDataRUnsubscribe: (() => void) | null = null;
  private gestorDataRListenerActive = false;
  private gestorDataRListenerHealthy = false;
  private gestorDataRListenerKey: string | null = null;
  private replayedHistoryDates = new Set<string>();
  private gestorDataRReconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private processingGestorEventIds = new Set<string>();
  private deferredTodayGestorEvents = new Map<string, FirestoreGestorDataREventDoc>();

  constructor() {
    this.store = {
      collaborators: [],
      articles: [],
      tasks: [],
      meals: [],
      stocks: [],
      imports: [],
      audits: [],
      pdes: [],
      notifications: [],
      salesEntries: [],
      salesPopupAcks: [],
      ipDayRecords: [],
      vacationPeriods: [],
      vacationPopupAcks: [],
      chfVacationRecords: [],
      deletedImportIds: [],
    };
    this.init();
    this.registerShutdownFlush();
  }

  private registerShutdownFlush(): void {
    const flushNow = () => {
      if (this.saveTimer) {
        clearTimeout(this.saveTimer);
        this.saveTimer = null;
        this.writeStoreSync();
      }
      if (this.gestorDataRReconnectTimer) {
        clearTimeout(this.gestorDataRReconnectTimer);
        this.gestorDataRReconnectTimer = null;
      }
      this.stopGestorDataRRealtimeSync();
    };
    process.once('beforeExit', flushNow);
    process.once('SIGTERM', () => {
      flushNow();
      process.exit(0);
    });
    process.once('SIGINT', () => {
      flushNow();
      process.exit(0);
    });
  }

  private bumpDataRevision(clearPrincipalCache = false): void {
    this.dataRevision += 1;
    if (this.performanceCache.size > 0) {
      this.performanceCache.clear();
    }
    if (clearPrincipalCache && this.principalAutoCheckCache.size > 0) {
      this.principalAutoCheckCache.clear();
    }
  }

  private isSyncCollectionName(name: string): name is SyncCollectionName {
    return (ALL_SYNC_COLLECTIONS as readonly string[]).includes(name);
  }

  private noteCollectionSyncedToFirestore(collection: string, isDeletion = false): void {
    if (!this.isSyncCollectionName(collection)) return;
    const nowIso = new Date().toISOString();
    if (!this.store.firestoreSyncMeta) {
      this.store.firestoreSyncMeta = { collections: {}, deletions: {} };
    }
    this.store.firestoreSyncMeta.collections[collection] = nowIso;
    this.dirtySyncMetaCollections.add(collection);
    if (isDeletion) {
      if (!this.store.firestoreSyncMeta.deletions) {
        this.store.firestoreSyncMeta.deletions = {};
      }
      this.store.firestoreSyncMeta.deletions[collection] = nowIso;
      this.dirtySyncMetaDeletions.add(collection);
    }

    if (!this.syncMetaFlushTimer) {
      this.syncMetaFlushTimer = setTimeout(() => {
        this.syncMetaFlushTimer = null;
        void this.flushSyncMetaToFirestore();
      }, 8_000);
      if (typeof (this.syncMetaFlushTimer as any).unref === 'function') {
        (this.syncMetaFlushTimer as any).unref();
      }
    }
  }

  private async flushSyncMetaToFirestore(): Promise<void> {
    if (this.dirtySyncMetaCollections.size === 0 && this.dirtySyncMetaDeletions.size === 0) return;
    if (isFirestoreInQuotaBackoff()) return;
    const cols = Array.from(this.dirtySyncMetaCollections);
    const delCols = Array.from(this.dirtySyncMetaDeletions);
    this.dirtySyncMetaCollections.clear();
    this.dirtySyncMetaDeletions.clear();

    const patch: Partial<Record<SyncCollectionName, string>> = {};
    const delPatch: Partial<Record<SyncCollectionName, string>> = {};
    const localCols = this.store.firestoreSyncMeta?.collections || {};
    const localDels = this.store.firestoreSyncMeta?.deletions || {};
    const fallbackIso = new Date().toISOString();
    for (const col of cols) {
      patch[col] = localCols[col] || fallbackIso;
    }
    for (const col of delCols) {
      delPatch[col] = localDels[col] || fallbackIso;
    }

    const ok = await updateFirestoreSyncMeta(
      patch,
      this.instanceId,
      delCols.length > 0 ? delPatch : undefined
    );
    if (!ok) {
      for (const col of cols) {
        this.dirtySyncMetaCollections.add(col);
      }
      for (const col of delCols) {
        this.dirtySyncMetaDeletions.add(col);
      }
    } else {
      this.save();
    }
  }

  public async ready(): Promise<void> {
    // Se já temos cache local em disco (store.json), esperar no máximo 800ms pela verificação sentinela
    // para que o login seja instantâneo mesmo em arranques a frio no Hostinger.
    const maxWaitMs = this.hadLocalStore ? 800 : 8000;
    await Promise.race([
      this.hydrationPromise,
      new Promise<void>(resolve => setTimeout(resolve, maxWaitMs)),
    ]);
  }

  private async waitBrieflyForFirestore(ops: Promise<any>, maxMs = 1500): Promise<void> {
    try {
      await Promise.race([
        ops.catch(err => console.warn('[Firebase] Aviso de sincronização em background:', err)),
        new Promise<void>(resolve => setTimeout(resolve, maxMs)),
      ]);
    } catch {
      // Nunca bloquear a resposta HTTP por falha/latência do Firestore
    }
  }

  private schedulePendingFlush(delayMs?: number): void {
    if (this.pendingSyncUpserts.size === 0 && this.pendingSyncDeletes.size === 0) return;
    if (this.pendingFlushTimer) return;
    const waitMs = delayMs ?? (isFirestoreInQuotaBackoff() ? 65_000 : 30_000);
    this.pendingFlushTimer = setTimeout(() => {
      this.pendingFlushTimer = null;
      this.flushPendingFirestore().catch(err => {
        console.warn('[Firebase] Erro ao reenviar alterações pendentes:', err);
      });
    }, waitMs);
  }

  private async flushPendingFirestore(): Promise<void> {
    if (this.isFlushingPending) return;
    if (this.pendingSyncUpserts.size === 0 && this.pendingSyncDeletes.size === 0) return;
    if (isFirestoreInQuotaBackoff()) {
      this.schedulePendingFlush(65_000);
      return;
    }

    this.isFlushingPending = true;
    try {
      const upsertsByCol = new Map<string, Array<{ key: string; data: any }>>();
      for (const [key, item] of this.pendingSyncUpserts.entries()) {
        const list = upsertsByCol.get(item.collection) || [];
        list.push({ key, data: item.data });
        upsertsByCol.set(item.collection, list);
      }

      for (const [col, entries] of upsertsByCol.entries()) {
        const ok = await syncDocumentsBatch(
          col,
          entries.map(e => e.data)
        );
        if (ok) {
          for (const e of entries) {
            if (this.pendingSyncUpserts.get(e.key)?.data === e.data) {
              this.pendingSyncUpserts.delete(e.key);
            }
          }
        }
      }

      const deletesByCol = new Map<string, Array<{ key: string; id: string }>>();
      for (const [key, item] of this.pendingSyncDeletes.entries()) {
        const list = deletesByCol.get(item.collection) || [];
        list.push({ key, id: item.id });
        deletesByCol.set(item.collection, list);
      }

      for (const [col, entries] of deletesByCol.entries()) {
        const ok = await deleteDocumentsBatch(
          col,
          entries.map(e => e.id)
        );
        if (ok) {
          for (const e of entries) {
            this.pendingSyncDeletes.delete(e.key);
          }
        }
      }
    } finally {
      this.isFlushingPending = false;
      if (this.pendingSyncUpserts.size > 0 || this.pendingSyncDeletes.size > 0) {
        this.schedulePendingFlush();
      }
    }
  }

  private async persistToFirestore(collection: string, id: string, data: any): Promise<void> {
    const key = `${collection}:${id}`;
    this.mutatedKeys.add(key);
    this.pendingSyncDeletes.delete(key);
    this.bumpDataRevision(collection === 'tasks' || collection === 'imports');
    const snapshot = JSON.parse(JSON.stringify(data));
    const ok = await syncDocument(collection, id, snapshot);
    if (!ok) {
      this.pendingSyncUpserts.set(key, { collection, id, data: snapshot });
      this.schedulePendingFlush();
    } else {
      this.pendingSyncUpserts.delete(key);
      this.noteCollectionSyncedToFirestore(collection);
    }
  }

  private async persistBatchToFirestore(
    collection: string,
    items: Array<{ id: string } & Record<string, any>>
  ): Promise<void> {
    if (!items || items.length === 0) return;
    this.bumpDataRevision(collection === 'tasks' || collection === 'imports');
    const snapshots = items.map(item => {
      const key = `${collection}:${item.id}`;
      this.mutatedKeys.add(key);
      this.pendingSyncDeletes.delete(key);
      return { key, id: item.id, data: JSON.parse(JSON.stringify(item)) };
    });
    const ok = await syncDocumentsBatch(
      collection,
      snapshots.map(s => s.data)
    );
    if (!ok) {
      for (const s of snapshots) {
        this.pendingSyncUpserts.set(s.key, { collection, id: s.id, data: s.data });
      }
      this.schedulePendingFlush();
    } else {
      for (const s of snapshots) {
        this.pendingSyncUpserts.delete(s.key);
      }
      this.noteCollectionSyncedToFirestore(collection);
    }
  }

  private async removeFromFirestore(collection: string, id: string): Promise<boolean> {
    const key = `${collection}:${id}`;
    this.mutatedKeys.add(key);
    this.pendingSyncUpserts.delete(key);
    this.bumpDataRevision(collection === 'tasks' || collection === 'imports');
    const ok = await deleteDocument(collection, id);
    if (!ok) {
      this.pendingSyncDeletes.set(key, { collection, id });
      this.schedulePendingFlush();
      return false;
    } else {
      this.pendingSyncDeletes.delete(key);
      this.noteCollectionSyncedToFirestore(collection, true);
      return true;
    }
  }

  private async removeBatchFromFirestore(collection: string, ids: string[]): Promise<boolean> {
    const uniqueIds = Array.from(new Set((ids || []).filter(Boolean)));
    if (uniqueIds.length === 0) return true;
    this.bumpDataRevision(collection === 'tasks' || collection === 'imports');
    for (const id of uniqueIds) {
      const key = `${collection}:${id}`;
      this.mutatedKeys.add(key);
      this.pendingSyncUpserts.delete(key);
    }
    const ok = await deleteDocumentsBatch(collection, uniqueIds);
    if (!ok) {
      for (const id of uniqueIds) {
        const key = `${collection}:${id}`;
        this.pendingSyncDeletes.set(key, { collection, id });
      }
      this.schedulePendingFlush();
      return false;
    }
    for (const id of uniqueIds) {
      this.pendingSyncDeletes.delete(`${collection}:${id}`);
    }
    this.noteCollectionSyncedToFirestore(collection, true);
    return true;
  }

  private markDeletedImportIds(ids: string[]): void {
    if (!ids || ids.length === 0) return;
    const set = new Set(this.store.deletedImportIds || []);
    for (const id of ids) {
      if (id) set.add(id);
    }
    this.store.deletedImportIds = Array.from(set);
  }

  private clearDeletedImportId(id: string): void {
    if (!this.store.deletedImportIds || this.store.deletedImportIds.length === 0) return;
    const next = this.store.deletedImportIds.filter(item => item !== id);
    if (next.length !== this.store.deletedImportIds.length) {
      this.store.deletedImportIds = next;
      this.saveDirect();
    }
  }

  private async purgeImportFromFirestore(
    importId: string,
    knownTaskIds: string[] = [],
    knownMealIds: string[] = [],
    options?: {
      excludeTaskIds?: Set<string>;
      excludeMealIds?: Set<string>;
      importsOnly?: boolean;
    }
  ): Promise<boolean> {
    if (options?.importsOnly) {
      // O documento em 'imports' usa exatamente `importId` como ID — dispensa query extra de leitura
      const ok = await this.removeFromFirestore('imports', importId);
      if (ok) {
        this.clearDeletedImportId(importId);
      }
      return ok;
    }

    const filteredTaskIds = options?.excludeTaskIds
      ? knownTaskIds.filter(id => !options.excludeTaskIds!.has(id))
      : knownTaskIds;
    const filteredMealIds = options?.excludeMealIds
      ? knownMealIds.filter(id => !options.excludeMealIds!.has(id))
      : knownMealIds;

    // Quando os IDs já são conhecidos em memória, apagamos diretamente em batch (0 leituras no Firestore).
    // Só recorremos a query por `importId` caso não existam IDs conhecidos localmente.
    const [impDirectOk, tasksBatchOk, mealsBatchOk, tasksQueryOk, mealsQueryOk] =
      await Promise.all([
        this.removeFromFirestore('imports', importId),
        this.removeBatchFromFirestore('tasks', filteredTaskIds),
        this.removeBatchFromFirestore('meals', filteredMealIds),
        filteredTaskIds.length === 0 && knownTaskIds.length === 0
          ? deleteDocumentsByField('tasks', 'importId', importId, options?.excludeTaskIds)
          : Promise.resolve(true),
        filteredMealIds.length === 0 && knownMealIds.length === 0
          ? deleteDocumentsByField('meals', 'importId', importId, options?.excludeMealIds)
          : Promise.resolve(true),
      ]);

    const allOk = impDirectOk && tasksBatchOk && mealsBatchOk && tasksQueryOk && mealsQueryOk;
    if (allOk) {
      this.clearDeletedImportId(importId);
    }
    return allOk;
  }

  // ==================== HISTÓRICO DE TAREFAS IP DESACOPLADO DAS ESCALAS ====================

  private normalizeIpTaskDesc(description: string): string {
    return (description || '')
      .replace(/\r?\n/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  private getIpDayRecordId(mecanographicNumber: string, date: string): string {
    return `ip-day-${mecanographicNumber}-${date}`;
  }

  private toIpTaskRecord(task: DailyTask): IpTaskRecord {
    return {
      taskId: task.id,
      description: task.description,
      type: task.type,
      source: task.source,
      status: task.status,
      ...(task.autoNotDoneAfterDeadline ? { autoNotDoneAfterDeadline: true } : {}),
      answeredAt: task.answeredAt,
      updatedAt: task.updatedAt || task.answeredAt,
    };
  }

  private mergeIpTaskRecordEntry(
    existing: IpTaskRecord,
    incoming: IpTaskRecord,
    forceReplace = false
  ): IpTaskRecord {
    if (forceReplace) {
      return { ...incoming };
    }
    if (
      existing.status !== 'POR_ASSINALAR' &&
      incoming.status === 'POR_ASSINALAR' &&
      !incoming.answeredAt
    ) {
      return {
        ...existing,
        taskId: incoming.taskId || existing.taskId,
        description: incoming.description || existing.description,
      };
    }
    if (existing.status === 'POR_ASSINALAR' && incoming.status !== 'POR_ASSINALAR') {
      return { ...incoming };
    }
    const existingTs = existing.updatedAt || existing.answeredAt || '';
    const incomingTs = incoming.updatedAt || incoming.answeredAt || '';
    if (incomingTs >= existingTs) {
      return { ...incoming };
    }
    return { ...existing };
  }

  private upsertIpDayRecord(
    mecanographicNumber: string,
    date: string,
    incomingTasks: IpTaskRecord[],
    options?: { forceReplace?: boolean }
  ): IpDayRecord | null {
    if (!mecanographicNumber || !date || date < OFFICIAL_LAUNCH_DATE) return null;
    if (this.isExcludedFromTasks(mecanographicNumber)) return null;
    if (!incomingTasks || incomingTasks.length === 0) return null;

    this.store.ipDayRecords = this.store.ipDayRecords || [];
    const docId = this.getIpDayRecordId(mecanographicNumber, date);
    const existing = this.store.ipDayRecords.find(
      s => s.id === docId || (s.mecanographicNumber === mecanographicNumber && s.date === date)
    );

    const prevSerialized = existing ? JSON.stringify(existing.tasks) : '';

    const mergedList: IpTaskRecord[] = options?.forceReplace
      ? []
      : (existing?.tasks || []).map(t => ({ ...t }));

    for (const inc of incomingTasks) {
      const cleanInc: IpTaskRecord = {
        taskId: inc.taskId,
        description: inc.description,
        type: inc.type,
        source: inc.source,
        status: inc.status,
        ...(inc.autoNotDoneAfterDeadline && inc.status === 'NAO_FEITA'
          ? { autoNotDoneAfterDeadline: true }
          : {}),
        answeredAt: inc.answeredAt,
        updatedAt: inc.updatedAt || inc.answeredAt,
      };
      const normIncDesc = this.normalizeIpTaskDesc(cleanInc.description);
      const matchIdx = mergedList.findIndex(
        item =>
          item.taskId === cleanInc.taskId ||
          (item.type === cleanInc.type && this.normalizeIpTaskDesc(item.description) === normIncDesc)
      );
      if (matchIdx >= 0) {
        mergedList[matchIdx] = this.mergeIpTaskRecordEntry(
          mergedList[matchIdx],
          cleanInc,
          Boolean(options?.forceReplace)
        );
      } else {
        mergedList.push(cleanInc);
      }
    }

    mergedList.sort((a, b) => a.taskId.localeCompare(b.taskId));
    const nextSerialized = JSON.stringify(mergedList);

    if (existing && prevSerialized === nextSerialized) {
      return null;
    }

    const now = new Date().toISOString();
    if (existing) {
      existing.id = docId;
      existing.docType = 'IP_DAY_RECORD';
      existing.tasks = mergedList;
      existing.updatedAt = now;
      return existing;
    }

    const created: IpDayRecord = {
      id: docId,
      docType: 'IP_DAY_RECORD',
      mecanographicNumber,
      date,
      tasks: mergedList,
      updatedAt: now,
    };
    this.store.ipDayRecords.push(created);
    return created;
  }

  private snapshotLiveDayForIp(
    mecanographicNumber: string,
    date: string,
    options?: {
      forceIfRecordExists?: boolean;
      extraTasks?: DailyTask[];
      forceReplace?: boolean;
    }
  ): IpDayRecord | null {
    if (!mecanographicNumber || !date || date < OFFICIAL_LAUNCH_DATE) return null;
    if (this.isExcludedFromTasks(mecanographicNumber)) return null;

    const liveDayTasks = (this.store.tasks || []).filter(
      t => t.mecanographicNumber === mecanographicNumber && t.date === date
    );
    const byId = new Map<string, DailyTask>();
    for (const t of liveDayTasks) byId.set(t.id, t);
    for (const t of options?.extraTasks || []) {
      if (t.mecanographicNumber === mecanographicNumber && t.date === date && !byId.has(t.id)) {
        byId.set(t.id, t);
      }
    }
    const combined = Array.from(byId.values());
    if (combined.length === 0) return null;

    const isLocked = isTaskStatusLockedForCollaborator(date);
    const hasAnswered = combined.some(t => t.status !== 'POR_ASSINALAR');
    const alreadyExists = (this.store.ipDayRecords || []).some(
      s => s.mecanographicNumber === mecanographicNumber && s.date === date
    );

    if (!isLocked && !hasAnswered && !(options?.forceIfRecordExists && alreadyExists)) {
      return null;
    }

    return this.upsertIpDayRecord(
      mecanographicNumber,
      date,
      combined.map(t => this.toIpTaskRecord(t)),
      { forceReplace: options?.forceReplace }
    );
  }

  private snapshotTasksBeforeScheduleRemoval(tasksBeingRemoved: DailyTask[]): IpDayRecord[] {
    if (!tasksBeingRemoved || tasksBeingRemoved.length === 0) return [];
    const grouped = new Map<string, { num: string; date: string; tasks: DailyTask[] }>();
    for (const t of tasksBeingRemoved) {
      if (!t.mecanographicNumber || !t.date || t.date < OFFICIAL_LAUNCH_DATE) continue;
      if (this.isExcludedFromTasks(t.mecanographicNumber)) continue;
      const key = `${t.mecanographicNumber}::${t.date}`;
      const existing = grouped.get(key);
      if (existing) {
        existing.tasks.push(t);
      } else {
        grouped.set(key, { num: t.mecanographicNumber, date: t.date, tasks: [t] });
      }
    }

    const updatedRecords: IpDayRecord[] = [];
    for (const entry of grouped.values()) {
      const rec = this.snapshotLiveDayForIp(entry.num, entry.date, {
        forceIfRecordExists: true,
        extraTasks: entry.tasks,
      });
      if (rec) updatedRecords.push(rec);
    }
    return updatedRecords;
  }

  private removeTaskFromIpRecord(task: DailyTask): {
    updatedRecord?: IpDayRecord;
    deletedRecordId?: string;
  } {
    this.store.ipDayRecords = this.store.ipDayRecords || [];
    const idx = this.store.ipDayRecords.findIndex(
      s => s.mecanographicNumber === task.mecanographicNumber && s.date === task.date
    );
    if (idx < 0) return {};

    const rec = this.store.ipDayRecords[idx];
    const normDesc = this.normalizeIpTaskDesc(task.description);
    const nextTasks = rec.tasks.filter(
      st =>
        st.taskId !== task.id &&
        !(st.type === task.type && this.normalizeIpTaskDesc(st.description) === normDesc)
    );
    if (nextTasks.length === rec.tasks.length) return {};

    if (nextTasks.length === 0) {
      this.store.ipDayRecords.splice(idx, 1);
      return { deletedRecordId: rec.id };
    }

    rec.tasks = nextTasks;
    rec.updatedAt = new Date().toISOString();
    return { updatedRecord: rec };
  }

  private findArchivedTaskRecord(
    mecanographicNumber: string,
    date: string,
    type: DailyTask['type'],
    description: string
  ): IpTaskRecord | undefined {
    const rec = (this.store.ipDayRecords || []).find(
      s => s.mecanographicNumber === mecanographicNumber && s.date === date
    );
    if (!rec) return undefined;
    const normDesc = this.normalizeIpTaskDesc(description);
    return rec.tasks.find(
      t => t.type === type && this.normalizeIpTaskDesc(t.description) === normDesc
    );
  }

  private backfillIpRecordsFromLiveTasks(): IpDayRecord[] {
    const grouped = new Map<string, { num: string; date: string; tasks: DailyTask[] }>();
    for (const t of this.store.tasks || []) {
      if (!t.mecanographicNumber || !t.date || t.date < OFFICIAL_LAUNCH_DATE) continue;
      if (this.isExcludedFromTasks(t.mecanographicNumber)) continue;
      const key = `${t.mecanographicNumber}::${t.date}`;
      const existing = grouped.get(key);
      if (existing) {
        existing.tasks.push(t);
      } else {
        grouped.set(key, { num: t.mecanographicNumber, date: t.date, tasks: [t] });
      }
    }

    const changed: IpDayRecord[] = [];
    for (const entry of grouped.values()) {
      const isLocked = isTaskStatusLockedForCollaborator(entry.date);
      const hasAnswered = entry.tasks.some(t => t.status !== 'POR_ASSINALAR');
      if (!isLocked && !hasAnswered) continue;
      const rec = this.upsertIpDayRecord(
        entry.num,
        entry.date,
        entry.tasks.map(t => this.toIpTaskRecord(t))
      );
      if (rec) changed.push(rec);
    }
    return changed;
  }

  /**
   * Remove qualquer campo/coleção legado do antigo sistema IPA (local e pós-hidratação)
   * e garante que Vínculo/Definições de Férias só existem em perfis COLABORADOR.
   */
  private stripLegacyIpaAndEnforceRoleRules(): {
    changed: boolean;
    updatedCollaborators: Collaborator[];
    updatedTasks: DailyTask[];
    migratedIpRecords: IpDayRecord[];
  } {
    let changed = false;
    const updatedCollaborators: Collaborator[] = [];
    const updatedTasks: DailyTask[] = [];
    const migratedIpRecords: IpDayRecord[] = [];

    const rawStore = this.store as any;

    // 1. Migrar histórico bruto de tarefas de snapshots antigos para ipDayRecords antes de eliminar o campo legado
    if (Array.isArray(rawStore.ipaDaySnapshots) && rawStore.ipaDaySnapshots.length > 0) {
      for (const legacySnap of rawStore.ipaDaySnapshots) {
        if (!legacySnap || !legacySnap.mecanographicNumber || !legacySnap.date || !Array.isArray(legacySnap.tasks)) {
          continue;
        }
        const cleanedTasks: IpTaskRecord[] = legacySnap.tasks
          .filter((t: any) => t && t.description)
          .map((t: any) => ({
            taskId: String(t.taskId || `migrated-${legacySnap.mecanographicNumber}-${legacySnap.date}`),
            description: String(t.description),
            type: t.type === 'PRINCIPAL' || t.type === 'ADICIONAL' ? t.type : 'SECUNDARIA',
            source: t.source === 'PTD' || t.source === 'ADMINISTRADOR' ? t.source : 'PTS',
            status: t.status === 'FEITA' || t.status === 'NAO_FEITA' ? t.status : 'POR_ASSINALAR',
            answeredAt: t.answeredAt,
            updatedAt: t.updatedAt || t.answeredAt,
          }));
        const rec = this.upsertIpDayRecord(legacySnap.mecanographicNumber, legacySnap.date, cleanedTasks);
        if (rec) migratedIpRecords.push(rec);
      }
      delete rawStore.ipaDaySnapshots;
      changed = true;
    } else if ('ipaDaySnapshots' in rawStore) {
      delete rawStore.ipaDaySnapshots;
      changed = true;
    }

    if ('ipaAdjustments' in rawStore) {
      delete rawStore.ipaAdjustments;
      changed = true;
    }
    if ('ipaHistoryRecoveryVersion' in rawStore) {
      delete rawStore.ipaHistoryRecoveryVersion;
      changed = true;
    }

    // 2. Remover ipaLevel de todos os colaboradores e limpar Vínculo/Férias de ADMIN, ADMIN_2 e GESTOR_STOCKS_PDE
    for (const c of this.store.collaborators || []) {
      let colabModified = false;
      if ('ipaLevel' in (c as any)) {
        delete (c as any).ipaLevel;
        colabModified = true;
      }
      if (c.role !== 'COLABORADOR') {
        if (c.contractType !== undefined) {
          delete c.contractType;
          colabModified = true;
        }
        if (c.vacationShift !== undefined) {
          delete c.vacationShift;
          colabModified = true;
        }
        if (c.restCycleWeek1Index !== undefined) {
          delete c.restCycleWeek1Index;
          colabModified = true;
        }
        if (c.vacationDaysEntitlement !== undefined) {
          delete c.vacationDaysEntitlement;
          colabModified = true;
        }
        if (c.vacationRestDayOverrides2027 !== undefined) {
          delete c.vacationRestDayOverrides2027;
          colabModified = true;
        }
        if ('vacationCycleManualOverride' in (c as any)) {
          delete (c as any).vacationCycleManualOverride;
          colabModified = true;
        }
      }
      if (colabModified) {
        c.updatedAt = new Date().toISOString();
        updatedCollaborators.push(c);
        changed = true;
      }
    }

    // 3. Remover ipaPoints legados de todas as tarefas
    for (const t of this.store.tasks || []) {
      if ('ipaPoints' in (t as any)) {
        delete (t as any).ipaPoints;
        updatedTasks.push(t);
        changed = true;
      }
    }

    return { changed, updatedCollaborators, updatedTasks, migratedIpRecords };
  }

  private parseTimeMinutes(timeStr?: string): number | null {
    if (!timeStr) return null;
    const match = String(timeStr).trim().match(/(\d{1,2})\s*[:hH]\s*(\d{2})/);
    if (!match) return null;
    const h = parseInt(match[1], 10);
    const m = parseInt(match[2], 10);
    if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) return null;
    return h * 60 + m;
  }

  /**
   * Determina o turno (MANHA ou TARDE) do colaborador num determinado dia de trabalho:
   * 1. Horário de refeição desse dia (>= 14:30 -> TARDE; < 14:30 -> MANHA).
   * 2. Descrição/hora das tarefas desse dia.
   * 3. Perfil de turno de férias do colaborador (`vacationShift`).
   * 4. Maioria dos horários de refeição registados para o colaborador.
   * 5. Fallback: MANHA.
   */
  public resolveCollaboratorShiftForDate(mecanographicNumber: string, dateStr: string): VacationShift {
    const mec = String(mecanographicNumber || '').trim();
    const dayMeal = (this.store.meals || []).find(
      m => String(m.mecanographicNumber || '').trim() === mec && m.date === dateStr
    );
    const mealMinutes = this.parseTimeMinutes(dayMeal?.time);
    if (mealMinutes !== null) {
      return mealMinutes >= 14 * 60 + 30 ? 'TARDE' : 'MANHA';
    }

    const dayTasks = (this.store.tasks || []).filter(
      t => String(t.mecanographicNumber || '').trim() === mec && t.date === dateStr
    );
    for (const t of dayTasks) {
      const norm = normalizeIpTaskText(t.description);
      if (
        norm.includes('(NOITE)') ||
        norm.includes('(TARDE)') ||
        norm.includes('FECHO') ||
        norm.includes('16H') ||
        norm.includes('19H')
      ) {
        return 'TARDE';
      }
      if (norm.includes('(MANHA)') || norm.includes('08H') || norm.includes('11H')) {
        return 'MANHA';
      }
      const taskMinutes = this.parseTimeMinutes(t.time);
      if (taskMinutes !== null) {
        if (taskMinutes >= 14 * 60 + 30) return 'TARDE';
        if (taskMinutes < 14 * 60) return 'MANHA';
      }
    }

    const colab = this.getCollaboratorByNumber(mec);
    if (colab?.vacationShift === 'TARDE' || colab?.vacationShift === 'MANHA') {
      return colab.vacationShift;
    }

    const otherMeals = (this.store.meals || []).filter(
      m => String(m.mecanographicNumber || '').trim() === mec
    );
    let morningMeals = 0;
    let afternoonMeals = 0;
    for (const m of otherMeals) {
      const mins = this.parseTimeMinutes(m.time);
      if (mins === null) continue;
      if (mins >= 14 * 60 + 30) afternoonMeals += 1;
      else morningMeals += 1;
    }
    if (afternoonMeals > morningMeals) return 'TARDE';
    return 'MANHA';
  }

  /**
   * Marca automaticamente a tarefa PRINCIPAL do colaborador como FEITA no dia de trabalho
   * assim que o colaborador acede à aplicação dentro da janela do seu turno:
   * - Turno da Manhã: só contabiliza depois das 04:00 (hora de Lisboa).
   * - Turno da Tarde: só contabiliza depois das 14:00 (hora de Lisboa).
   */
  public async autoMarkPrincipalTaskOnAccess(
    user: Collaborator,
    now: Date = new Date()
  ): Promise<{ updatedCount: number; shift?: VacationShift; tasks: DailyTask[] }> {
    if (!user || user.role !== 'COLABORADOR' || user.status !== 'ATIVO') {
      return { updatedCount: 0, tasks: [] };
    }

    const mec = String(user.mecanographicNumber || '').trim();
    if (!mec || this.isExcludedFromTasks(mec)) {
      return { updatedCount: 0, tasks: [] };
    }

    const lisbon = getLisbonDateTimeParts(now);
    const todayStr = lisbon.dateStr;
    const cacheKey = `${mec}:${todayStr}`;
    const cached = this.principalAutoCheckCache.get(cacheKey);
    if (cached === 'DONE' || cached === 'NONE') {
      return { updatedCount: 0, tasks: [] };
    }

    const pendingPrincipalTasks = (this.store.tasks || []).filter(
      t =>
        String(t.mecanographicNumber || '').trim() === mec &&
        t.date === todayStr &&
        t.type === 'PRINCIPAL' &&
        t.status === 'POR_ASSINALAR'
    );

    if (pendingPrincipalTasks.length === 0) {
      this.principalAutoCheckCache.set(cacheKey, 'NONE');
      return { updatedCount: 0, tasks: [] };
    }

    const shift = this.resolveCollaboratorShiftForDate(mec, todayStr);
    const minHour = shift === 'TARDE' ? 14 : 4;
    if (lisbon.hour < minHour) {
      return { updatedCount: 0, shift, tasks: [] };
    }

    const nowIso = now.toISOString();
    const shiftLabel = shift === 'TARDE' ? 'Turno Tarde (após 14:00)' : 'Turno Manhã (após 04:00)';
    const updatedTasks: DailyTask[] = [];

    for (const task of pendingPrincipalTasks) {
      if (!Array.isArray(task.history)) task.history = [];
      task.history.push({
        status: task.status,
        observation: task.observation,
        answeredAt: task.answeredAt || nowIso,
        answeredBy: task.answeredBy || 'Sistema',
      });
      task.status = 'FEITA';
      task.autoNotDoneAfterDeadline = undefined;
      task.observation = `Assinalada automaticamente no acesso à app (${shiftLabel})`;
      task.answeredAt = nowIso;
      task.answeredBy = `${user.name} (Acesso automático)`;
      task.updatedAt = nowIso;
      updatedTasks.push(task);
    }

    // Marcar imediatamente em cache para evitar corridas entre pedidos paralelos no arranque
    this.principalAutoCheckCache.set(cacheKey, 'DONE');
    this.bumpDataRevision(false);

    const updatedIpRecord = this.snapshotLiveDayForIp(mec, todayStr, {
      forceIfRecordExists: true,
    });

    this.logAudit(
      user.mecanographicNumber,
      user.name,
      'ASSINALAR_TAREFA_PRINCIPAL_AUTO',
      'Tarefa',
      `Tarefa principal assinalada automaticamente no acesso à app (${todayStr} · ${shiftLabel}): ${updatedTasks
        .map(t => `"${t.description}"`)
        .join(', ')}`
    );

    const syncOps: Promise<any>[] = updatedTasks.map(t =>
      this.persistToFirestore('tasks', t.id, t)
    );
    if (updatedIpRecord) {
      syncOps.push(
        this.persistToFirestore('statistics', updatedIpRecord.id, {
          ...updatedIpRecord,
          docType: 'IP_DAY_RECORD',
        })
      );
    }
    // Persistir no Firestore em background sem bloquear a resposta de login/navegação do utilizador
    void Promise.all(syncOps).catch(err =>
      console.warn('[PrincipalAutoMark] Erro ao sincronizar tarefa principal no Firestore:', err)
    );

    return { updatedCount: updatedTasks.length, shift, tasks: updatedTasks };
  }

  /**
   * Converte automaticamente todas as tarefas que continuem POR_ASSINALAR após as 02:00
   * do dia seguinte para NAO_FEITA (com sinalizador autoNotDoneAfterDeadline = true
   * para aplicar o desconto de -0,5 pontos no IP Dia).
   */
  public expireUnmarkedTasksPastDeadline(
    now: Date = new Date(),
    options?: { skipPersist?: boolean }
  ): { expiredTasks: DailyTask[]; updatedRecords: IpDayRecord[] } {
    const nowIso = now.toISOString();
    const expiredTasks: DailyTask[] = [];
    const affectedDayKeys = new Map<string, { mec: string; date: string }>();

    for (const task of this.store.tasks || []) {
      if (!task.date || task.date < OFFICIAL_LAUNCH_DATE) continue;
      if (this.isExcludedFromTasks(task.mecanographicNumber)) continue;
      if (task.status !== 'POR_ASSINALAR') continue;
      if (!isTaskStatusLockedForCollaborator(task.date, now)) continue;

      if (!Array.isArray(task.history)) task.history = [];
      task.history.push({
        status: 'POR_ASSINALAR',
        observation: task.observation,
        answeredAt: task.answeredAt || nowIso,
        answeredBy: task.answeredBy || 'Sistema',
      });
      task.status = 'NAO_FEITA';
      task.autoNotDoneAfterDeadline = true;
      task.answeredAt = nowIso;
      task.answeredBy = 'Sistema (Prazo 02:00)';
      task.observation = task.observation || 'Passou automaticamente a Não Feita após as 02:00 do dia seguinte';
      task.updatedAt = nowIso;

      expiredTasks.push(task);
      affectedDayKeys.set(`${task.mecanographicNumber}::${task.date}`, {
        mec: task.mecanographicNumber,
        date: task.date,
      });
    }

    const updatedRecordsMap = new Map<string, IpDayRecord>();

    for (const { mec, date } of affectedDayKeys.values()) {
      const rec = this.snapshotLiveDayForIp(mec, date, { forceIfRecordExists: true });
      if (rec) updatedRecordsMap.set(rec.id, rec);
    }

    // Garantir que registos arquivados de dias já fechados também convertem POR_ASSINALAR -> NAO_FEITA (auto)
    for (const rec of this.store.ipDayRecords || []) {
      if (!rec.date || rec.date < OFFICIAL_LAUNCH_DATE) continue;
      if (!isTaskStatusLockedForCollaborator(rec.date, now)) continue;
      let recModified = false;
      for (const st of rec.tasks || []) {
        if (st.status === 'POR_ASSINALAR') {
          st.status = 'NAO_FEITA';
          st.autoNotDoneAfterDeadline = true;
          st.updatedAt = nowIso;
          recModified = true;
        }
      }
      if (recModified) {
        rec.updatedAt = nowIso;
        updatedRecordsMap.set(rec.id, rec);
      }
    }

    const updatedRecords = Array.from(updatedRecordsMap.values());
    if ((expiredTasks.length > 0 || updatedRecords.length > 0) && !options?.skipPersist) {
      this.save();
      if (expiredTasks.length > 0) {
        this.persistBatchToFirestore('tasks', expiredTasks).catch(err =>
          console.warn('[IP] Erro ao sincronizar tarefas expiradas após 02:00:', err)
        );
      }
      if (updatedRecords.length > 0) {
        this.persistBatchToFirestore(
          'statistics',
          updatedRecords.map(r => ({ ...r, docType: 'IP_DAY_RECORD' }))
        ).catch(err =>
          console.warn('[IP] Erro ao sincronizar registos IP após 02:00:', err)
        );
      }
    }

    return { expiredTasks, updatedRecords };
  }

  private maybeExpireUnmarkedTasks(now: Date = new Date()): void {
    const lisbon = getLisbonDateTimeParts(now);
    const minuteKey = `${lisbon.dateStr}T${String(lisbon.hour).padStart(2, '0')}:${String(lisbon.minute).padStart(2, '0')}`;
    if (this.lastDeadlineSweepMinute === minuteKey) return;
    this.lastDeadlineSweepMinute = minuteKey;
    this.expireUnmarkedTasksPastDeadline(now);
  }

  private inferTaskTypeAndSourceFromDesc(description: string): {
    type: DailyTask['type'];
    source: DailyTask['source'];
  } {
    const norm = (description || '')
      .replace(/\r?\n/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase();
    const principalCodes = ['SL', 'TAKEOUT', 'SALADAS', 'L', 'S', 'A', 'B', 'C'];
    for (const code of principalCodes) {
      if (
        norm === code ||
        norm === `TAREFA ${code}` ||
        norm.startsWith(`${code} (`) ||
        norm.startsWith(`${code}(`) ||
        norm.startsWith(`${code} -`) ||
        norm.startsWith(`${code} `)
      ) {
        return { type: 'PRINCIPAL', source: 'PTD' };
      }
    }
    return { type: 'SECUNDARIA', source: 'PTS' };
  }

  private normalizeNameForMatch(value: string): string {
    return (value || '')
      .replace(/\s+/g, ' ')
      .trim()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase();
  }

  private resolveCollaboratorForAudit(authorNumber?: string, authorName?: string): Collaborator | undefined {
    let numClean = String(authorNumber || '').trim();
    if (numClean === '56813' || numClean === '508913') numClean = '50813';
    if (numClean) {
      const byNum = this.store.collaborators.find(
        c => String(c.mecanographicNumber || '').trim() === numClean
      );
      if (byNum) return byNum;
    }
    const normName = this.normalizeNameForMatch(authorName || '');
    if (normName) {
      const byName = this.store.collaborators.find(
        c => this.normalizeNameForMatch(c.name) === normName
      );
      if (byName) return byName;
    }
    return undefined;
  }

  private mergeExtraAuditsIntoStore(extraAudits: AuditLog[]): number {
    if (!extraAudits || extraAudits.length === 0) return 0;
    const existingKeys = new Set<string>();
    for (const a of this.store.audits || []) {
      existingKeys.add(a.id);
      existingKeys.add(`${a.timestamp}::${a.authorNumber}::${a.action}::${a.details}`);
    }
    let added = 0;
    for (const ea of extraAudits) {
      if (!ea || !ea.action || !ea.timestamp) continue;
      if (ea.timestamp < OFFICIAL_LAUNCH_CUTOFF_ISO && ea.action !== 'RESET_INICIO_OFICIAL') continue;
      const sig = `${ea.timestamp}::${ea.authorNumber}::${ea.action}::${ea.details}`;
      if (existingKeys.has(ea.id) || existingKeys.has(sig)) continue;
      existingKeys.add(ea.id);
      existingKeys.add(sig);
      this.store.audits.push(ea);
      added += 1;
    }
    if (added > 0) {
      this.store.audits.sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));
      if (this.store.audits.length > 1500) {
        this.store.audits.length = 1500;
      }
    }
    return added;
  }

  /**
   * Recuperação automática de segurança a partir do Histórico Operacional:
   * 0) Restaura tarefas vivas cujo estado foi reposto para POR_ASSINALAR apesar de terem histórico pós-arranque.
   * 1) Analisa auditorias para ASSINALAR_TAREFA e CRIAR_TAREFA_ADICIONAL.
   * 2) Recupera tarefas de importações PUBLICADAS eventualmente perdidas.
   * 3) Faz backfill dos registos diários IP para dias fechados ou já assinalados.
   */
  private recoverMissingTasksAndIpHistory(extraAudits: AuditLog[] = []): {
    auditsScanned: number;
    auditTaskEventsFound: number;
    recoveredTasks: DailyTask[];
    changedRecords: IpDayRecord[];
  } {
    const recoveredTasks: DailyTask[] = [];
    const changedRecordsMap = new Map<string, IpDayRecord>();

    for (const t of this.store.tasks || []) {
      if (!t.date || t.date < OFFICIAL_LAUNCH_DATE || this.isExcludedFromTasks(t.mecanographicNumber)) {
        continue;
      }
      if (t.status === 'POR_ASSINALAR' && !t.answeredAt && Array.isArray(t.history) && t.history.length > 0) {
        const postLaunchAnswered = [...t.history]
          .filter(
            h =>
              h &&
              h.status !== 'POR_ASSINALAR' &&
              h.answeredAt &&
              h.answeredAt >= OFFICIAL_LAUNCH_CUTOFF_ISO
          )
          .sort((a, b) => (a.answeredAt || '').localeCompare(b.answeredAt || ''));
        const latest = postLaunchAnswered[postLaunchAnswered.length - 1];
        if (latest) {
          t.status = latest.status;
          t.answeredAt = latest.answeredAt;
          t.answeredBy = latest.answeredBy;
          t.updatedAt = latest.answeredAt;
          recoveredTasks.push(t);
        }
      }
    }

    const combinedAuditMap = new Map<string, AuditLog>();
    for (const a of [...(this.store.audits || []), ...(extraAudits || [])]) {
      if (!a || !a.action || !a.timestamp) continue;
      const key = `${a.timestamp}::${a.authorNumber}::${a.action}::${a.details}`;
      if (!combinedAuditMap.has(key)) {
        combinedAuditMap.set(key, a);
      }
    }
    const chronoAudits = Array.from(combinedAuditMap.values()).sort((a, b) =>
      (a.timestamp || '').localeCompare(b.timestamp || '')
    );

    const additionalTaskMetaByKey = new Map<
      string,
      {
        mecanographicNumber: string;
        date: string;
        description: string;
      }
    >();

    for (const entry of chronoAudits) {
      if (entry.action !== 'CRIAR_TAREFA_ADICIONAL' || !entry.details) continue;
      const addMatch = entry.details.match(
        /^Atribuída a (.+?) em (\d{4}-\d{2}-\d{2}): ([\s\S]+?)(?:\s*\[[^\]]*\])?\s*$/
      );
      if (!addMatch) continue;
      const targetColab = this.resolveCollaboratorForAudit(undefined, addMatch[1]);
      if (!targetColab || targetColab.role !== 'COLABORADOR') continue;
      const dateStr = addMatch[2];
      if (dateStr < OFFICIAL_LAUNCH_DATE) continue;
      const desc = addMatch[3].trim();
      const key = `${targetColab.mecanographicNumber}::${dateStr}::${this.normalizeIpTaskDesc(desc)}`;
      additionalTaskMetaByKey.set(key, {
        mecanographicNumber: targetColab.mecanographicNumber,
        date: dateStr,
        description: desc,
      });
    }

    const importRowsByDateAndDesc = new Map<
      string,
      Array<{
        mecanographicNumber: string;
        taskType: DailyTask['type'];
        source: DailyTask['source'];
      }>
    >();
    for (const imp of this.store.imports || []) {
      for (const row of imp.rows || []) {
        if (!row.isMatched || !row.mecanographicNumber || !row.date || row.date < OFFICIAL_LAUNCH_DATE) {
          continue;
        }
        const normDesc = this.normalizeIpTaskDesc(row.description || '');
        if (!normDesc) continue;
        const idxKey = `${row.date}::${normDesc}`;
        const list = importRowsByDateAndDesc.get(idxKey) || [];
        if (!list.some(item => item.mecanographicNumber === row.mecanographicNumber)) {
          list.push({
            mecanographicNumber: row.mecanographicNumber,
            taskType: row.taskType || (imp.sourceType === 'PTD' ? 'PRINCIPAL' : 'SECUNDARIA'),
            source: imp.sourceType,
          });
        }
        importRowsByDateAndDesc.set(idxKey, list);
      }
    }

    const auditAnswersByKey = new Map<
      string,
      {
        mecanographicNumber: string;
        date: string;
        description: string;
        status: TaskStatus;
        timestamp: string;
        authorName: string;
      }
    >();

    let auditTaskEventsFound = 0;

    for (const entry of chronoAudits) {
      if (entry.action !== 'ASSINALAR_TAREFA' || !entry.details || !entry.timestamp) continue;
      const tsDate = new Date(entry.timestamp);
      if (Number.isNaN(tsDate.getTime())) continue;

      let desc = '';
      let status: TaskStatus | null = null;
      let targetColab: Collaborator | undefined;
      let taskDate = '';

      const enrichedMatch = entry.details.match(
        /^Tarefa "([\s\S]+)" \((.+?) · ([^\s·]+) · (\d{4}-\d{2}-\d{2})\) alterada para (FEITA|NAO_FEITA|POR_ASSINALAR)\s*$/
      );
      if (enrichedMatch) {
        desc = enrichedMatch[1].trim();
        targetColab = this.resolveCollaboratorForAudit(enrichedMatch[3], enrichedMatch[2]);
        taskDate = enrichedMatch[4];
        status = enrichedMatch[5] as TaskStatus;
      } else {
        const legacyMatch = entry.details.match(
          /^Tarefa "([\s\S]+)" alterada para (FEITA|NAO_FEITA|POR_ASSINALAR)\s*$/
        );
        if (!legacyMatch) continue;
        desc = legacyMatch[1].trim();
        status = legacyMatch[2] as TaskStatus;

        const lisbon = getLisbonDateTimeParts(tsDate);
        taskDate = lisbon.hour < 2 ? shiftDateIso(lisbon.dateStr, -1) : lisbon.dateStr;

        const actor = this.resolveCollaboratorForAudit(entry.authorNumber, entry.authorName);
        if (actor && actor.role === 'COLABORADOR') {
          targetColab = actor;
        } else {
          const normDesc = this.normalizeIpTaskDesc(desc);
          for (let offset = 0; offset >= -7; offset--) {
            const dCheck = offset === 0 ? taskDate : shiftDateIso(taskDate, offset);
            if (dCheck < OFFICIAL_LAUNCH_DATE) break;
            const candidateNumbers = new Set<string>();
            for (const row of importRowsByDateAndDesc.get(`${dCheck}::${normDesc}`) || []) {
              candidateNumbers.add(row.mecanographicNumber);
            }
            for (const t of this.store.tasks || []) {
              if (t.date === dCheck && this.normalizeIpTaskDesc(t.description) === normDesc) {
                candidateNumbers.add(t.mecanographicNumber);
              }
            }
            for (const addMeta of additionalTaskMetaByKey.values()) {
              if (addMeta.date === dCheck && this.normalizeIpTaskDesc(addMeta.description) === normDesc) {
                candidateNumbers.add(addMeta.mecanographicNumber);
              }
            }
            if (candidateNumbers.size === 1) {
              const onlyNum = Array.from(candidateNumbers)[0];
              const found = this.resolveCollaboratorForAudit(onlyNum);
              if (found && found.role === 'COLABORADOR') {
                targetColab = found;
                taskDate = dCheck;
                break;
              }
            }
          }
        }
      }

      if (!targetColab || targetColab.role !== 'COLABORADOR' || !status || !desc) continue;
      if (!taskDate || taskDate < OFFICIAL_LAUNCH_DATE) continue;

      auditTaskEventsFound += 1;
      const key = `${targetColab.mecanographicNumber}::${taskDate}::${this.normalizeIpTaskDesc(desc)}`;
      auditAnswersByKey.set(key, {
        mecanographicNumber: targetColab.mecanographicNumber,
        date: taskDate,
        description: desc,
        status,
        timestamp: entry.timestamp,
        authorName: targetColab.name,
      });
    }

    const absentRegex = /^(FOLGA|F[ÉE]RIAS|AUS[ÊE]NCIA|BAIXA)$/i;
    for (const imp of this.store.imports || []) {
      if (imp.status !== 'PUBLICADO' || !Array.isArray(imp.rows) || imp.rows.length === 0) continue;

      const rowsByDate = new Map<string, typeof imp.rows>();
      for (const row of imp.rows) {
        if (!row.isMatched || !row.mecanographicNumber || !row.date || row.date < OFFICIAL_LAUNCH_DATE) {
          continue;
        }
        if (this.isExcludedFromTasks(row.mecanographicNumber)) continue;
        const descClean = (row.description || '').trim();
        if (!descClean || absentRegex.test(descClean)) continue;
        const list = rowsByDate.get(row.date) || [];
        list.push(row);
        rowsByDate.set(row.date, list);
      }

      for (const [dateStr, dateRows] of rowsByDate.entries()) {
        const hasAnyTaskForSourceAndDate = (this.store.tasks || []).some(
          t => t.date === dateStr && t.source === imp.sourceType
        );
        if (hasAnyTaskForSourceAndDate) continue;

        for (const row of dateRows) {
          const colab = this.resolveCollaboratorForAudit(row.mecanographicNumber);
          if (!colab || colab.role !== 'COLABORADOR') continue;
          const descClean = row.description.trim();
          const slug = this.normalizeIpTaskDesc(descClean)
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .slice(0, 32) || 'tarefa';
          const taskId =
            imp.sourceType === 'PTD'
              ? `task-ptd-${colab.mecanographicNumber}-${dateStr}`
              : `task-pts-${slug}-${colab.mecanographicNumber}-${dateStr}`;

          if (this.store.tasks.some(t => t.id === taskId)) continue;

          const archived = this.findArchivedTaskRecord(
            colab.mecanographicNumber,
            dateStr,
            row.taskType || (imp.sourceType === 'PTD' ? 'PRINCIPAL' : 'SECUNDARIA'),
            descClean
          );
          const auditKey = `${colab.mecanographicNumber}::${dateStr}::${this.normalizeIpTaskDesc(descClean)}`;
          const audited = auditAnswersByKey.get(auditKey);

          const restoredStatus: TaskStatus =
            archived?.status && archived.status !== 'POR_ASSINALAR'
              ? archived.status
              : audited?.status || 'POR_ASSINALAR';
          const restoredAnsweredAt =
            archived?.status && archived.status !== 'POR_ASSINALAR'
              ? archived.answeredAt
              : audited?.timestamp;

          const restoredTask: DailyTask = {
            id: taskId,
            collaboratorId: colab.id,
            mecanographicNumber: colab.mecanographicNumber,
            collaboratorName: colab.name,
            date: dateStr,
            description: descClean,
            type: row.taskType || (imp.sourceType === 'PTD' ? 'PRINCIPAL' : 'SECUNDARIA'),
            source: imp.sourceType,
            time: row.time,
            importId: imp.id,
            status: restoredStatus,
            ...(archived?.autoNotDoneAfterDeadline && restoredStatus === 'NAO_FEITA'
              ? { autoNotDoneAfterDeadline: true }
              : {}),
            answeredAt: restoredAnsweredAt,
            answeredBy: restoredAnsweredAt ? colab.name : undefined,
            updatedAt: restoredAnsweredAt || new Date().toISOString(),
            history: [],
          };
          this.store.tasks.push(restoredTask);
          recoveredTasks.push(restoredTask);
        }
      }
    }

    for (const audited of auditAnswersByKey.values()) {
      if (this.isExcludedFromTasks(audited.mecanographicNumber)) continue;
      const normDesc = this.normalizeIpTaskDesc(audited.description);
      const prevDate = shiftDateIso(audited.date, -1);

      const liveMatch = (this.store.tasks || []).find(
        t =>
          String(t.mecanographicNumber || '').trim() === audited.mecanographicNumber &&
          (t.date === audited.date || t.date === prevDate) &&
          this.normalizeIpTaskDesc(t.description) === normDesc
      );
      if (liveMatch) {
        if (
          liveMatch.status === 'POR_ASSINALAR' &&
          audited.status !== 'POR_ASSINALAR' &&
          (!liveMatch.answeredAt || audited.timestamp > liveMatch.answeredAt)
        ) {
          liveMatch.status = audited.status;
          liveMatch.autoNotDoneAfterDeadline = undefined;
          liveMatch.answeredAt = audited.timestamp;
          liveMatch.answeredBy = audited.authorName;
          liveMatch.updatedAt = audited.timestamp;
          if (!recoveredTasks.some(r => r.id === liveMatch.id)) {
            recoveredTasks.push(liveMatch);
          }
        }
        continue;
      }

      const existingRec = (this.store.ipDayRecords || []).find(
        s =>
          String(s.mecanographicNumber || '').trim() === audited.mecanographicNumber &&
          (s.date === audited.date || s.date === prevDate) &&
          s.tasks.some(st => this.normalizeIpTaskDesc(st.description) === normDesc)
      );
      if (existingRec) {
        const matchedTask = existingRec.tasks.find(
          st => this.normalizeIpTaskDesc(st.description) === normDesc
        );
        if (
          matchedTask &&
          matchedTask.status === 'POR_ASSINALAR' &&
          audited.status !== 'POR_ASSINALAR' &&
          (!matchedTask.answeredAt || audited.timestamp > matchedTask.answeredAt)
        ) {
          matchedTask.status = audited.status;
          matchedTask.autoNotDoneAfterDeadline = undefined;
          matchedTask.answeredAt = audited.timestamp;
          matchedTask.updatedAt = audited.timestamp;
          existingRec.updatedAt = new Date().toISOString();
          changedRecordsMap.set(existingRec.id, existingRec);
        }
        continue;
      }

      const addMeta =
        additionalTaskMetaByKey.get(`${audited.mecanographicNumber}::${audited.date}::${normDesc}`) ||
        additionalTaskMetaByKey.get(`${audited.mecanographicNumber}::${prevDate}::${normDesc}`);
      const impRowMatch =
        (importRowsByDateAndDesc.get(`${audited.date}::${normDesc}`) || []).find(
          r => r.mecanographicNumber === audited.mecanographicNumber
        ) ||
        (importRowsByDateAndDesc.get(`${prevDate}::${normDesc}`) || []).find(
          r => r.mecanographicNumber === audited.mecanographicNumber
        );

      const inferred = addMeta
        ? { type: 'ADICIONAL' as const, source: 'ADMINISTRADOR' as const }
        : impRowMatch
        ? { type: impRowMatch.taskType, source: impRowMatch.source }
        : this.inferTaskTypeAndSourceFromDesc(audited.description);

      const slug = normDesc
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 32) || 'tarefa';
      const rec = this.upsertIpDayRecord(audited.mecanographicNumber, audited.date, [
        {
          taskId: `recovered-audit-${audited.mecanographicNumber}-${audited.date}-${slug}`,
          description: audited.description,
          type: inferred.type,
          source: inferred.source,
          status: audited.status,
          answeredAt: audited.timestamp,
          updatedAt: audited.timestamp,
        },
      ]);
      if (rec) changedRecordsMap.set(rec.id, rec);
    }

    const backfilled = this.backfillIpRecordsFromLiveTasks();
    for (const rec of backfilled) {
      changedRecordsMap.set(rec.id, rec);
    }

    return {
      auditsScanned: chronoAudits.length,
      auditTaskEventsFound,
      recoveredTasks,
      changedRecords: Array.from(changedRecordsMap.values()),
    };
  }

  private init() {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }

      if (fs.existsSync(DATA_FILE)) {
        const raw = fs.readFileSync(DATA_FILE, 'utf-8');
        this.store = JSON.parse(raw);
        // Garantir listas
        this.store.collaborators = this.store.collaborators || [];
        this.store.articles = this.store.articles || [];
        this.store.tasks = this.store.tasks || [];
        this.store.meals = this.store.meals || [];
        this.store.stocks = this.store.stocks || [];
        this.store.imports = this.store.imports || [];
        this.store.audits = this.store.audits || [];
        this.store.pdes = this.store.pdes || [];
        this.store.notifications = this.store.notifications || [];
        this.store.salesEntries = this.store.salesEntries || [];
        this.store.salesPopupAcks = this.store.salesPopupAcks || [];
        this.store.ipDayRecords = this.store.ipDayRecords || [];
        this.store.vacationPeriods = this.store.vacationPeriods || [];
        this.store.vacationPopupAcks = this.store.vacationPopupAcks || [];
        this.store.chfVacationRecords = this.store.chfVacationRecords || [];
        this.store.deletedImportIds = this.store.deletedImportIds || [];

        // Remover definitivamente qualquer dado do antigo sistema IPA e restringir Vínculo apenas a COLABORADOR
        this.stripLegacyIpaAndEnforceRoleRules();

        // Requisito: Administrador Marco Silvestre não está presente nas tarefas operacionais de loja
        this.store.tasks = this.store.tasks.filter(t => t.mecanographicNumber !== '56359');
        this.store.meals = this.store.meals.filter(m => m.mecanographicNumber !== '56359');
        this.store.ipDayRecords = this.store.ipDayRecords.filter(
          s => s.mecanographicNumber !== '56359'
        );

        // Yasmin Silva despromovida para Colaborador
        const yasmin = this.store.collaborators.find(c => c.mecanographicNumber === '436450');
        if (yasmin && yasmin.role !== 'COLABORADOR') {
          yasmin.role = 'COLABORADOR';
          yasmin.updatedAt = new Date().toISOString();
        }

        // Corrigir Nº Mecanográfico de Henrique Sousa (56813 / 508913 -> 50813)
        this.migrateCollaboratorNumber('56813', '50813', 'HENRIQUE SOUSA');
        this.migrateCollaboratorNumber('508913', '50813', 'HENRIQUE SOUSA');

        // Garantir que todos os colaboradores ativos entram diretamente pelo número
        this.store.collaborators.forEach(c => {
          if (c.status === 'PENDENTE_ATIVACAO') {
            c.status = 'ATIVO';
          }
        });

        // Aplicar perfis padrão de contrato (Efetivo/Contrato), turno e folgas iniciais 2027 apenas para COLABORADOR
        this.ensureDefaultCollaboratorVacationProfiles();

        // Normalizar estados legados de Stocks e PDE
        this.store.stocks.forEach(s => {
          const norm = normalizeStockStatus(s.status as string);
          if ((s.status as string) !== norm) {
            s.status = norm;
          }
        });
        this.store.pdes.forEach(p => {
          this.ensurePdeHistoryAndCleanup(p);
        });

        // Reconciliar catálogo oficial com a versão mais recente extraída dos 6 ficheiros PDF de Barcode (10-12-2026)
        const catalogStats = this.reconcileOfficialCatalog();
        if (catalogStats.changed) {
          this.logAudit(
            'SISTEMA',
            'Catálogo',
            'ATUALIZAR_CATALOGO',
            'Catálogo',
            `Catálogo atualizado (${CATALOG_VERSION}): ${this.store.articles.length} artigos (${catalogStats.added} adicionados, ${catalogStats.updated} atualizados, ${catalogStats.removed} removidos)`
          );
        }

        // Reset oficial pré-arranque (23/11/2026): limpa processos anteriores
        const launchReset = this.applyOfficialLaunchReset();
        if (launchReset.changed) {
          this.logAudit(
            'SISTEMA',
            'Início Oficial',
            'RESET_INICIO_OFICIAL',
            'Sistema',
            `Reset oficial para arranque em ${OFFICIAL_LAUNCH_DATE}: ${launchReset.deletedStockIds.length} stocks, ${launchReset.deletedPdeIds.length} PDEs, ${launchReset.deletedTaskIds.length} tarefas anteriores e ${launchReset.resetTaskCount} estados de teste limpos.`
          );
        }

        // Remover definitivamente colaboradores que já não pertencem aos quadros
        const localRemovedColabs = this.purgeRemovedCollaborators();
        if (localRemovedColabs.changed) {
          this.logAudit(
            'SISTEMA',
            'Quadros',
            'APAGAR_COLABORADOR_DEFINITIVO',
            'Colaborador',
            `Remoção definitiva de colaboradores fora dos quadros (${REMOVED_COLLABORATOR_NUMBERS.join(', ')}): ${localRemovedColabs.deletedCollaboratorIds.length} perfil(is), ${localRemovedColabs.deletedTaskIds.length} tarefa(s), ${localRemovedColabs.deletedMealIds.length} refeição(ões), ${localRemovedColabs.deletedNotificationIds.length} notificação(ões) e ${localRemovedColabs.deletedStatisticIds.length} registo(s) estatístico(s)/férias removidos.`
          );
        }

        this.normalizeImportPrecedence();
        this.recoverMissingTasksAndIpHistory();
        this.expireUnmarkedTasksPastDeadline(new Date(), { skipPersist: true });
        this.hadLocalStore = true;
        this.save();
      } else {
        // Inicialização sem escalas, tarefas, horários de refeição ou stocks de exemplo
        const initialCollaborators = INITIAL_COLLABORATORS.map(c => ({ ...c }));

        this.store = {
          catalogVersion: CATALOG_VERSION,
          officialLaunchResetApplied: OFFICIAL_LAUNCH_DATE,
          collaborators: initialCollaborators,
          articles: [...INITIAL_ARTICLES],
          tasks: [],
          meals: [],
          stocks: [],
          imports: [],
          audits: [
            {
              id: 'audit-init',
              timestamp: new Date().toISOString(),
              authorNumber: 'SISTEMA',
              authorName: 'Inicialização',
              action: 'BOOTSTRAP',
              entity: 'Sistema',
              details: 'Base de dados inicializada com lista oficial de colaboradores e catálogo da secção',
            },
          ],
          pdes: [],
          notifications: [],
          salesEntries: [],
          salesPopupAcks: [],
          ipDayRecords: [],
          vacationPeriods: [],
          vacationPopupAcks: [],
          chfVacationRecords: [],
          deletedImportIds: [],
        };
        this.stripLegacyIpaAndEnforceRoleRules();
        this.ensureDefaultCollaboratorVacationProfiles();
        this.save();
      }
      this.isLoaded = true;

      // Varrimento periódico (60s) para converter tarefas POR_ASSINALAR após as 02:00 em NAO_FEITA (-0,5 IP Dia)
      if (!this.deadlineSweepTimer) {
        this.deadlineSweepTimer = setInterval(() => {
          this.expireUnmarkedTasksPastDeadline(new Date());
        }, 60_000);
        if (typeof (this.deadlineSweepTimer as any).unref === 'function') {
          (this.deadlineSweepTimer as any).unref();
        }
      }

      // Hidratação imediata a partir da base de dados Firestore e sincronização bidirecional
      this.hydrationPromise = this.hydrateFromFirestore();
    } catch (err) {
      console.error('Erro ao inicializar storage:', err);
      this.store = {
        collaborators: INITIAL_COLLABORATORS.map(c => ({ ...c })),
        articles: [...INITIAL_ARTICLES],
        tasks: [],
        meals: [],
        stocks: [],
        imports: [],
        audits: [],
        pdes: [],
        notifications: [],
        salesEntries: [],
        salesPopupAcks: [],
        ipDayRecords: [],
        vacationPeriods: [],
        vacationPopupAcks: [],
        chfVacationRecords: [],
        deletedImportIds: [],
      };
      this.stripLegacyIpaAndEnforceRoleRules();
      this.ensureDefaultCollaboratorVacationProfiles();
    }
  }

  private reconcileOfficialCatalog(): { changed: boolean; added: number; updated: number; removed: number } {
    const removedSet = new Set(REMOVED_CATALOG_IDS);
    const officialMap = new Map(INITIAL_ARTICLES.map(a => [a.id, a]));
    const currentMap = new Map(this.store.articles.map(a => [a.id, a]));

    let added = 0;
    let updated = 0;
    let removed = 0;
    let changed = this.store.catalogVersion !== CATALOG_VERSION;

    // 1. Adicionar novos artigos e atualizar alterações oficiais (sem sobrepor edições manuais posteriores)
    const orderedResult: Article[] = [];
    for (const official of INITIAL_ARTICLES) {
      const existing = currentMap.get(official.id);
      if (!existing) {
        orderedResult.push({ ...official });
        added++;
        changed = true;
      } else {
        const isManuallyEditedAfterCatalog = (existing.updatedAt || '') > CATALOG_UPDATED_AT;
        const differs =
          existing.sku !== official.sku ||
          existing.description !== official.description ||
          existing.unit !== official.unit ||
          existing.barcode !== official.barcode ||
          existing.category !== official.category;

        if (!isManuallyEditedAfterCatalog && (differs || (existing.updatedAt || '') < official.updatedAt)) {
          orderedResult.push({
            ...existing,
            sku: official.sku,
            description: official.description,
            unit: official.unit,
            barcode: official.barcode,
            category: official.category,
            updatedAt: official.updatedAt,
          });
          if (differs) {
            updated++;
          }
          changed = true;
        } else {
          orderedResult.push(existing);
        }
      }
    }

    // 2. Preservar artigos personalizados criados manualmente e remover artigos descontinuados dos PDFs
    for (const existing of this.store.articles) {
      if (officialMap.has(existing.id)) continue;
      if (removedSet.has(existing.id) && (existing.updatedAt || '') <= CATALOG_UPDATED_AT) {
        removed++;
        changed = true;
        continue;
      }
      orderedResult.push(existing);
    }

    if (changed) {
      this.store.articles = orderedResult;
      this.store.catalogVersion = CATALOG_VERSION;
    }

    return { changed, added, updated, removed };
  }

  /**
   * Remove todos os processos de teste e registos anteriores ao arranque oficial (23/11/2026)
   * e repõe a estado inicial quaisquer tarefas de >= 23/11/2026 marcadas em testes antes do arranque.
   * Preserva integralmente colaboradores, catálogo oficial e escalas já importadas para >= 23/11/2026.
   */
  private applyOfficialLaunchReset(): {
    changed: boolean;
    deletedTaskIds: string[];
    deletedMealIds: string[];
    deletedStockIds: string[];
    deletedPdeIds: string[];
    deletedNotificationIds: string[];
    deletedImportIds: string[];
    deletedAuditIds: string[];
    resetTasks: DailyTask[];
    resetTaskCount: number;
  } {
    const deletedTaskIds: string[] = [];
    const deletedMealIds: string[] = [];
    const deletedStockIds: string[] = [];
    const deletedPdeIds: string[] = [];
    const deletedNotificationIds: string[] = [];
    const deletedImportIds: string[] = [];
    const deletedAuditIds: string[] = [];
    const resetTasks: DailyTask[] = [];

    let changed = this.store.officialLaunchResetApplied !== OFFICIAL_LAUNCH_DATE;

    // 1. Limpar todos os processos de Stocks criados antes de 23/11/2026
    this.store.stocks = (this.store.stocks || []).filter(s => {
      const isPreLaunch = s.createdAt
        ? s.createdAt < OFFICIAL_LAUNCH_CUTOFF_ISO
        : (s.registrationDate || '') < OFFICIAL_LAUNCH_DATE;
      if (isPreLaunch) {
        deletedStockIds.push(s.id);
        changed = true;
        return false;
      }
      return true;
    });

    // 2. Limpar todos os processos de PDE submetidos antes de 23/11/2026
    this.store.pdes = (this.store.pdes || []).filter(p => {
      const isPreLaunch = !p.submittedAt || p.submittedAt < OFFICIAL_LAUNCH_CUTOFF_ISO;
      if (isPreLaunch) {
        deletedPdeIds.push(p.id);
        changed = true;
        return false;
      }
      return true;
    });

    // 3. Limpar tarefas anteriores a 23/11/2026 e repor tarefas >= 23/11/2026 respondidas em teste antes de 23/11/2026
    this.store.tasks = (this.store.tasks || []).filter(t => {
      if ((t.date || '') < OFFICIAL_LAUNCH_DATE) {
        deletedTaskIds.push(t.id);
        changed = true;
        return false;
      }
      const answeredBeforeLaunch =
        t.status !== 'POR_ASSINALAR' && (!t.answeredAt || t.answeredAt < OFFICIAL_LAUNCH_CUTOFF_ISO);
      const hasPreLaunchHistory =
        Array.isArray(t.history) &&
        t.history.length > 0 &&
        t.history.every(h => !h.answeredAt || h.answeredAt < OFFICIAL_LAUNCH_CUTOFF_ISO);
      if (answeredBeforeLaunch || hasPreLaunchHistory) {
        t.status = 'POR_ASSINALAR';
        t.observation = undefined;
        t.answeredAt = undefined;
        t.answeredBy = undefined;
        t.history = [];
        resetTasks.push(t);
        changed = true;
      }
      return true;
    });

    // 4. Limpar refeições anteriores a 23/11/2026
    this.store.meals = (this.store.meals || []).filter(m => {
      if ((m.date || '') < OFFICIAL_LAUNCH_DATE) {
        deletedMealIds.push(m.id);
        changed = true;
        return false;
      }
      return true;
    });

    // 5. Limpar notificações anteriores a 23/11/2026
    this.store.notifications = (this.store.notifications || []).filter(n => {
      if (!n.createdAt || n.createdAt < OFFICIAL_LAUNCH_CUTOFF_ISO) {
        deletedNotificationIds.push(n.id);
        changed = true;
        return false;
      }
      return true;
    });

    // 6. Limpar importações exclusivamente anteriores a 23/11/2026 (preservar importações da semana de 23/11 em diante)
    this.store.imports = (this.store.imports || []).filter(imp => {
      const dates = (imp.rows || []).map(r => r.date).filter((d): d is string => Boolean(d));
      const hasOfficialDate = dates.some(d => d >= OFFICIAL_LAUNCH_DATE);
      if (hasOfficialDate) return true;
      const isPreLaunch = dates.length > 0 || !imp.uploadedAt || imp.uploadedAt < OFFICIAL_LAUNCH_CUTOFF_ISO;
      if (isPreLaunch) {
        deletedImportIds.push(imp.id);
        changed = true;
        return false;
      }
      return true;
    });

    // 7. Limpar registos de auditoria de testes anteriores a 23/11/2026 (mantendo registo de arranque/reset)
    this.store.audits = (this.store.audits || []).filter(a => {
      if (a.action === 'RESET_INICIO_OFICIAL' || a.id === 'audit-init') return true;
      if (a.timestamp && a.timestamp < OFFICIAL_LAUNCH_CUTOFF_ISO) {
        deletedAuditIds.push(a.id);
        changed = true;
        return false;
      }
      return true;
    });

    // 8. Limpar registos diários IP anteriores ao arranque oficial
    this.store.ipDayRecords = (this.store.ipDayRecords || []).filter(s => {
      if ((s.date || '') < OFFICIAL_LAUNCH_DATE) {
        changed = true;
        return false;
      }
      return true;
    });

    this.store.officialLaunchResetApplied = OFFICIAL_LAUNCH_DATE;

    return {
      changed,
      deletedTaskIds,
      deletedMealIds,
      deletedStockIds,
      deletedPdeIds,
      deletedNotificationIds,
      deletedImportIds,
      deletedAuditIds,
      resetTasks,
      resetTaskCount: resetTasks.length,
    };
  }

  private isRemoteTaskNewer(local: DailyTask, remote: DailyTask): boolean {
    const localTs = local.updatedAt || local.answeredAt || '';
    const remoteTs = remote.updatedAt || remote.answeredAt || '';
    if (remoteTs !== localTs) return remoteTs > localTs;
    const localHist = local.history?.length || 0;
    const remoteHist = remote.history?.length || 0;
    if (remoteHist !== localHist) return remoteHist > localHist;
    if (local.status === 'POR_ASSINALAR' && remote.status !== 'POR_ASSINALAR') return true;
    return false;
  }

  private isRemoteStockNewer(local: StockRecord, remote: StockRecord): boolean {
    const localTs = local.updatedAt || local.resolvedAt || local.createdAt || '';
    const remoteTs = remote.updatedAt || remote.resolvedAt || remote.createdAt || '';
    if (remoteTs !== localTs) return remoteTs > localTs;
    const localHist = local.history?.length || 0;
    const remoteHist = remote.history?.length || 0;
    if (remoteHist !== localHist) return remoteHist > localHist;
    if (local.status === 'POR_TRATAR' && remote.status !== 'POR_TRATAR') return true;
    return false;
  }

  private isRemotePdeNewer(local: PdeRequest, remote: PdeRequest): boolean {
    const localTs = local.updatedAt || local.resolvedAt || local.submittedAt || '';
    const remoteTs = remote.updatedAt || remote.resolvedAt || remote.submittedAt || '';
    if (remoteTs !== localTs) return remoteTs > localTs;
    const localHist = local.history?.length || 0;
    const remoteHist = remote.history?.length || 0;
    if (remoteHist !== localHist) return remoteHist > localHist;
    if (local.status === 'PENDENTE' && remote.status !== 'PENDENTE') return true;
    return false;
  }

  private ensurePdeHistoryAndCleanup(pde: PdeRequest): boolean {
    let modified = false;
    const normalized = normalizePdeStatus(pde.status as string);
    if (pde.status !== normalized) {
      pde.status = normalized;
      modified = true;
    }
    if ((pde.status === 'RESOLVIDO' || pde.status === 'NAO_CONSIDERADO') && Array.isArray(pde.photos) && pde.photos.length > 0) {
      pde.photos = [];
      modified = true;
    }
    if (!Array.isArray(pde.history) || pde.history.length === 0) {
      const rebuilt: PdeHistoryEntry[] = [
        {
          timestamp: pde.submittedAt || new Date().toISOString(),
          authorNumber: pde.submittedByNumber,
          authorName: pde.submittedByName,
          action: 'CRIADO',
          newStatus: 'PENDENTE',
          details: `Pedido criado (${pde.defectReason}, lote ${pde.batchNumber}${pde.quantityUnits ? `, ${pde.quantityUnits} un.` : ''}).`,
        },
      ];
      if (pde.status !== 'PENDENTE' && pde.resolvedAt) {
        rebuilt.push({
          timestamp: pde.resolvedAt,
          authorNumber: pde.resolvedByNumber || '',
          authorName: pde.resolvedByName || 'Gestão',
          action: pde.status === 'RESOLVIDO' ? 'RESOLVIDO' : 'NAO_CONSIDERADO',
          previousStatus: 'PENDENTE',
          newStatus: pde.status,
          details: pde.resolutionNotes
            ? `${pde.resolutionNotes} (Fotografias removidas da base de dados)`
            : 'Estado atualizado e fotografias removidas da base de dados.',
        });
      }
      pde.history = rebuilt;
    }
    return modified;
  }

  private isRemovedCollaborator(
    mecanographicNumber?: string | null,
    id?: string | null
  ): boolean {
    const mec = String(mecanographicNumber || '').trim();
    const colabId = String(id || '').trim();
    if (mec && REMOVED_COLLABORATOR_NUMBERS.includes(mec)) return true;
    if (colabId && REMOVED_COLLABORATOR_IDS.includes(colabId)) return true;
    return false;
  }

  private purgeRemovedCollaborators(): {
    changed: boolean;
    deletedCollaboratorIds: string[];
    deletedTaskIds: string[];
    deletedMealIds: string[];
    deletedNotificationIds: string[];
    deletedStatisticIds: string[];
  } {
    const deletedCollaboratorIds: string[] = [];
    const deletedTaskIds: string[] = [];
    const deletedMealIds: string[] = [];
    const deletedNotificationIds: string[] = [];
    const deletedStatisticIds: string[] = [];

    const matchedIds = new Set<string>(REMOVED_COLLABORATOR_IDS);
    for (const c of this.store.collaborators || []) {
      if (this.isRemovedCollaborator(c.mecanographicNumber, c.id)) {
        matchedIds.add(c.id);
      }
    }

    const isRemovedRef = (mec?: string | null, id?: string | null) =>
      this.isRemovedCollaborator(mec, id) || Boolean(id && matchedIds.has(id));

    this.store.collaborators = (this.store.collaborators || []).filter(c => {
      if (isRemovedRef(c.mecanographicNumber, c.id)) {
        deletedCollaboratorIds.push(c.id);
        return false;
      }
      return true;
    });

    this.store.tasks = (this.store.tasks || []).filter(t => {
      if (isRemovedRef(t.mecanographicNumber, t.collaboratorId)) {
        deletedTaskIds.push(t.id);
        return false;
      }
      return true;
    });

    this.store.meals = (this.store.meals || []).filter(m => {
      if (isRemovedRef(m.mecanographicNumber, m.collaboratorId)) {
        deletedMealIds.push(m.id);
        return false;
      }
      return true;
    });

    this.store.notifications = (this.store.notifications || []).filter(n => {
      if (isRemovedRef(n.recipientNumber)) {
        deletedNotificationIds.push(n.id);
        return false;
      }
      return true;
    });

    this.store.vacationPeriods = (this.store.vacationPeriods || []).filter(v => {
      if (isRemovedRef(v.mecanographicNumber, v.collaboratorId)) {
        deletedStatisticIds.push(v.id);
        return false;
      }
      return true;
    });

    this.store.vacationPopupAcks = (this.store.vacationPopupAcks || []).filter(a => {
      if (isRemovedRef(a.mecanographicNumber)) {
        deletedStatisticIds.push(a.id || `vac-ack-${a.mecanographicNumber}-${VACATION_YEAR}`);
        return false;
      }
      return true;
    });

    this.store.ipDayRecords = (this.store.ipDayRecords || []).filter(s => {
      if (isRemovedRef(s.mecanographicNumber)) {
        deletedStatisticIds.push(s.id || this.getIpDayRecordId(s.mecanographicNumber, s.date));
        return false;
      }
      return true;
    });

    this.store.salesPopupAcks = (this.store.salesPopupAcks || []).filter(a => {
      if (isRemovedRef(a.mecanographicNumber)) {
        deletedStatisticIds.push(a.id || `sales-ack-${a.mecanographicNumber}`);
        return false;
      }
      return true;
    });

    const changed =
      deletedCollaboratorIds.length > 0 ||
      deletedTaskIds.length > 0 ||
      deletedMealIds.length > 0 ||
      deletedNotificationIds.length > 0 ||
      deletedStatisticIds.length > 0;

    return {
      changed,
      deletedCollaboratorIds,
      deletedTaskIds,
      deletedMealIds,
      deletedNotificationIds,
      deletedStatisticIds,
    };
  }

  private async hydrateFromFirestore(): Promise<void> {
    let remoteArticlesMap = new Map<string, Article>();
    let loadedArticlesFromRemote = false;
    let loadedStatisticsFromRemote = false;
    let hasRemoteSnapshot = false;
    let isRemoteCompletelyEmpty = false;
    let remoteLaunchCleanup: ReturnType<StorageManager['applyOfficialLaunchReset']> | null = null;
    let initialPendingGestorEvents: FirestoreGestorDataREventDoc[] = [];
    const removedColabRemoteIds = {
      collaborators: new Set<string>(),
      tasks: new Set<string>(),
      meals: new Set<string>(),
      notifications: new Set<string>(),
      statistics: new Set<string>(),
    };
    const deltaTasksToPush: DailyTask[] = [];
    const deltaCollaboratorsToPush = new Map<string, Collaborator>();
    const deltaStocksToPush: StockRecord[] = [];
    const deltaPdesToPush: PdeRequest[] = [];
    const deltaNotifsToPush: InAppNotification[] = [];
    const deltaIpRecordsToPush = new Map<string, IpDayRecord>();
    const legacyIpaIdsToDelete = new Set<string>();
    const staleRemoteImportIds = new Set<string>(this.store.deletedImportIds || []);
    const staleRemoteMealIds: string[] = [];
    const staleReadNotificationIds: string[] = [];
    const staleProcessedGestorEventIds: string[] = [];

    try {
      // Hidratação incremental e por delta orientada por sentinela (1 única leitura em arranques quentes!)
      let collectionsToLoad: SyncCollectionName[] = [...ALL_SYNC_COLLECTIONS];
      const deltaSince: Partial<Record<SyncCollectionName, string>> = {};
      const remoteSyncMeta = await fetchFirestoreSyncMeta();

      if (this.hadLocalStore && this.store.firestoreSyncMeta?.collections && remoteSyncMeta) {
        const localCols = this.store.firestoreSyncMeta.collections;
        const remoteDels = remoteSyncMeta.deletions || {};
        const lastFullMs = this.store.firestoreSyncMeta.lastFullSyncAt
          ? Date.parse(this.store.firestoreSyncMeta.lastFullSyncAt)
          : 0;
        const isStaleFullSync =
          !Number.isFinite(lastFullMs) || Date.now() - lastFullMs > SYNC_META_FULL_REFRESH_MS;

        const changedCols: SyncCollectionName[] = [];
        for (const col of ALL_SYNC_COLLECTIONS) {
          const remoteTs = remoteSyncMeta.collections[col];
          const localTs = localCols[col];
          const remoteDelTs = remoteDels[col];
          if (remoteTs && (!localTs || remoteTs > localTs)) {
            changedCols.push(col);
            // Usar consulta delta (where updatedAt > localTs) quando não houve eliminações na coleção
            if (
              localTs &&
              DELTA_SUPPORTED_COLLECTIONS.has(col) &&
              !(remoteDelTs && remoteDelTs > localTs)
            ) {
              deltaSince[col] = localTs;
            }
          } else if (isStaleFullSync && col !== 'articles') {
            changedCols.push(col);
          }
        }
        collectionsToLoad = changedCols;
        if (changedCols.length === 0) {
          console.log(
            '[Firebase] Cache local já está sincronizado com a nuvem (1 leitura sentinela; 0 coleções descarregadas).'
          );
        } else {
          const deltaList = Object.keys(deltaSince);
          console.log(
            `[Firebase] Hidratação incremental: a carregar apenas coleções alteradas (${changedCols.join(', ')})${
              deltaList.length > 0 ? ` [delta: ${deltaList.join(', ')}]` : ''
            }.`
          );
        }
      } else if (remoteSyncMeta) {
        // Arranque frio (sem store.json): o catálogo base de artigos já vem embutido na app!
        // Só ler artigos alterados após CATALOG_UPDATED_AT (poupa ~1.000+ unidades de leitura por arranque frio).
        const remoteArticlesTs = remoteSyncMeta.collections.articles;
        const remoteArticlesDelTs = remoteSyncMeta.deletions?.articles;
        if (!remoteArticlesTs || remoteArticlesTs <= CATALOG_UPDATED_AT) {
          collectionsToLoad = collectionsToLoad.filter(c => c !== 'articles');
          console.log(
            '[Firebase] Arranque frio otimizado: catálogo base local já atualizado (coleção articles dispensada).'
          );
        } else if (!(remoteArticlesDelTs && remoteArticlesDelTs > CATALOG_UPDATED_AT)) {
          deltaSince.articles = CATALOG_UPDATED_AT;
        }
      }

      const remote =
        collectionsToLoad.length > 0
          ? await loadCollectionsFromFirestore(collectionsToLoad, { deltaSince })
          : null;

      if (remote) {
        hasRemoteSnapshot = true;
        const deltaSet = new Set<SyncCollectionName>(remote.deltaCollections || []);
        const loadedFullSet =
          collectionsToLoad.length === ALL_SYNC_COLLECTIONS.length && deltaSet.size === 0;
        loadedArticlesFromRemote =
          remote.loadedCollections.includes('articles') && !deltaSet.has('articles');
        loadedStatisticsFromRemote =
          remote.loadedCollections.includes('statistics') && !deltaSet.has('statistics');
        if (remote.pendingGestorDataREvents && remote.pendingGestorDataREvents.length > 0) {
          initialPendingGestorEvents = remote.pendingGestorDataREvents;
        }
        if (remote.staleProcessedGestorEventIds && remote.staleProcessedGestorEventIds.length > 0) {
          staleProcessedGestorEventIds.push(...remote.staleProcessedGestorEventIds);
        }
        isRemoteCompletelyEmpty =
          loadedFullSet &&
          (remote.collaborators?.length || 0) === 0 &&
          (remote.articles?.length || 0) === 0 &&
          (remote.tasks?.length || 0) === 0 &&
          (remote.stocks?.length || 0) === 0 &&
          (remote.pdes?.length || 0) === 0;

        let changed = false;
        const removedSet = new Set(REMOVED_CATALOG_IDS);
        if (loadedArticlesFromRemote) {
          remoteArticlesMap = new Map((remote.articles || []).map(a => [a.id, a]));
        }

        // 1. Colaboradores (preservar edições/adições/remoções guardadas na nuvem, excluindo colaboradores apagados definitivamente)
        if (remote.collaborators && remote.collaborators.length > 0) {
          const validRemoteColabs: Collaborator[] = [];
          for (const rc of remote.collaborators) {
            if (this.isRemovedCollaborator(rc.mecanographicNumber, rc.id)) {
              removedColabRemoteIds.collaborators.add(rc.id);
              continue;
            }
            validRemoteColabs.push(rc);
          }

          if (!this.hadLocalStore) {
            this.store.collaborators = [...validRemoteColabs];
          } else {
            const colabMap = new Map(this.store.collaborators.map(c => [c.id, c]));
            for (const rc of validRemoteColabs) {
              if (this.mutatedKeys.has(`collaborators:${rc.id}`)) continue;
              const local = colabMap.get(rc.id);
              if (!local || (rc.updatedAt || '') >= (local.updatedAt || '')) {
                colabMap.set(rc.id, rc);
              }
            }
            this.store.collaborators = Array.from(colabMap.values());
          }
          // Garantir consistência das regras permanentes de colaboradores
          const yasmin = this.store.collaborators.find(c => c.mecanographicNumber === '436450');
          if (yasmin && yasmin.role !== 'COLABORADOR') {
            yasmin.role = 'COLABORADOR';
            yasmin.updatedAt = new Date().toISOString();
          }
          this.store.collaborators.forEach(c => {
            if (c.status === 'PENDENTE_ATIVACAO') c.status = 'ATIVO';
          });
          changed = true;
        }

        // 2. Artigos do catálogo (preservar edições manuais posteriores, sem deixar a nuvem antiga reverter o catálogo 2026-12-10)
        if (remote.articles && remote.articles.length > 0) {
          const artMap = new Map(this.store.articles.map(a => [a.id, a]));
          for (const ra of remote.articles) {
            if (this.mutatedKeys.has(`articles:${ra.id}`)) continue;
            if (removedSet.has(ra.id) && (ra.updatedAt || '') <= CATALOG_UPDATED_AT) {
              continue;
            }
            const local = artMap.get(ra.id);
            if (!local || (ra.updatedAt || '') > (local.updatedAt || '')) {
              artMap.set(ra.id, ra);
            }
          }
          this.store.articles = Array.from(artMap.values());
          this.reconcileOfficialCatalog();
          changed = true;
        }

        // 3. Tarefas (merge seguro por timestamp — nunca descartar nem apagar tarefas remotas no arranque para proteger IPA)
        if (remote.tasks && remote.tasks.length > 0) {
          const taskMap = new Map(this.store.tasks.map(t => [t.id, t]));
          const remoteTaskMap = new Map<string, DailyTask>();
          for (const rt of remote.tasks) {
            if (this.isRemovedCollaborator(rt.mecanographicNumber, rt.collaboratorId)) {
              removedColabRemoteIds.tasks.add(rt.id);
              continue;
            }
            if (rt.mecanographicNumber === '56359') continue;
            remoteTaskMap.set(rt.id, rt);
            if (this.mutatedKeys.has(`tasks:${rt.id}`)) continue;
            const local = taskMap.get(rt.id);
            if (!local || this.isRemoteTaskNewer(local, rt)) {
              taskMap.set(rt.id, rt);
            } else if (this.isRemoteTaskNewer(rt, local)) {
              deltaTasksToPush.push(local);
            }
          }
          if (!deltaSet.has('tasks')) {
            for (const local of this.store.tasks) {
              if (!remoteTaskMap.has(local.id) && (local.updatedAt || local.answeredAt || local.type === 'ADICIONAL')) {
                deltaTasksToPush.push(local);
              }
            }
          }
          this.store.tasks = Array.from(taskMap.values());
          changed = true;
        }

        // 4. Refeições
        if (remote.meals && remote.meals.length > 0) {
          const mealMap = new Map(this.store.meals.map(m => [m.id, m]));
          for (const rm of remote.meals) {
            if (this.isRemovedCollaborator(rm.mecanographicNumber, rm.collaboratorId)) {
              removedColabRemoteIds.meals.add(rm.id);
              continue;
            }
            if (rm.importId && staleRemoteImportIds.has(rm.importId)) {
              staleRemoteMealIds.push(rm.id);
              continue;
            }
            if (rm.mecanographicNumber !== '56359' && !this.mutatedKeys.has(`meals:${rm.id}`)) {
              mealMap.set(rm.id, rm);
            }
          }
          this.store.meals = Array.from(mealMap.values());
          changed = true;
        }

        // 5. Stocks (merge seguro por timestamp/histórico para nunca reverter tratamentos locais)
        if (remote.stocks && remote.stocks.length > 0) {
          const stockMap = new Map(this.store.stocks.map(s => [s.id, s]));
          const remoteStockMap = new Map<string, StockRecord>();
          for (const rs of remote.stocks) {
            rs.status = normalizeStockStatus(rs.status as string);
            remoteStockMap.set(rs.id, rs);
            if (this.mutatedKeys.has(`stocks:${rs.id}`)) continue;
            const local = stockMap.get(rs.id);
            if (!local || this.isRemoteStockNewer(local, rs)) {
              stockMap.set(rs.id, rs);
            } else if (this.isRemoteStockNewer(rs, local)) {
              deltaStocksToPush.push(local);
            }
          }
          if (!deltaSet.has('stocks')) {
            for (const local of this.store.stocks) {
              if (!remoteStockMap.has(local.id)) {
                deltaStocksToPush.push(local);
              }
            }
          }
          this.store.stocks = Array.from(stockMap.values());
          changed = true;
        }

        // 6. PDEs (merge seguro preservando histórico e removendo fotos de concluídos)
        if (remote.pdes && remote.pdes.length > 0) {
          const pdeMap = new Map(this.store.pdes.map(p => [p.id, p]));
          const remotePdeMap = new Map<string, PdeRequest>();
          for (const rp of remote.pdes) {
            this.ensurePdeHistoryAndCleanup(rp);
            remotePdeMap.set(rp.id, rp);
            if (this.mutatedKeys.has(`pdes:${rp.id}`)) continue;
            const local = pdeMap.get(rp.id);
            if (!local || this.isRemotePdeNewer(local, rp)) {
              pdeMap.set(rp.id, rp);
            } else if (this.isRemotePdeNewer(rp, local)) {
              deltaPdesToPush.push(local);
            }
          }
          if (!deltaSet.has('pdes')) {
            for (const local of this.store.pdes) {
              this.ensurePdeHistoryAndCleanup(local);
              if (!remotePdeMap.has(local.id)) {
                deltaPdesToPush.push(local);
              }
            }
          }
          this.store.pdes = Array.from(pdeMap.values());
          changed = true;
        } else if (remote.loadedCollections.includes('pdes') && !deltaSet.has('pdes')) {
          for (const local of this.store.pdes) {
            this.ensurePdeHistoryAndCleanup(local);
            deltaPdesToPush.push(local);
          }
        }

        // 7. Notificações (preservar estado "lido" local e podar notificações lidas com > 30 dias para reduzir leituras)
        if (remote.notifications && remote.notifications.length > 0) {
          const notifCutoffIso = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
          const notifMap = new Map(this.store.notifications.map(n => [n.id, n]));
          for (const rn of remote.notifications) {
            if (this.isRemovedCollaborator(rn.recipientNumber)) {
              removedColabRemoteIds.notifications.add(rn.id);
              continue;
            }
            if (rn.read && rn.createdAt && rn.createdAt < notifCutoffIso) {
              staleReadNotificationIds.push(rn.id);
              notifMap.delete(rn.id);
              continue;
            }
            if (this.mutatedKeys.has(`notifications:${rn.id}`)) continue;
            const local = notifMap.get(rn.id);
            if (!local || (!local.read && rn.read)) {
              notifMap.set(rn.id, rn);
            } else if (local.read && !rn.read) {
              deltaNotifsToPush.push(local);
            }
          }
          this.store.notifications = Array.from(notifMap.values());
          changed = true;
        }

        // 8. Importações (Excel / PDF e linhas de Folga/Férias)
        if (remote.imports && remote.imports.length > 0) {
          const importMap = new Map(this.store.imports.map(i => [i.id, i]));
          for (const ri of remote.imports) {
            if (staleRemoteImportIds.has(ri.id)) {
              continue;
            }
            if (!this.mutatedKeys.has(`imports:${ri.id}`)) {
              importMap.set(ri.id, ri);
            }
          }
          this.store.imports = Array.from(importMap.values());
          const removedDuplicates = this.normalizeImportPrecedence();
          for (const dup of removedDuplicates) {
            staleRemoteImportIds.add(dup.id);
          }
          if (removedDuplicates.length > 0) {
            this.markDeletedImportIds(removedDuplicates.map(d => d.id));
          }
          changed = true;
        }

        // 9. Vendas de Dezembro e confirmações de Pop-up diário
        if (remote.salesEntries && remote.salesEntries.length > 0) {
          const salesMap = new Map(this.store.salesEntries.map(s => [s.date, s]));
          for (const rs of remote.salesEntries) {
            if (!rs || !rs.date) continue;
            const docId = rs.id || `sales-day-${rs.date}`;
            if (this.mutatedKeys.has(`statistics:${docId}`)) continue;
            const local = salesMap.get(rs.date);
            if (!local || (rs.updatedAt && (!local.updatedAt || rs.updatedAt >= local.updatedAt))) {
              salesMap.set(rs.date, { ...rs, id: docId, docType: 'SALES_ENTRY' });
            }
          }
          this.store.salesEntries = Array.from(salesMap.values()).sort((a, b) => a.date.localeCompare(b.date));
          changed = true;
        }

        if (remote.salesPopupAcks && remote.salesPopupAcks.length > 0) {
          const ackMap = new Map(this.store.salesPopupAcks.map(a => [a.mecanographicNumber, a]));
          for (const ra of remote.salesPopupAcks) {
            if (!ra || !ra.mecanographicNumber) continue;
            const docId = ra.id || `sales-ack-${ra.mecanographicNumber}`;
            if (this.isRemovedCollaborator(ra.mecanographicNumber)) {
              removedColabRemoteIds.statistics.add(docId);
              continue;
            }
            if (this.mutatedKeys.has(`statistics:${docId}`)) continue;
            const local = ackMap.get(ra.mecanographicNumber);
            if (!local || (ra.seenAt && (!local.seenAt || ra.seenAt >= local.seenAt))) {
              ackMap.set(ra.mecanographicNumber, { ...ra, id: docId, docType: 'SALES_POPUP_ACK' });
            }
          }
          this.store.salesPopupAcks = Array.from(ackMap.values());
          changed = true;
        }

        // 10. Registos diários de tarefas IP (inclui migração de dados brutos do antigo IPA antes da purga definitiva)
        if (remote.ipDayRecords && remote.ipDayRecords.length > 0) {
          for (const rrec of remote.ipDayRecords) {
            if (!rrec || !rrec.mecanographicNumber || !rrec.date || !Array.isArray(rrec.tasks)) {
              continue;
            }
            const docId = rrec.id || this.getIpDayRecordId(rrec.mecanographicNumber, rrec.date);
            if (this.isRemovedCollaborator(rrec.mecanographicNumber)) {
              removedColabRemoteIds.statistics.add(docId);
              continue;
            }
            if (rrec.mecanographicNumber === '56359') continue;
            if (this.mutatedKeys.has(`statistics:${docId}`)) continue;
            const merged = this.upsertIpDayRecord(rrec.mecanographicNumber, rrec.date, rrec.tasks);
            if (merged) changed = true;
          }
        }
        if (remote.legacyIpaStatisticIds && remote.legacyIpaStatisticIds.length > 0) {
          for (const legacyId of remote.legacyIpaStatisticIds) {
            if (legacyId) legacyIpaIdsToDelete.add(legacyId);
          }
        }

        // 11. Férias 2027 (períodos marcados + confirmações diárias de pop-up)
        if (remote.vacationPeriods && remote.vacationPeriods.length > 0) {
          const vacMap = new Map(
            (this.store.vacationPeriods || []).map(v => [v.id, v])
          );
          for (const rv of remote.vacationPeriods) {
            if (!rv || !rv.id || !rv.mecanographicNumber) continue;
            if (this.isRemovedCollaborator(rv.mecanographicNumber, rv.collaboratorId)) {
              removedColabRemoteIds.statistics.add(rv.id);
              continue;
            }
            if (this.mutatedKeys.has(`statistics:${rv.id}`)) continue;
            const local = vacMap.get(rv.id);
            if (!local || (rv.updatedAt && (!local.updatedAt || rv.updatedAt >= local.updatedAt))) {
              vacMap.set(rv.id, { ...rv, docType: 'VACATION_PERIOD' });
              changed = true;
            }
          }
          this.store.vacationPeriods = Array.from(vacMap.values()).sort((a, b) =>
            a.startDate.localeCompare(b.startDate)
          );
        }

        if (remote.vacationPopupAcks && remote.vacationPopupAcks.length > 0) {
          const vacAckMap = new Map(
            (this.store.vacationPopupAcks || []).map(a => [a.mecanographicNumber, a])
          );
          for (const ra of remote.vacationPopupAcks) {
            if (!ra || !ra.mecanographicNumber) continue;
            const docId = ra.id || `vac-ack-${ra.mecanographicNumber}-${VACATION_YEAR}`;
            if (this.isRemovedCollaborator(ra.mecanographicNumber)) {
              removedColabRemoteIds.statistics.add(docId);
              continue;
            }
            if (this.mutatedKeys.has(`statistics:${docId}`)) continue;
            const local = vacAckMap.get(ra.mecanographicNumber);
            if (!local || (ra.seenAt && (!local.seenAt || ra.seenAt >= local.seenAt))) {
              vacAckMap.set(ra.mecanographicNumber, {
                ...ra,
                id: docId,
                docType: 'VACATION_POPUP_ACK',
              });
              changed = true;
            }
          }
          this.store.vacationPopupAcks = Array.from(vacAckMap.values());
        }

        // 12. Férias CHF 2027 (Chefias Frescos Cascais)
        if (remote.chfVacationRecords && remote.chfVacationRecords.length > 0) {
          const chfMap = new Map(
            (this.store.chfVacationRecords || []).map(r => [r.memberId, r])
          );
          for (const rr of remote.chfVacationRecords) {
            if (!rr || !rr.memberId || !Array.isArray(rr.vacationDates)) continue;
            const docId = rr.id || `chf-vac-${rr.memberId}-${VACATION_YEAR}`;
            if (this.mutatedKeys.has(`statistics:${docId}`)) continue;
            const local = chfMap.get(rr.memberId);
            if (!local || (rr.updatedAt && (!local.updatedAt || rr.updatedAt >= local.updatedAt))) {
              chfMap.set(rr.memberId, {
                ...rr,
                id: docId,
                docType: 'CHF_VACATION_RECORD',
                year: rr.year || VACATION_YEAR,
                entitledDays: Number.isInteger(rr.entitledDays)
                  ? rr.entitledDays
                  : CHF_DEFAULT_ENTITLEMENT,
                vacationDates: Array.from(new Set(rr.vacationDates)).sort(),
              });
              changed = true;
            }
          }
          this.store.chfVacationRecords = Array.from(chfMap.values());
        }

        if (this.ensureDefaultCollaboratorVacationProfiles()) {
          changed = true;
        }

        let henriqueMigrated = false;
        if (this.migrateCollaboratorNumber('56813', '50813', 'HENRIQUE SOUSA')) {
          changed = true;
          henriqueMigrated = true;
        }
        if (this.migrateCollaboratorNumber('508913', '50813', 'HENRIQUE SOUSA')) {
          changed = true;
          henriqueMigrated = true;
        }
        if (remote.collaborators?.some(c => c.id === 'colab-56813')) {
          await deleteDocument('collaborators', 'colab-56813');
        }
        if (remote.collaborators?.some(c => c.id === 'colab-508913')) {
          await deleteDocument('collaborators', 'colab-508913');
        }
        if (henriqueMigrated) {
          const henrique = this.store.collaborators.find(c => c.mecanographicNumber === '50813');
          if (henrique) {
            await syncDocument('collaborators', henrique.id, henrique);
          }
          const henriqueTasks = this.store.tasks.filter(t => t.mecanographicNumber === '50813');
          if (henriqueTasks.length > 0) await syncDocumentsBatch('tasks', henriqueTasks);
          const henriqueMeals = this.store.meals.filter(m => m.mecanographicNumber === '50813');
          if (henriqueMeals.length > 0) await syncDocumentsBatch('meals', henriqueMeals);
          const henriqueStocks = this.store.stocks.filter(s => s.authorNumber === '50813');
          if (henriqueStocks.length > 0) await syncDocumentsBatch('stocks', henriqueStocks);
          const henriquePdes = this.store.pdes.filter(
            p => p.submittedByNumber === '50813' || p.resolvedByNumber === '50813'
          );
          if (henriquePdes.length > 0) await syncDocumentsBatch('pdes', henriquePdes);
        }

        // Garantir purga definitiva de colaboradores fora dos quadros também após hidratação do Firestore
        const postHydratePurge = this.purgeRemovedCollaborators();
        for (const id of postHydratePurge.deletedCollaboratorIds) removedColabRemoteIds.collaborators.add(id);
        for (const id of postHydratePurge.deletedTaskIds) removedColabRemoteIds.tasks.add(id);
        for (const id of postHydratePurge.deletedMealIds) removedColabRemoteIds.meals.add(id);
        for (const id of postHydratePurge.deletedNotificationIds) removedColabRemoteIds.notifications.add(id);
        for (const id of postHydratePurge.deletedStatisticIds) removedColabRemoteIds.statistics.add(id);
        if (postHydratePurge.changed) {
          changed = true;
        }

        // Aplicar reset oficial de pré-arranque (23/11/2026) também sobre os dados vindos do Firestore
        remoteLaunchCleanup = this.applyOfficialLaunchReset();
        if (remoteLaunchCleanup.changed) {
          const totalPurged =
            remoteLaunchCleanup.deletedStockIds.length +
            remoteLaunchCleanup.deletedPdeIds.length +
            remoteLaunchCleanup.deletedTaskIds.length +
            remoteLaunchCleanup.deletedMealIds.length +
            remoteLaunchCleanup.deletedNotificationIds.length +
            remoteLaunchCleanup.deletedImportIds.length +
            remoteLaunchCleanup.resetTaskCount;
          if (totalPurged > 0) {
            this.logAudit(
              'SISTEMA',
              'Início Oficial',
              'RESET_INICIO_OFICIAL',
              'Sistema',
              `Limpeza na nuvem concluída para arranque oficial em ${OFFICIAL_LAUNCH_DATE}: ${remoteLaunchCleanup.deletedStockIds.length} stocks, ${remoteLaunchCleanup.deletedPdeIds.length} PDEs, ${remoteLaunchCleanup.deletedTaskIds.length} tarefas anteriores e ${remoteLaunchCleanup.resetTaskCount} estados de teste limpos.`
            );
          }
          changed = true;
        }

        // Limpar quaisquer campos legados IPA vindos da nuvem e aplicar restrição de Vínculo a COLABORADOR
        const legacyCleanup = this.stripLegacyIpaAndEnforceRoleRules();
        if (legacyCleanup.changed) {
          for (const uc of legacyCleanup.updatedCollaborators) {
            deltaCollaboratorsToPush.set(uc.id, uc);
          }
          for (const ut of legacyCleanup.updatedTasks) {
            if (!deltaTasksToPush.some(t => t.id === ut.id)) {
              deltaTasksToPush.push(ut);
            }
          }
          for (const mr of legacyCleanup.migratedIpRecords) {
            deltaIpRecordsToPush.set(mr.id, mr);
          }
          changed = true;
        }

        // Recuperar automaticamente tarefas perdidas de importações publicadas e backfill IP.
        // Só lê a coleção 'audits' se ainda não existirem registos IP na nuvem (evita milhares de leituras em arranques frios!).
        let extraFirestoreAudits: AuditLog[] = [];
        if (this.store.ipHistoryRecoveryVersion !== IP_HISTORY_RECOVERY_VERSION) {
          if ((this.store.ipDayRecords || []).length === 0) {
            extraFirestoreAudits = await loadAuditsFromFirestore();
            const mergedCount = this.mergeExtraAuditsIntoStore(extraFirestoreAudits);
            if (mergedCount > 0) changed = true;
          }
          this.store.ipHistoryRecoveryVersion = IP_HISTORY_RECOVERY_VERSION;
          changed = true;
        }
        const recovery = this.recoverMissingTasksAndIpHistory(extraFirestoreAudits);
        if (recovery.recoveredTasks.length > 0) {
          for (const rt of recovery.recoveredTasks) {
            if (!deltaTasksToPush.some(t => t.id === rt.id)) {
              deltaTasksToPush.push(rt);
            }
          }
          changed = true;
        }
        if (recovery.changedRecords.length > 0) {
          for (const rec of recovery.changedRecords) {
            deltaIpRecordsToPush.set(rec.id, rec);
          }
          changed = true;
        }

        // Converter tarefas POR_ASSINALAR após as 02:00 do dia seguinte para NAO_FEITA (-0,5 IP Dia)
        const deadlineSweep = this.expireUnmarkedTasksPastDeadline(new Date(), { skipPersist: true });
        if (deadlineSweep.expiredTasks.length > 0) {
          for (const et of deadlineSweep.expiredTasks) {
            if (!deltaTasksToPush.some(t => t.id === et.id)) {
              deltaTasksToPush.push(et);
            }
          }
          changed = true;
        }
        if (deadlineSweep.updatedRecords.length > 0) {
          for (const ur of deadlineSweep.updatedRecords) {
            deltaIpRecordsToPush.set(ur.id, ur);
          }
          changed = true;
        }

        // Enviar também registos IP locais ainda não presentes no Firestore (apenas quando statistics foi carregada por inteiro)
        if (loadedStatisticsFromRemote) {
          const remoteIpRecordIds = new Set(
            (remote.ipDayRecords || [])
              .filter(r => r.docType === 'IP_DAY_RECORD')
              .map(s => s.id)
          );
          for (const localRec of this.store.ipDayRecords || []) {
            if (!remoteIpRecordIds.has(localRec.id) || legacyIpaIdsToDelete.size > 0) {
              deltaIpRecordsToPush.set(localRec.id, localRec);
            }
          }
        }

        // Atualizar metadados locais de sincronização para que próximos arranques usem apenas 1 leitura sentinela
        const nowIso = new Date().toISOString();
        const prevMetaCols = this.store.firestoreSyncMeta?.collections || {};
        const nextMetaCols: Partial<Record<SyncCollectionName, string>> = { ...prevMetaCols };
        for (const col of remote.loadedCollections) {
          nextMetaCols[col] = remoteSyncMeta?.collections[col] || nowIso;
        }
        if (!remote.loadedCollections.includes('articles') && remoteSyncMeta?.collections.articles) {
          nextMetaCols.articles = remoteSyncMeta.collections.articles;
        } else if (!nextMetaCols.articles) {
          nextMetaCols.articles = CATALOG_UPDATED_AT;
        }
        this.store.firestoreSyncMeta = {
          collections: nextMetaCols,
          deletions: remoteSyncMeta?.deletions || this.store.firestoreSyncMeta?.deletions || {},
          lastFullSyncAt:
            remote.loadedCollections.length >= ALL_SYNC_COLLECTIONS.length - 1
              ? nowIso
              : this.store.firestoreSyncMeta?.lastFullSyncAt || nowIso,
        };
        if (!remoteSyncMeta && !isRemoteCompletelyEmpty) {
          void updateFirestoreSyncMeta(nextMetaCols, this.instanceId);
        }

        this.bumpDataRevision(true);
        this.save();
        if (changed) {
          console.log('[Storage] Base de dados hidratada com sucesso a partir do Firestore.');
        }
      }
    } catch (err) {
      console.warn('[Storage] Erro ao sincronizar a partir do Firestore:', err);
    }

    // Sincronizar APENAS diferenças reais (nunca reescrever a base de dados inteira no arranque para poupar quota do Firebase)
    const syncDeltaToFirestore = async () => {
      if (!hasRemoteSnapshot) {
        // Sem ligação/snapshot remoto (timeout ou quota): não fazer gravações em massa no arranque
        return;
      }

      if (isRemoteCompletelyEmpty) {
        console.log('[Firebase] Base de dados remota vazia — a efetuar sementeira inicial.');
        await syncAllToFirestore(this.store, { includeArticles: true });
        return;
      }

      if (remoteLaunchCleanup) {
        if (remoteLaunchCleanup.deletedStockIds.length > 0) {
          await deleteDocumentsBatch('stocks', remoteLaunchCleanup.deletedStockIds);
        }
        if (remoteLaunchCleanup.deletedPdeIds.length > 0) {
          await deleteDocumentsBatch('pdes', remoteLaunchCleanup.deletedPdeIds);
        }
        if (remoteLaunchCleanup.deletedTaskIds.length > 0) {
          await deleteDocumentsBatch('tasks', remoteLaunchCleanup.deletedTaskIds);
        }
        if (remoteLaunchCleanup.deletedMealIds.length > 0) {
          await deleteDocumentsBatch('meals', remoteLaunchCleanup.deletedMealIds);
        }
        if (remoteLaunchCleanup.deletedNotificationIds.length > 0) {
          await deleteDocumentsBatch('notifications', remoteLaunchCleanup.deletedNotificationIds);
        }
        if (remoteLaunchCleanup.deletedImportIds.length > 0) {
          await deleteDocumentsBatch('imports', remoteLaunchCleanup.deletedImportIds);
        }
        if (remoteLaunchCleanup.resetTasks.length > 0) {
          await syncDocumentsBatch('tasks', remoteLaunchCleanup.resetTasks);
        }
      }

      // Apagar definitivamente do Firestore os colaboradores removidos dos quadros e respetivos registos
      const remoteRemovedTotal =
        removedColabRemoteIds.collaborators.size +
        removedColabRemoteIds.tasks.size +
        removedColabRemoteIds.meals.size +
        removedColabRemoteIds.notifications.size +
        removedColabRemoteIds.statistics.size;
      if (remoteRemovedTotal > 0) {
        if (removedColabRemoteIds.collaborators.size > 0) {
          await deleteDocumentsBatch('collaborators', Array.from(removedColabRemoteIds.collaborators));
        }
        if (removedColabRemoteIds.tasks.size > 0) {
          await deleteDocumentsBatch('tasks', Array.from(removedColabRemoteIds.tasks));
        }
        if (removedColabRemoteIds.meals.size > 0) {
          await deleteDocumentsBatch('meals', Array.from(removedColabRemoteIds.meals));
        }
        if (removedColabRemoteIds.notifications.size > 0) {
          await deleteDocumentsBatch('notifications', Array.from(removedColabRemoteIds.notifications));
        }
        if (removedColabRemoteIds.statistics.size > 0) {
          await deleteDocumentsBatch('statistics', Array.from(removedColabRemoteIds.statistics));
        }
        console.log(
          `[Firebase] Colaboradores fora dos quadros purgados definitivamente: ${removedColabRemoteIds.collaborators.size} perfil(is), ${removedColabRemoteIds.tasks.size} tarefa(s), ${removedColabRemoteIds.meals.size} refeição(ões), ${removedColabRemoteIds.notifications.size} notificação(ões), ${removedColabRemoteIds.statistics.size} estatística(s)/férias.`
        );
      }

      if (loadedArticlesFromRemote) {
        const localArtMap = new Map(this.store.articles.map(a => [a.id, a]));
        const articlesToUpsert = this.store.articles.filter(localArt => {
          const remoteArt = remoteArticlesMap.get(localArt.id);
          if (!remoteArt) return true;
          return (
            remoteArt.sku !== localArt.sku ||
            remoteArt.description !== localArt.description ||
            remoteArt.unit !== localArt.unit ||
            remoteArt.barcode !== localArt.barcode ||
            remoteArt.category !== localArt.category ||
            remoteArt.active !== localArt.active
          );
        });

        const articleIdsToDelete = REMOVED_CATALOG_IDS.filter(
          id => remoteArticlesMap.has(id) && !localArtMap.has(id)
        );

        if (articlesToUpsert.length > 0) {
          await syncDocumentsBatch('articles', articlesToUpsert);
          this.noteCollectionSyncedToFirestore('articles');
          console.log(`[Firebase] Catálogo sincronizado: ${articlesToUpsert.length} artigos adicionados/atualizados.`);
        }
        if (articleIdsToDelete.length > 0) {
          await deleteDocumentsBatch('articles', articleIdsToDelete);
          this.noteCollectionSyncedToFirestore('articles');
          console.log(`[Firebase] Catálogo sincronizado: ${articleIdsToDelete.length} artigos descontinuados removidos.`);
        }
      }

      if (staleReadNotificationIds.length > 0) {
        await this.removeBatchFromFirestore('notifications', staleReadNotificationIds);
      }

      if (staleProcessedGestorEventIds.length > 0) {
        await deleteDocumentsBatch('statistics', staleProcessedGestorEventIds);
      }

      // Remover do Firestore apenas metadados de versões de importação duplicadas/eliminadas (NUNCA apagar tarefas no arranque!)
      if (staleRemoteMealIds.length > 0) {
        await this.removeBatchFromFirestore('meals', staleRemoteMealIds);
      }
      for (const obsoleteImportId of staleRemoteImportIds) {
        await this.purgeImportFromFirestore(obsoleteImportId, [], [], { importsOnly: true });
      }

      // Enviar registos diários IP novos/atualizados para a nuvem
      if (deltaIpRecordsToPush.size > 0) {
        await this.persistBatchToFirestore(
          'statistics',
          Array.from(deltaIpRecordsToPush.values()).map(s => ({ ...s, docType: 'IP_DAY_RECORD' }))
        );
      }

      // Apagar definitivamente do Firestore todos os documentos legados do antigo sistema IPA
      if (legacyIpaIdsToDelete.size > 0) {
        await deleteDocumentsBatch('statistics', Array.from(legacyIpaIdsToDelete));
        this.noteCollectionSyncedToFirestore('statistics', true);
        console.log(`[Firebase] Removidos definitivamente ${legacyIpaIdsToDelete.size} documento(s) do antigo sistema IPA.`);
      }

      if (deltaCollaboratorsToPush.size > 0) {
        await this.persistBatchToFirestore('collaborators', Array.from(deltaCollaboratorsToPush.values()));
      }

      // Enviar apenas registos locais comprovadamente mais recentes que a nuvem (ex: após falha temporária anterior)
      if (deltaTasksToPush.length > 0) {
        await this.persistBatchToFirestore('tasks', deltaTasksToPush);
      }
      if (deltaStocksToPush.length > 0) {
        await this.persistBatchToFirestore('stocks', deltaStocksToPush);
      }
      if (deltaPdesToPush.length > 0) {
        await this.persistBatchToFirestore('pdes', deltaPdesToPush);
      }
      if (deltaNotifsToPush.length > 0) {
        await this.persistBatchToFirestore('notifications', deltaNotifsToPush);
      }
    };

    syncDeltaToFirestore().catch(err => {
      console.warn('[Firebase] Erro ao sincronizar diferenças com Firestore:', err);
    });

    // Ativar listener em tempo real e processar de imediato quaisquer eventos do Gestor de Data R
    // que tenham chegado enquanto o processo esteve em repouso no Hostinger.
    this.reconcileMisattributedGestorDataRTasksForDate()
      .catch(err => {
        console.warn('[GestorDataR] Erro ao reconciliar tarefas automáticas de hoje:', err);
      })
      .finally(() => {
        if (initialPendingGestorEvents.length > 0) {
          this.processFirestoreGestorDataRDocs(initialPendingGestorEvents).catch(err => {
            console.warn('[GestorDataR] Erro ao processar eventos iniciais do Firestore:', err);
          });
        }
        this.startGestorDataRRealtimeSync();
        const startupRecoveryDates = new Set<string>(this.getActiveGestorDataRDates());
        if (this.hasRecoverableGestorDataRTasksForDate('2026-12-17')) {
          startupRecoveryDates.add('2026-12-17');
        }
        for (const recoveryDate of startupRecoveryDates) {
          const isHistoricalRecovery = recoveryDate === '2026-12-17';
          const needsRecovery = isHistoricalRecovery
            ? this.hasRecoverableGestorDataRTasksForDate(recoveryDate)
            : this.hasPendingGestorDataRTasksForDate(recoveryDate);
          if (needsRecovery) {
            this.recoverGestorDataREventsForDate(recoveryDate, {
              allowHistoricalRecovery: isHistoricalRecovery,
            }).catch(err => {
              console.warn(`[GestorDataR] Erro na recuperação inicial de ${recoveryDate}:`, err);
            });
          }
        }
      });
  }

  private writeStoreSync() {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      const tmpFile = `${DATA_FILE}.tmp`;
      fs.writeFileSync(tmpFile, JSON.stringify(this.store), 'utf-8');
      fs.renameSync(tmpFile, DATA_FILE);
    } catch (err) {
      console.error('Erro ao gravar store.json:', err);
    }
  }

  private async flushSaveAsync() {
    if (this.isSavingDisk) {
      this.needsSaveAgain = true;
      return;
    }
    this.isSavingDisk = true;
    try {
      await fs.promises.mkdir(DATA_DIR, { recursive: true });
      const tmpFile = `${DATA_FILE}.tmp`;
      const payload = JSON.stringify(this.store);
      await fs.promises.writeFile(tmpFile, payload, 'utf-8');
      await fs.promises.rename(tmpFile, DATA_FILE);
    } catch (err) {
      console.error('Erro ao gravar store.json (async):', err);
    } finally {
      this.isSavingDisk = false;
      if (this.needsSaveAgain) {
        this.needsSaveAgain = false;
        void this.flushSaveAsync();
      }
    }
  }

  private save() {
    this.bumpDataRevision(false);
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      void this.flushSaveAsync();
    }, 150);
    if (typeof (this.saveTimer as any).unref === 'function') {
      (this.saveTimer as any).unref();
    }
  }

  // --- Auditoria (armazenamento local limitado a 500 registos para reduzir ~50% das gravações no Firestore) ---
  public logAudit(authorNumber: string, authorName: string, action: string, entity: string, details: string) {
    const entry: AuditLog = {
      id: `audit-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
      timestamp: new Date().toISOString(),
      authorNumber,
      authorName,
      action,
      entity,
      details,
    };
    this.store.audits.unshift(entry);
    if (this.store.audits.length > 1500) {
      this.store.audits.length = 1500;
    }
    this.save();
  }

  public getAudits(): AuditLog[] {
    return this.store.audits;
  }

  public isDateVisibleForCollaborator(dateStr: string, now: Date = new Date()): boolean {
    if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
    const windowInfo = getCollaboratorVisibleWeekWindow(now);
    if (dateStr >= windowInfo.currentWeek.weekStart && dateStr <= windowInfo.currentWeek.weekEnd) {
      return true;
    }
    if (
      windowInfo.isInPreviousWeekGracePeriod &&
      dateStr >= windowInfo.previousWeek.weekStart &&
      dateStr <= windowInfo.previousWeek.weekEnd
    ) {
      return true;
    }
    return false;
  }

  // --- Datas Selecionáveis da Semana ---
  public getAvailableDates(user?: Collaborator): { date: string; label: string; week: string }[] {
    const windowInfo = getCollaboratorVisibleWeekWindow();
    const seedDates = new Set<string>();

    // Incluir sempre a semana atual a decorrer
    seedDates.add(windowInfo.todayStr);

    // Se estiver dentro da janela de tolerância de 3h na segunda-feira, garantir que a semana que acabou também está presente
    if (windowInfo.isInPreviousWeekGracePeriod) {
      seedDates.add(windowInfo.previousWeek.weekStart);
    }

    // Incluir todas as datas das tarefas, refeições ou importações publicadas
    this.store.tasks.forEach(t => { if (t.date) seedDates.add(t.date); });
    this.store.meals.forEach(m => { if (m.date) seedDates.add(m.date); });
    this.store.imports.forEach(imp => {
      if (imp.status === 'PUBLICADO' && Array.isArray(imp.rows)) {
        imp.rows.forEach((r: any) => { if (r?.date) seedDates.add(r.date); });
      }
    });

    // Expandir cada semana presente para incluir os 7 dias completos (Seg a Dom)
    const datesSet = new Set<string>();
    const weekLabelByMon = new Map<string, string>();

    for (const dateStr of seedDates) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) continue;
      const [year, month, day] = dateStr.split('-').map(Number);
      const utcDate = new Date(Date.UTC(year, month - 1, day));
      if (Number.isNaN(utcDate.getTime())) continue;
      const bounds = getWeekBoundsFromDate(dateStr, windowInfo.currentYear);
      const [my, mm, md] = bounds.weekStart.split('-').map(Number);
      const monUtc = new Date(Date.UTC(my, mm - 1, md));

      for (let i = 0; i < 7; i++) {
        const wd = new Date(monUtc.getTime() + i * 86400000).toISOString().split('T')[0];
        datesSet.add(wd);
      }

      if (!weekLabelByMon.has(bounds.weekStart)) {
        weekLabelByMon.set(bounds.weekStart, bounds.weekLabel);
      }
    }

    let sorted = Array.from(datesSet).sort();

    // Regra: administradores (ADMIN / ADMIN_2) consultam várias semanas; colaboradores veem apenas a semana em vigor (+ semana anterior nas 3h iniciais de segunda)
    if (user && user.role !== 'ADMIN' && user.role !== 'ADMIN_2') {
      sorted = sorted.filter(d => this.isDateVisibleForCollaborator(d));
    }

    const weekdayNames = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];

    return sorted.map(dateStr => {
      const [year, month, day] = dateStr.split('-').map(Number);
      const utcDate = new Date(Date.UTC(year, month - 1, day));
      const dayOfWeek = weekdayNames[utcDate.getUTCDay()];
      const label = `${dayOfWeek}, ${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}`;
      const bounds = getWeekBoundsFromDate(dateStr, windowInfo.currentYear);
      return {
        date: dateStr,
        label,
        week: weekLabelByMon.get(bounds.weekStart) || bounds.weekLabel,
      };
    });
  }

  // --- Adicionar Tarefas da Semana Seguinte (16/11 a 22/11) ---
  public async addNextWeek(weekLabel: string, author: Collaborator): Promise<{ success: boolean; tasksCount: number }> {
    const nextWeekDates = [
      '2026-11-16',
      '2026-11-17',
      '2026-11-18',
      '2026-11-19',
      '2026-11-20',
      '2026-11-21',
      '2026-11-22',
    ];

    const newTasks: DailyTask[] = [];
    const newMeals: MealSchedule[] = [];

    // Colaboradores da secção (excluindo administradores, admin 2 e gestores stocks & pde)
    const workers = this.store.collaborators.filter(
      c => c.role !== 'ADMIN' && c.role !== 'ADMIN_2' && c.role !== 'GESTOR_STOCKS_PDE' && c.status === 'ATIVO'
    );

    nextWeekDates.forEach((date, dayIdx) => {
      workers.forEach((colab, cIdx) => {
        // Rotação padrão de tarefas e folgas da secção
        const isOff = (cIdx + dayIdx) % 7 === 0 || (cIdx + dayIdx) % 7 === 1;
        if (!isOff) {
          const taskType = (cIdx + dayIdx) % 3 === 0 ? 'A' : (cIdx + dayIdx) % 3 === 1 ? 'B' : 'C';
          const mealHour = cIdx % 2 === 0 ? '10:00' : '19:00';

          const taskDesc = `TAREFA ${taskType}`;

          newTasks.push({
            id: `task-next-${colab.mecanographicNumber}-${date}`,
            collaboratorId: colab.id,
            mecanographicNumber: colab.mecanographicNumber,
            collaboratorName: colab.name,
            date,
            description: taskDesc,
            type: 'PRINCIPAL',
            source: 'PTD',
            status: 'POR_ASSINALAR',
            history: [],
          });

          // Tarefa secundária rotativa
          newTasks.push({
            id: `task-next-sec-${colab.mecanographicNumber}-${date}`,
            collaboratorId: colab.id,
            mecanographicNumber: colab.mecanographicNumber,
            collaboratorName: colab.name,
            date,
            description: cIdx % 2 === 0 ? 'VERIFICAR R\'s e VALIDADES' : 'ARRUMAR CAIXAS CHEP',
            type: 'SECUNDARIA',
            source: 'PTS',
            time: cIdx % 2 === 0 ? 'DURANTE O TURNO' : '13:00',
            status: 'POR_ASSINALAR',
            history: [],
          });

          newMeals.push({
            id: `meal-next-${colab.mecanographicNumber}-${date}`,
            collaboratorId: colab.id,
            mecanographicNumber: colab.mecanographicNumber,
            collaboratorName: colab.name,
            date,
            time: mealHour,
            source: 'PTD',
          });
        }
      });
    });

    // Adicionar as novas tarefas e refeições
    this.store.tasks.push(...newTasks);
    this.store.meals.push(...newMeals);

    // Registar importação da semana seguinte
    const nextImp: ImportRecord = {
      id: `imp-${Date.now()}`,
      sourceType: 'PTD',
      week: weekLabel || 'Semana 16/11 a 22/11',
      fileName: 'ptd_app_semana_seguinte.pdf',
      fileHash: `hash-next-${Date.now()}`,
      version: 1,
      status: 'PUBLICADO',
      uploadedAt: new Date().toISOString(),
      uploadedBy: author.name,
      publishedAt: new Date().toISOString(),
      publishedBy: author.name,
      rowCount: newTasks.length,
      warnings: [],
      rows: [],
    };
    this.store.imports.unshift(nextImp);

    this.logAudit(
      author.mecanographicNumber,
      author.name,
      'IMPORTAR_SEMANA_SEGUINTE',
      'Importação',
      `Adicionadas tarefas da semana ${weekLabel} (${newTasks.length} tarefas criadas)`
    );
    this.save();

    await Promise.all([
      syncDocument('imports', nextImp.id, nextImp),
      syncDocumentsBatch('tasks', newTasks),
      syncDocumentsBatch('meals', newMeals),
    ]);

    return { success: true, tasksCount: newTasks.length };
  }

  // --- Colaboradores ---
  public getCollaborators(includeInactive = false): Collaborator[] {
    if (includeInactive) return this.store.collaborators;
    return this.store.collaborators.filter(c => c.status !== 'DESATIVADO');
  }

  public getCollaboratorByNumber(mecanographicNumber: string): Collaborator | undefined {
    return this.store.collaborators.find(
      c => c.mecanographicNumber.trim() === mecanographicNumber.trim()
    );
  }

  public getCollaboratorById(id: string): Collaborator | undefined {
    return this.store.collaborators.find(c => c.id === id);
  }

  private migrateCollaboratorNumber(oldNumber: string, newNumber: string, expectedName?: string): boolean {
    let changed = false;
    const oldId = `colab-${oldNumber}`;
    const target = this.store.collaborators.find(
      c => c.mecanographicNumber === oldNumber || c.id === oldId
    );
    const alreadyNew = this.store.collaborators.find(c => c.mecanographicNumber === newNumber);

    if (target) {
      if (alreadyNew && alreadyNew.id !== target.id) {
        this.store.collaborators = this.store.collaborators.filter(c => c.id !== target.id);
      } else {
        target.mecanographicNumber = newNumber;
        if (target.id === oldId) {
          target.id = `colab-${newNumber}`;
        }
        if (expectedName && target.name !== expectedName) {
          target.name = expectedName;
        }
        target.updatedAt = new Date().toISOString();
      }
      deleteDocument('collaborators', oldId);
      changed = true;
    }

    const newColabId = alreadyNew?.id || target?.id || `colab-${newNumber}`;

    this.store.tasks.forEach(t => {
      if (t.mecanographicNumber === oldNumber || t.collaboratorId === oldId) {
        t.mecanographicNumber = newNumber;
        t.collaboratorId = newColabId;
        if (expectedName) t.collaboratorName = expectedName;
        changed = true;
      }
    });
    this.store.meals.forEach(m => {
      if (m.mecanographicNumber === oldNumber || m.collaboratorId === oldId) {
        m.mecanographicNumber = newNumber;
        m.collaboratorId = newColabId;
        if (expectedName) m.collaboratorName = expectedName;
        changed = true;
      }
    });
    this.store.stocks.forEach(s => {
      if (s.authorNumber === oldNumber) {
        s.authorNumber = newNumber;
        if (expectedName) s.authorName = expectedName;
        changed = true;
      }
    });
    this.store.pdes.forEach(p => {
      if (p.submittedByNumber === oldNumber) {
        p.submittedByNumber = newNumber;
        if (expectedName) p.submittedByName = expectedName;
        changed = true;
      }
      if (p.resolvedByNumber === oldNumber) {
        p.resolvedByNumber = newNumber;
        if (expectedName) p.resolvedByName = expectedName;
        changed = true;
      }
    });
    this.store.notifications.forEach(n => {
      if (n.recipientNumber === oldNumber) {
        n.recipientNumber = newNumber;
        if (expectedName) n.recipientName = expectedName;
        changed = true;
      }
      if (n.senderNumber === oldNumber) {
        n.senderNumber = newNumber;
        if (expectedName) n.senderName = expectedName;
        changed = true;
      }
    });
    (this.store.ipDayRecords || []).forEach(s => {
      if (s.mecanographicNumber === oldNumber) {
        s.mecanographicNumber = newNumber;
        s.id = this.getIpDayRecordId(newNumber, s.date);
        changed = true;
      }
    });

    return changed;
  }

  public addCollaborator(
    mecanographicNumber: string,
    name: string,
    role: Role,
    author: Collaborator,
    options?: {
      contractType?: ContractType;
      vacationShift?: VacationShift;
      restCycleWeek1Index?: number;
      vacationDaysEntitlement?: number;
    }
  ): { success: boolean; error?: string; collaborator?: Collaborator } {
    const numClean = mecanographicNumber.trim();
    if (!numClean) {
      return { success: false, error: 'Número mecanográfico obrigatório.' };
    }
    if (!name.trim()) {
      return { success: false, error: 'Nome do colaborador obrigatório.' };
    }

    const exists = this.store.collaborators.find(c => c.mecanographicNumber === numClean);
    if (exists) {
      return { success: false, error: `Número mecanográfico ${numClean} já se encontra registado (${exists.name}).` };
    }

    // Vínculo e definições de férias de secção aplicam-se apenas a perfis COLABORADOR
    const isStandardCollaborator = role === 'COLABORADOR';

    const resolvedContractType: ContractType | undefined = isStandardCollaborator
      ? options?.contractType === 'EFETIVO' || options?.contractType === 'CONTRATO'
        ? options.contractType
        : 'CONTRATO'
      : undefined;

    const resolvedShift: VacationShift | undefined = isStandardCollaborator
      ? options?.vacationShift === 'MANHA' || options?.vacationShift === 'TARDE'
        ? options.vacationShift
        : resolvedContractType === 'EFETIVO'
        ? 'MANHA'
        : undefined
      : undefined;

    const resolvedCycleIdx: number | undefined = isStandardCollaborator
      ? typeof options?.restCycleWeek1Index === 'number' &&
        Number.isInteger(options.restCycleWeek1Index) &&
        options.restCycleWeek1Index >= 0 &&
        options.restCycleWeek1Index <= 5
        ? options.restCycleWeek1Index
        : resolvedContractType === 'EFETIVO'
        ? 0
        : undefined
      : undefined;

    const resolvedEntitlement: number | undefined = isStandardCollaborator
      ? typeof options?.vacationDaysEntitlement === 'number' &&
        Number.isInteger(options.vacationDaysEntitlement) &&
        options.vacationDaysEntitlement >= MIN_VACATION_ENTITLEMENT &&
        options.vacationDaysEntitlement <= MAX_VACATION_ENTITLEMENT
        ? options.vacationDaysEntitlement
        : resolvedContractType === 'EFETIVO'
        ? DEFAULT_VACATION_ENTITLEMENT
        : undefined
      : undefined;

    const newColab: Collaborator = {
      id: `colab-${numClean}-${Date.now()}`,
      mecanographicNumber: numClean,
      name: name.trim().toUpperCase(),
      role,
      status: 'ATIVO',
      ...(resolvedContractType ? { contractType: resolvedContractType } : {}),
      ...(resolvedShift ? { vacationShift: resolvedShift } : {}),
      ...(resolvedCycleIdx !== undefined ? { restCycleWeek1Index: resolvedCycleIdx } : {}),
      ...(resolvedEntitlement !== undefined ? { vacationDaysEntitlement: resolvedEntitlement } : {}),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    this.store.collaborators.push(newColab);
    this.logAudit(
      author.mecanographicNumber,
      author.name,
      'ADICIONAR_COLABORADOR',
      'Colaborador',
      `Adicionado ${newColab.name} (${newColab.mecanographicNumber}) como ${newColab.role}${resolvedContractType ? ` · ${resolvedContractType}` : ''}`
    );
    this.save();
    syncDocument('collaborators', newColab.id, newColab);
    return { success: true, collaborator: newColab };
  }

  public updateCollaborator(
    id: string,
    updates: {
      mecanographicNumber?: string;
      name?: string;
      role?: Role;
      status?: 'ATIVO' | 'DESATIVADO';
      contractType?: ContractType;
      vacationShift?: VacationShift;
      restCycleWeek1Index?: number;
      vacationDaysEntitlement?: number;
    },
    author: Collaborator
  ): { success: boolean; error?: string; collaborator?: Collaborator } {
    const target = this.store.collaborators.find(c => c.id === id);
    if (!target) {
      return { success: false, error: 'Colaborador não encontrado.' };
    }

    const nextNumber = updates.mecanographicNumber !== undefined
      ? updates.mecanographicNumber.trim()
      : target.mecanographicNumber;
    const nextName = updates.name !== undefined
      ? updates.name.trim().toUpperCase()
      : target.name;
    const nextRole: Role = updates.role !== undefined ? updates.role : target.role;
    const nextStatus = updates.status !== undefined ? updates.status : (target.status === 'DESATIVADO' ? 'DESATIVADO' : 'ATIVO');

    if (!nextNumber) {
      return { success: false, error: 'Número mecanográfico obrigatório.' };
    }
    if (!nextName) {
      return { success: false, error: 'Nome do colaborador obrigatório.' };
    }
    if (
      nextRole !== 'ADMIN' &&
      nextRole !== 'ADMIN_2' &&
      nextRole !== 'COLABORADOR' &&
      nextRole !== 'GESTOR_STOCKS_PDE'
    ) {
      return { success: false, error: 'Perfil inválido.' };
    }
    if (nextStatus !== 'ATIVO' && nextStatus !== 'DESATIVADO') {
      return { success: false, error: 'Estado inválido.' };
    }

    const duplicate = this.store.collaborators.find(
      c => c.id !== target.id && c.mecanographicNumber.trim() === nextNumber
    );
    if (duplicate) {
      return {
        success: false,
        error: `O número mecanográfico ${nextNumber} já está atribuído a ${duplicate.name}.`,
      };
    }

    // Impedir remoção/desativação do último administrador ativo
    if (
      target.role === 'ADMIN' &&
      target.status === 'ATIVO' &&
      (nextRole !== 'ADMIN' || nextStatus !== 'ATIVO')
    ) {
      const otherActiveAdmins = this.store.collaborators.filter(
        c => c.role === 'ADMIN' && c.status === 'ATIVO' && c.id !== target.id
      );
      if (otherActiveAdmins.length === 0) {
        return {
          success: false,
          error: 'Não é permitido remover privilégios ou desativar o último administrador ativo do sistema.',
        };
      }
    }

    const oldNumber = target.mecanographicNumber;
    const oldName = target.name;
    const oldRole = target.role;
    const oldStatus = target.status;

    target.mecanographicNumber = nextNumber;
    target.name = nextName;
    target.role = nextRole;
    target.status = nextStatus;

    if (nextRole === 'COLABORADOR') {
      if (updates.contractType === 'EFETIVO' || updates.contractType === 'CONTRATO') {
        target.contractType = updates.contractType;
        if (updates.contractType === 'EFETIVO') {
          if (!target.vacationShift) target.vacationShift = 'MANHA';
          if (target.restCycleWeek1Index === undefined) target.restCycleWeek1Index = 0;
          if (target.vacationDaysEntitlement === undefined) {
            target.vacationDaysEntitlement = DEFAULT_VACATION_ENTITLEMENT;
          }
        }
      } else if (!target.contractType) {
        target.contractType = 'CONTRATO';
      }
      if (updates.vacationShift === 'MANHA' || updates.vacationShift === 'TARDE') {
        target.vacationShift = updates.vacationShift;
      }
      if (
        typeof updates.restCycleWeek1Index === 'number' &&
        Number.isInteger(updates.restCycleWeek1Index) &&
        updates.restCycleWeek1Index >= 0 &&
        updates.restCycleWeek1Index <= 5
      ) {
        if (target.restCycleWeek1Index !== updates.restCycleWeek1Index) {
          target.restCycleWeek1Index = updates.restCycleWeek1Index;
          (target as any).vacationCycleManualOverride = true;
          delete target.vacationRestDayOverrides2027;
        }
      }
      if (
        typeof updates.vacationDaysEntitlement === 'number' &&
        Number.isInteger(updates.vacationDaysEntitlement) &&
        updates.vacationDaysEntitlement >= MIN_VACATION_ENTITLEMENT &&
        updates.vacationDaysEntitlement <= MAX_VACATION_ENTITLEMENT
      ) {
        target.vacationDaysEntitlement = updates.vacationDaysEntitlement;
      }
    } else {
      // Vínculo não é aplicável a Administrador, Administrador 2 e Gestor Stocks & PDE
      delete target.contractType;
      delete target.vacationShift;
      delete target.restCycleWeek1Index;
      delete target.vacationDaysEntitlement;
      delete target.vacationRestDayOverrides2027;
      delete (target as any).vacationCycleManualOverride;
    }
    target.updatedAt = new Date().toISOString();

    // Propagar alterações de número ou nome pelos registos associados
    if (oldNumber !== nextNumber || oldName !== nextName) {
      this.store.tasks.forEach(t => {
        if (t.collaboratorId === target.id || t.mecanographicNumber === oldNumber) {
          t.mecanographicNumber = nextNumber;
          t.collaboratorName = nextName;
          syncDocument('tasks', t.id, t);
        }
      });

      this.store.meals.forEach(m => {
        if (m.collaboratorId === target.id || m.mecanographicNumber === oldNumber) {
          m.mecanographicNumber = nextNumber;
          m.collaboratorName = nextName;
          syncDocument('meals', m.id, m);
        }
      });

      this.store.stocks.forEach(s => {
        let modified = false;
        if (s.authorNumber === oldNumber) {
          s.authorNumber = nextNumber;
          s.authorName = nextName;
          modified = true;
        }
        if (s.assignedTo === oldName) {
          s.assignedTo = nextName;
          modified = true;
        }
        if (modified) syncDocument('stocks', s.id, s);
      });

      this.store.pdes.forEach(p => {
        let modified = false;
        if (p.submittedByNumber === oldNumber) {
          p.submittedByNumber = nextNumber;
          p.submittedByName = nextName;
          modified = true;
        }
        if (p.resolvedByNumber === oldNumber) {
          p.resolvedByNumber = nextNumber;
          p.resolvedByName = nextName;
          modified = true;
        }
        if (modified) syncDocument('pdes', p.id, p);
      });

      this.store.notifications.forEach(n => {
        let modified = false;
        if (n.recipientNumber === oldNumber) {
          n.recipientNumber = nextNumber;
          n.recipientName = nextName;
          modified = true;
        }
        if (n.senderNumber === oldNumber) {
          n.senderNumber = nextNumber;
          n.senderName = nextName;
          modified = true;
        }
        if (modified) syncDocument('notifications', n.id, n);
      });

      if (oldNumber !== nextNumber) {
        (this.store.ipDayRecords || []).forEach(s => {
          if (s.mecanographicNumber === oldNumber) {
            const oldId = s.id;
            s.mecanographicNumber = nextNumber;
            s.id = this.getIpDayRecordId(nextNumber, s.date);
            s.updatedAt = new Date().toISOString();
            if (oldId !== s.id) deleteDocument('statistics', oldId);
            syncDocument('statistics', s.id, { ...s, docType: 'IP_DAY_RECORD' });
          }
        });
      }
    }

    const changes: string[] = [];
    if (oldNumber !== nextNumber) changes.push(`Nº ${oldNumber} -> ${nextNumber}`);
    if (oldName !== nextName) changes.push(`Nome "${oldName}" -> "${nextName}"`);
    if (oldRole !== nextRole) changes.push(`Perfil ${oldRole} -> ${nextRole}`);
    if (oldStatus !== nextStatus) changes.push(`Estado ${oldStatus} -> ${nextStatus}`);

    this.logAudit(
      author.mecanographicNumber,
      author.name,
      'EDITAR_COLABORADOR',
      'Colaborador',
      `Editado ${nextName} (${nextNumber}): ${changes.length > 0 ? changes.join(', ') : 'sem alterações de campos'}`
    );
    this.save();
    syncDocument('collaborators', target.id, target);
    return { success: true, collaborator: target };
  }

  public deactivateCollaborator(
    id: string,
    author: Collaborator
  ): { success: boolean; error?: string } {
    const target = this.store.collaborators.find(c => c.id === id);
    if (!target) {
      return { success: false, error: 'Colaborador não encontrado.' };
    }

    if (target.role === 'ADMIN' && target.status === 'ATIVO') {
      const activeAdmins = this.store.collaborators.filter(
        c => c.role === 'ADMIN' && c.status === 'ATIVO' && c.id !== target.id
      );
      if (activeAdmins.length === 0) {
        return { success: false, error: 'Não é permitido desativar o último administrador ativo do sistema.' };
      }
    }

    target.status = 'DESATIVADO';
    target.updatedAt = new Date().toISOString();
    this.logAudit(author.mecanographicNumber, author.name, 'DESATIVAR_COLABORADOR', 'Colaborador', `Desativado ${target.name} (${target.mecanographicNumber})`);
    this.save();
    syncDocument('collaborators', target.id, target);
    return { success: true };
  }

  public deleteCollaborator(
    id: string,
    author: Collaborator
  ): { success: boolean; error?: string } {
    const target = this.store.collaborators.find(c => c.id === id);
    if (!target) {
      return { success: false, error: 'Colaborador não encontrado.' };
    }

    if (target.role === 'ADMIN' && target.status === 'ATIVO') {
      const activeAdmins = this.store.collaborators.filter(
        c => c.role === 'ADMIN' && c.status === 'ATIVO' && c.id !== target.id
      );
      if (activeAdmins.length === 0) {
        return { success: false, error: 'Não é permitido apagar o último administrador ativo do sistema.' };
      }
    }

    this.store.collaborators = this.store.collaborators.filter(c => c.id !== id);
    this.logAudit(author.mecanographicNumber, author.name, 'APAGAR_COLABORADOR', 'Colaborador', `Apagado colaborador ${target.name} (${target.mecanographicNumber})`);
    this.save();
    deleteDocument('collaborators', id);
    return { success: true };
  }

  public saveDirect(): void {
    this.save();
  }

  public updateCollaboratorRole(
    id: string,
    newRole: Role,
    author: Collaborator
  ): { success: boolean; error?: string } {
    const target = this.store.collaborators.find(c => c.id === id);
    if (!target) return { success: false, error: 'Colaborador não encontrado.' };

    if (target.role === 'ADMIN' && newRole !== 'ADMIN') {
      const activeAdmins = this.store.collaborators.filter(
        c => c.role === 'ADMIN' && c.status === 'ATIVO' && c.id !== target.id
      );
      if (activeAdmins.length === 0) {
        return { success: false, error: 'Não é permitido retirar privilégios ao último administrador ativo.' };
      }
    }

    target.role = newRole;
    if (newRole === 'COLABORADOR') {
      if (!target.contractType) {
        const def = findDefaultVacationProfile(target);
        target.contractType = def?.contractType || 'CONTRATO';
      }
    } else {
      delete target.contractType;
      delete target.vacationShift;
      delete target.restCycleWeek1Index;
      delete target.vacationDaysEntitlement;
      delete target.vacationRestDayOverrides2027;
      delete (target as any).vacationCycleManualOverride;
    }
    target.updatedAt = new Date().toISOString();
    this.logAudit(author.mecanographicNumber, author.name, 'ALTERAR_PERFIL', 'Colaborador', `Perfil de ${target.name} (${target.mecanographicNumber}) alterado para ${newRole}`);
    this.save();
    syncDocument('collaborators', target.id, target);
    return { success: true };
  }

  public registerSuccessfulLogin(mecanographicNumber: string) {
    const target = this.store.collaborators.find(c => c.mecanographicNumber === mecanographicNumber);
    if (!target) return;
    const prevMs = target.lastLoginAt ? Date.parse(target.lastLoginAt) : 0;
    const nowMs = Date.now();
    target.lastLoginAt = new Date(nowMs).toISOString();
    this.save();
    // Evitar gravações repetidas no Firestore quando o mesmo utilizador entra várias vezes seguidas
    if (!Number.isFinite(prevMs) || nowMs - prevMs > 30 * 60 * 1000) {
      void this.persistToFirestore('collaborators', target.id, target);
    }
  }

  private isExcludedFromTasks(mecanographicNumber: string): boolean {
    if (mecanographicNumber === '56359') return true;
    if (this.isRemovedCollaborator(mecanographicNumber)) return true;
    const colab = this.store.collaborators.find(c => c.mecanographicNumber === mecanographicNumber);
    return Boolean(
      colab && (colab.role === 'ADMIN' || colab.role === 'ADMIN_2' || colab.role === 'GESTOR_STOCKS_PDE')
    );
  }

  // --- Tarefas diárias ---
  public getTasks(filter: { date?: string; collaboratorId?: string; mecanographicNumber?: string }): DailyTask[] {
    this.maybeExpireUnmarkedTasks();
    return this.store.tasks.filter(t => {
      // Ignorar tarefas de administradores e gestores de stocks & pde
      if (this.isExcludedFromTasks(t.mecanographicNumber)) return false;
      if (filter.date && t.date !== filter.date) return false;
      if (filter.collaboratorId && t.collaboratorId !== filter.collaboratorId) return false;
      if (filter.mecanographicNumber && t.mecanographicNumber !== filter.mecanographicNumber) return false;
      return true;
    });
  }

  public async addAdditionalTask(
    collaboratorNumber: string,
    date: string,
    description: string,
    time: string | undefined,
    author: Collaborator
  ): Promise<{ success: boolean; error?: string; task?: DailyTask }> {
    const colab = this.getCollaboratorByNumber(collaboratorNumber);
    if (!colab) return { success: false, error: 'Colaborador não encontrado.' };
    if (colab.role === 'ADMIN' || colab.role === 'ADMIN_2' || colab.role === 'GESTOR_STOCKS_PDE') {
      return {
        success: false,
        error: 'Não é permitido atribuir tarefas a perfis de Administrador, Administrador 2 ou Gestor Stocks & PDE.',
      };
    }
    if (!description.trim()) return { success: false, error: 'Descrição da tarefa obrigatória.' };
    if (!date) return { success: false, error: 'Data obrigatória.' };
    if (author.role !== 'ADMIN' && isTaskStatusLockedForCollaborator(date)) {
      return {
        success: false,
        error: 'O prazo para atribuir ou alterar tarefas deste dia terminou às 02:00 do dia seguinte. Apenas o Administrador pode efetuar correções.',
      };
    }

    const now = new Date().toISOString();
    const newTask: DailyTask = {
      id: `task-add-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
      collaboratorId: colab.id,
      mecanographicNumber: colab.mecanographicNumber,
      collaboratorName: colab.name,
      date,
      description: description.trim(),
      type: 'ADICIONAL',
      source: 'ADMINISTRADOR',
      time: time?.trim() || undefined,
      status: 'POR_ASSINALAR',
      updatedAt: now,
      history: [],
    };

    this.store.tasks.push(newTask);
    const updatedIpRecord = this.snapshotLiveDayForIp(colab.mecanographicNumber, date, {
      forceIfRecordExists: true,
    });
    this.logAudit(
      author.mecanographicNumber,
      author.name,
      'CRIAR_TAREFA_ADICIONAL',
      'Tarefa',
      `Atribuída a ${colab.name} em ${date}: ${description}`
    );

    const syncOps: Promise<any>[] = [this.persistToFirestore('tasks', newTask.id, newTask)];
    if (updatedIpRecord) {
      syncOps.push(
        this.persistToFirestore('statistics', updatedIpRecord.id, {
          ...updatedIpRecord,
          docType: 'IP_DAY_RECORD',
        })
      );
    }

    // Criar notificação na app para o colaborador destinatário (quando atribuída por admin/outro colaborador)
    if (author.mecanographicNumber !== colab.mecanographicNumber) {
      const notification: InAppNotification = {
        id: `notif-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
        recipientNumber: colab.mecanographicNumber,
        recipientName: colab.name,
        senderNumber: author.mecanographicNumber,
        senderName: author.name,
        category: 'TAREFA',
        title: 'Nova Tarefa Atribuída',
        message: `${author.name} atribuiu-lhe uma nova tarefa para ${date}: "${description.trim()}"${time ? ` às ${time}` : ''}.`,
        taskId: newTask.id,
        date,
        createdAt: now,
        read: false,
      };
      this.store.notifications.push(notification);
      this.save();
      syncOps.push(this.persistToFirestore('notifications', notification.id, notification));
    }

    await this.waitBrieflyForFirestore(Promise.all(syncOps));
    return { success: true, task: newTask };
  }

  public async updateTaskStatus(
    taskId: string,
    status: TaskStatus,
    observation: string | undefined,
    user: Collaborator
  ): Promise<{ success: boolean; error?: string; task?: DailyTask }> {
    const task = this.store.tasks.find(t => t.id === taskId);
    if (!task) return { success: false, error: 'Tarefa não encontrada.' };

    const isAdmin = user.role === 'ADMIN';
    const canManageTasks = isAdmin || user.role === 'ADMIN_2';
    if (!canManageTasks && task.mecanographicNumber !== user.mecanographicNumber) {
      return { success: false, error: 'Sem permissão para alterar tarefas de outro colaborador.' };
    }

    if (!canManageTasks && task.type === 'PRINCIPAL') {
      return {
        success: false,
        error:
          'A tarefa principal é assinalada automaticamente assim que acede à aplicação no seu dia de trabalho (Manhã após as 04:00 · Tarde após as 14:00).',
      };
    }

    if (!canManageTasks && isAutoManagedGestorDataRTask(task.description)) {
      return {
        success: false,
        error:
          'Esta tarefa é preenchida automaticamente através da app Gestor de Data R e não pode ser marcada por colaboradores.',
      };
    }

    if (!isAdmin && isTaskStatusLockedForCollaborator(task.date)) {
      return {
        success: false,
        error: 'O prazo para alterar o estado das tarefas deste dia terminou às 02:00 do dia seguinte. Apenas o Administrador pode efetuar correções.',
      };
    }

    const nextObservation = observation?.trim() || undefined;
    // Evitar gravações redundantes no Firestore quando não há mudança real
    if (
      task.status === status &&
      (task.observation || undefined) === nextObservation &&
      !task.autoNotDoneAfterDeadline
    ) {
      return { success: true, task };
    }

    const previousStatus = task.status;
    const answeredAt = new Date().toISOString();

    if (!Array.isArray(task.history)) task.history = [];
    task.history.push({
      status: previousStatus,
      observation: task.observation,
      answeredAt: task.answeredAt || answeredAt,
      answeredBy: task.answeredBy || user.name,
    });

    task.status = status;
    task.autoNotDoneAfterDeadline = undefined;
    task.observation = nextObservation;
    task.answeredAt = answeredAt;
    task.answeredBy = user.name;
    task.updatedAt = answeredAt;

    const updatedIpRecord = this.snapshotLiveDayForIp(task.mecanographicNumber, task.date, {
      forceIfRecordExists: true,
    });

    this.logAudit(
      user.mecanographicNumber,
      user.name,
      'ASSINALAR_TAREFA',
      'Tarefa',
      `Tarefa "${task.description}" (${task.collaboratorName} · ${task.mecanographicNumber} · ${task.date}) alterada para ${status}`
    );
    const syncOps: Promise<any>[] = [this.persistToFirestore('tasks', task.id, task)];
    if (updatedIpRecord) {
      syncOps.push(
        this.persistToFirestore('statistics', updatedIpRecord.id, {
          ...updatedIpRecord,
          docType: 'IP_DAY_RECORD',
        })
      );
    }
    await this.waitBrieflyForFirestore(Promise.all(syncOps));
    return { success: true, task };
  }

  public async updateTaskDetails(
    taskId: string,
    data: { description?: string; time?: string },
    user: Collaborator
  ): Promise<{ success: boolean; error?: string; task?: DailyTask }> {
    const task = this.store.tasks.find(t => t.id === taskId);
    if (!task) return { success: false, error: 'Tarefa não encontrada.' };

    if (user.role !== 'ADMIN' && user.role !== 'ADMIN_2') {
      return { success: false, error: 'Apenas administradores podem editar tarefas.' };
    }

    if (user.role !== 'ADMIN' && isTaskStatusLockedForCollaborator(task.date)) {
      return {
        success: false,
        error: 'O prazo para alterar tarefas deste dia terminou às 02:00 do dia seguinte. Apenas o Administrador pode efetuar correções.',
      };
    }

    if (data.description !== undefined && data.description.trim()) {
      task.description = data.description.trim();
    }
    if (data.time !== undefined) {
      task.time = data.time.trim() || undefined;
    }
    task.updatedAt = new Date().toISOString();

    const updatedIpRecord = this.snapshotLiveDayForIp(task.mecanographicNumber, task.date, {
      forceIfRecordExists: true,
    });

    this.logAudit(user.mecanographicNumber, user.name, 'EDITAR_TAREFA', 'Tarefa', `Tarefa "${task.id}" editada: ${task.description}`);
    const syncOps: Promise<any>[] = [this.persistToFirestore('tasks', task.id, task)];
    if (updatedIpRecord) {
      syncOps.push(
        this.persistToFirestore('statistics', updatedIpRecord.id, {
          ...updatedIpRecord,
          docType: 'IP_DAY_RECORD',
        })
      );
    }
    await this.waitBrieflyForFirestore(Promise.all(syncOps));
    return { success: true, task };
  }

  public async deleteTask(
    taskId: string,
    user: Collaborator
  ): Promise<{ success: boolean; error?: string }> {
    const index = this.store.tasks.findIndex(t => t.id === taskId);
    if (index === -1) return { success: false, error: 'Tarefa não encontrada.' };
    const task = this.store.tasks[index];

    if (user.role !== 'ADMIN' && user.role !== 'ADMIN_2') {
      return { success: false, error: 'Apenas administradores podem remover tarefas.' };
    }

    if (user.role !== 'ADMIN' && isTaskStatusLockedForCollaborator(task.date)) {
      return {
        success: false,
        error: 'O prazo para alterar tarefas deste dia terminou às 02:00 do dia seguinte. Apenas o Administrador pode efetuar correções.',
      };
    }

    this.store.tasks.splice(index, 1);
    const recChange = this.removeTaskFromIpRecord(task);
    this.logAudit(user.mecanographicNumber, user.name, 'ELIMINAR_TAREFA', 'Tarefa', `Tarefa "${task.description}" de ${task.collaboratorName} removida.`);
    const syncOps: Promise<any>[] = [this.removeFromFirestore('tasks', taskId)];
    if (recChange.updatedRecord) {
      syncOps.push(
        this.persistToFirestore('statistics', recChange.updatedRecord.id, {
          ...recChange.updatedRecord,
          docType: 'IP_DAY_RECORD',
        })
      );
    } else if (recChange.deletedRecordId) {
      syncOps.push(this.removeFromFirestore('statistics', recChange.deletedRecordId));
    }
    await this.waitBrieflyForFirestore(Promise.all(syncOps));
    return { success: true };
  }

  // --- Horários de Refeição ---
  public getMealSchedule(date: string, mecanographicNumber: string): MealSchedule | undefined {
    return this.store.meals.find(m => m.date === date && m.mecanographicNumber === mecanographicNumber);
  }

  public getAllMealsForDate(date: string): MealSchedule[] {
    return this.store.meals.filter(m => m.date === date);
  }

  // --- Situação Diária do Colaborador (Trabalho, Folga, Férias, Ausência) ---
  public getShiftStatus(date: string, mecanographicNumber: string): ShiftStatusInfo {
    const colab = this.store.collaborators.find(c => c.mecanographicNumber === mecanographicNumber);
    const colabName = colab ? colab.name : 'Colaborador';

    const tasks = this.store.tasks.filter(t => t.date === date && t.mecanographicNumber === mecanographicNumber);
    const meal = this.store.meals.find(m => m.date === date && m.mecanographicNumber === mecanographicNumber);

    if (tasks.length > 0) {
      return {
        date,
        collaboratorNumber: mecanographicNumber,
        collaboratorName: colabName,
        shiftStatus: 'TRABALHO',
        label: 'Em Turno',
        description: 'Colaborador com turno e tarefas escaladas na secção.',
        mealTime: meal?.time,
        tasksCount: tasks.length,
      };
    }

    // Consultar primeiro importações publicadas dinâmicas (para qualquer semana importada via Excel)
    let dynamicStatus: string | undefined;
    for (const imp of this.store.imports || []) {
      if (imp.status !== 'PUBLICADO' || !imp.rows) continue;
      const matchRow = imp.rows.find(
        (r: any) => r.date === date && r.mecanographicNumber === mecanographicNumber && r.description?.startsWith('Situação:')
      );
      if (matchRow) {
        if (matchRow.description.includes('FÉRIAS')) dynamicStatus = 'FÉRIAS';
        else if (matchRow.description.includes('FOLGA')) dynamicStatus = 'FOLGA';
        else dynamicStatus = 'AUSÊNCIA';
        break;
      }
    }

    const rawStatus = dynamicStatus;

    if (rawStatus === 'FÉRIAS') {
      return {
        date,
        collaboratorNumber: mecanographicNumber,
        collaboratorName: colabName,
        shiftStatus: 'FÉRIAS',
        label: 'Férias',
        description: 'Colaborador em período de férias programado no plano da secção.',
        tasksCount: 0,
      };
    }

    if (rawStatus === 'FOLGA') {
      return {
        date,
        collaboratorNumber: mecanographicNumber,
        collaboratorName: colabName,
        shiftStatus: 'FOLGA',
        label: 'Folga',
        description: 'Dia de descanso semanal (folga) programado no plano de tarefas da secção.',
        tasksCount: 0,
      };
    }

    return {
      date,
      collaboratorNumber: mecanographicNumber,
      collaboratorName: colabName,
      shiftStatus: 'AUSÊNCIA',
      label: 'Ausência',
      description: 'Sem turno escalado nesta data (ausência programada / não escalado).',
      tasksCount: 0,
    };
  }

  public getAllShiftsForDate(date: string): ShiftStatusInfo[] {
    const workers = this.store.collaborators.filter(
      c => c.status === 'ATIVO' && c.role !== 'ADMIN' && c.role !== 'ADMIN_2' && c.role !== 'GESTOR_STOCKS_PDE'
    );
    return workers.map(w => this.getShiftStatus(date, w.mecanographicNumber));
  }

  // --- Catálogo de Artigos ---
  public getArticles(activeOnly = true): Article[] {
    if (activeOnly) return this.store.articles.filter(a => a.active);
    return this.store.articles;
  }

  public getArticleById(id: string): Article | undefined {
    return this.store.articles.find(a => a.id === id);
  }

  public getArticleBySku(sku: string): Article | undefined {
    return this.store.articles.find(a => a.sku.trim() === sku.trim());
  }

  public addArticle(
    sku: string,
    description: string,
    unit: string,
    barcode: string | undefined,
    category: string,
    author: Collaborator
  ): { success: boolean; error?: string; article?: Article } {
    const skuClean = sku.trim();
    if (!skuClean) return { success: false, error: 'Código/SKU obrigatório.' };
    if (!description.trim()) return { success: false, error: 'Descrição obrigatória.' };

    const exists = this.store.articles.find(a => a.sku.toLowerCase() === skuClean.toLowerCase());
    if (exists) {
      return { success: false, error: `Já existe um artigo com o código ${skuClean} (${exists.description}).` };
    }

    const newArticle: Article = {
      id: `art-${skuClean}`,
      sku: skuClean,
      description: description.trim().toUpperCase(),
      unit: unit.trim().toUpperCase() || 'KG',
      barcode: barcode?.trim() || undefined,
      category: category.trim() || 'Geral',
      active: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    this.store.articles.push(newArticle);
    this.logAudit(author.mecanographicNumber, author.name, 'ADICIONAR_ARTIGO', 'Catálogo', `Artigo adicionado: [${skuClean}] ${newArticle.description}`);
    this.save();
    syncDocument('articles', newArticle.id, newArticle);
    return { success: true, article: newArticle };
  }

  public updateArticle(
    id: string,
    data: { description?: string; unit?: string; barcode?: string; category?: string; active?: boolean },
    author: Collaborator
  ): { success: boolean; error?: string; article?: Article } {
    const article = this.store.articles.find(a => a.id === id);
    if (!article) return { success: false, error: 'Artigo não encontrado.' };

    if (data.description) article.description = data.description.trim().toUpperCase();
    if (data.unit) article.unit = data.unit.trim().toUpperCase();
    if (data.barcode !== undefined) article.barcode = data.barcode.trim() || undefined;
    if (data.category) article.category = data.category.trim();
    if (data.active !== undefined) article.active = data.active;
    article.updatedAt = new Date().toISOString();

    this.logAudit(author.mecanographicNumber, author.name, 'ATUALIZAR_ARTIGO', 'Catálogo', `Artigo atualizado: [${article.sku}] ${article.description}`);
    this.save();
    syncDocument('articles', article.id, article);
    return { success: true, article };
  }

  // --- Stocks (Excessos e Roturas) ---
  public getStocks(filter?: { date?: string; type?: string; status?: string; articleQuery?: string }): StockRecord[] {
    let list = [...this.store.stocks];
    if (filter?.date) {
      list = list.filter(s => s.treatmentDate === filter.date || s.registrationDate === filter.date);
    }
    if (filter?.type) {
      list = list.filter(s => s.type === filter.type);
    }
    if (filter?.status) {
      list = list.filter(s => s.status === filter.status);
    }
    if (filter?.articleQuery) {
      const q = filter.articleQuery.toLowerCase().trim();
      list = list.filter(s => s.articleDescription.toLowerCase().includes(q) || s.articleSku.includes(q));
    }
    return list;
  }

  public getStockById(id: string): StockRecord | undefined {
    return this.store.stocks.find(s => s.id === id);
  }

  private findRecentStockCooldownConflict(
    articleId: string,
    articleSku: string,
    referenceDate: string,
    excludeRecordId?: string
  ): { conflict: StockRecord; unlockDate: string } | null {
    const parseUtcMs = (d: string): number | null => {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((d || '').trim());
      if (!m) return null;
      return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    };

    const refMs = parseUtcMs(referenceDate);
    if (refMs === null) return null;

    const TWO_DAYS_MS = 2 * 86_400_000;
    let latestConflict: StockRecord | null = null;
    let latestConflictMs = -Infinity;

    for (const s of this.store.stocks) {
      if (excludeRecordId && s.id === excludeRecordId) continue;
      if (s.articleId !== articleId && s.articleSku !== articleSku) continue;
      if (s.type !== 'EXCESSO' && s.type !== 'ROTURA') continue;

      const existingDate = s.registrationDate || (s.createdAt ? s.createdAt.slice(0, 10) : '');
      const existingMs = parseUtcMs(existingDate);
      if (existingMs === null) continue;

      if (Math.abs(refMs - existingMs) < TWO_DAYS_MS && existingMs > latestConflictMs) {
        latestConflict = s;
        latestConflictMs = existingMs;
      }
    }

    if (!latestConflict) return null;

    const unlockDate = new Date(latestConflictMs + TWO_DAYS_MS).toISOString().slice(0, 10);
    return { conflict: latestConflict, unlockDate };
  }

  private formatIsoDatePt(isoDate: string): string {
    const parts = (isoDate || '').split('-');
    return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : isoDate;
  }

  public async createStockRecord(
    payload: {
      articleId: string;
      type: 'EXCESSO' | 'ROTURA';
      registrationDate: string;
      boxes?: number;
      dateType?: "R's" | "Validade";
      stockDate?: string;
      excessAction?: StockExcessAction;
      lot?: string;
      observation?: string;
      needsReview?: boolean;
    },
    author: Collaborator
  ): Promise<{ success: boolean; error?: string; record?: StockRecord; warning?: string }> {
    if (author.role === 'GESTOR_STOCKS_PDE') {
      return {
        success: false,
        error: 'O perfil de Gestor de Stocks & PDE não tem permissão para criar novos registos de stock.',
      };
    }

    const article = this.getArticleById(payload.articleId);
    if (!article) {
      return { success: false, error: 'Artigo não encontrado no catálogo.' };
    }
    if (!article.active) {
      return { success: false, error: 'O artigo selecionado está inativo no catálogo.' };
    }
    if (!payload.registrationDate) {
      return { success: false, error: 'Data de registo operacional obrigatória.' };
    }

    let warning: string | undefined;
    let resolvedExcessAction: StockExcessAction | undefined = undefined;

    if (payload.type === 'EXCESSO') {
      if (payload.boxes === undefined || payload.boxes === null || !Number.isInteger(payload.boxes) || payload.boxes <= 0) {
        return { success: false, error: 'Quantidade em caixas deve ser um número inteiro superior a zero.' };
      }
      if (!payload.dateType || (payload.dateType !== "R's" && payload.dateType !== 'Validade')) {
        return { success: false, error: 'Tipo de data obrigatório: selecione "R\'s" ou "Validade".' };
      }
      if (!payload.stockDate) {
        return { success: false, error: `Data de ${payload.dateType} é obrigatória.` };
      }
      if (
        payload.excessAction !== undefined &&
        payload.excessAction !== 'REVISAO_PARAMETROS' &&
        payload.excessAction !== 'PEDIDO_ACAO'
      ) {
        return {
          success: false,
          error: 'Opção inválida. Selecione "Revisão de Parâmetros" ou "Pedido de Ação".',
        };
      }
      resolvedExcessAction = payload.excessAction || 'REVISAO_PARAMETROS';
    }

    // Regra de bloqueio de 2 dias por artigo (EXCESSO e ROTURA/REVISÃO) desde a última abertura,
    // exceto quando o novo registo é Excesso de Stock com Opção de Seguimento "Pedido de Ação".
    const isPedidoAcaoException =
      payload.type === 'EXCESSO' && resolvedExcessAction === 'PEDIDO_ACAO';
    if (!isPedidoAcaoException) {
      const cooldown = this.findRecentStockCooldownConflict(
        article.id,
        article.sku,
        payload.registrationDate
      );
      if (cooldown) {
        const conflictTypeLabel =
          cooldown.conflict.type === 'EXCESSO' ? 'Excesso de Stock' : 'Rotura/Revisão';
        const conflictDatePt = this.formatIsoDatePt(
          cooldown.conflict.registrationDate || cooldown.conflict.createdAt.slice(0, 10)
        );
        const unlockDatePt = this.formatIsoDatePt(cooldown.unlockDate);
        return {
          success: false,
          error: `Já existe um processo de ${conflictTypeLabel} aberto para este artigo em ${conflictDatePt}. Não é possível abrir novo processo durante 2 dias (disponível a partir de ${unlockDatePt}), exceto Excesso de Stock com Opção de Seguimento "Pedido de Ação".`,
        };
      }
    }

    if (payload.type === 'EXCESSO') {
      const existing = this.store.stocks.find(
        s =>
          s.articleId === payload.articleId &&
          s.type === 'EXCESSO' &&
          s.registrationDate === payload.registrationDate &&
          s.dateType === payload.dateType &&
          s.stockDate === payload.stockDate
      );
      if (existing) {
        warning = 'Já existe um registo deste artigo para a mesma data/validade. O novo registo foi gravado com contexto independente.';
      }
    }

    const excessActionLabel =
      resolvedExcessAction === 'PEDIDO_ACAO' ? 'Pedido de Ação' : 'Revisão de Parâmetros';

    const now = new Date().toISOString();
    const newRecord: StockRecord = {
      id: `stk-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
      articleId: article.id,
      articleSku: article.sku,
      articleDescription: article.description,
      type: payload.type,
      registrationDate: payload.registrationDate,
      treatmentDate: payload.registrationDate,
      status: 'POR_TRATAR',
      authorId: author.id,
      authorNumber: author.mecanographicNumber,
      authorName: author.name,
      createdAt: now,
      updatedAt: now,
      boxes: payload.type === 'EXCESSO' ? payload.boxes : undefined,
      dateType: payload.type === 'EXCESSO' ? payload.dateType : undefined,
      stockDate: payload.type === 'EXCESSO' ? payload.stockDate : undefined,
      excessAction: payload.type === 'EXCESSO' ? resolvedExcessAction : undefined,
      needsReview: payload.type === 'ROTURA' ? true : undefined,
      observation: payload.observation?.trim() || undefined,
      history: [
        {
          timestamp: now,
          authorName: author.name,
          action: 'CRIAÇÃO',
          details: `Registo criado por ${author.name}: ${payload.type === 'EXCESSO' ? `${payload.boxes} cx, ${payload.dateType} ${payload.stockDate}, ${excessActionLabel}` : 'Revisão de parâmetros requerida'}`,
        },
      ],
    };

    this.store.stocks.push(newRecord);
    this.logAudit(
      author.mecanographicNumber,
      author.name,
      'CRIAR_STOCK',
      'Stock',
      `Registo de ${newRecord.type} para [${newRecord.articleSku}] ${newRecord.articleDescription}${payload.type === 'EXCESSO' ? ` (${excessActionLabel})` : ''}`
    );

    // Notificar Administradores (Admin / Admin 2) e Gestores de Stocks & PDE sobre o novo registo de stock
    const recipients = this.store.collaborators.filter(
      c =>
        c.status === 'ATIVO' &&
        (c.role === 'ADMIN' || c.role === 'ADMIN_2' || c.role === 'GESTOR_STOCKS_PDE') &&
        c.mecanographicNumber !== author.mecanographicNumber
    );
    const createdNotifications: InAppNotification[] = [];
    for (const recipient of recipients) {
      const notif: InAppNotification = {
        id: `notif-stk-${Date.now()}-${Math.random().toString(36).substr(2, 5)}-${recipient.mecanographicNumber}`,
        recipientNumber: recipient.mecanographicNumber,
        recipientName: recipient.name,
        senderNumber: author.mecanographicNumber,
        senderName: author.name,
        category: 'STOCK',
        title: newRecord.type === 'EXCESSO' ? 'Novo Registo de Excesso (Stock)' : 'Novo Registo de Rotura (Stock)',
        message: `${author.name} registou [${newRecord.articleSku}] ${newRecord.articleDescription}${newRecord.boxes ? ` (${newRecord.boxes} cx · ${excessActionLabel})` : ''} em ${newRecord.registrationDate}.`,
        stockId: newRecord.id,
        date: newRecord.registrationDate,
        createdAt: now,
        read: false,
      };
      this.store.notifications.push(notif);
      createdNotifications.push(notif);
    }

    this.save();
    await this.waitBrieflyForFirestore(
      Promise.all([
        this.persistToFirestore('stocks', newRecord.id, newRecord),
        this.persistBatchToFirestore('notifications', createdNotifications),
      ])
    );
    return { success: true, record: newRecord, warning };
  }

  public async updateStockRecord(
    id: string,
    payload: {
      treatmentDate?: string;
      status?: StockStatus;
      assignedTo?: string;
      resolutionNote?: string;
      boxes?: number;
      dateType?: "R's" | "Validade";
      stockDate?: string;
      excessAction?: StockExcessAction;
      lot?: string;
      observation?: string;
    },
    user: Collaborator
  ): Promise<{ success: boolean; error?: string; record?: StockRecord }> {
    const record = this.store.stocks.find(s => s.id === id);
    if (!record) return { success: false, error: 'Registo de stock não encontrado.' };

    const isOwner = record.authorNumber === user.mecanographicNumber;
    const canManage =
      user.role === 'ADMIN' || user.role === 'ADMIN_2' || user.role === 'GESTOR_STOCKS_PDE';

    if (!isOwner && !canManage) {
      return { success: false, error: 'Apenas tem permissão para editar os seus próprios registos de stock.' };
    }

    if (payload.status !== undefined && !['POR_TRATAR', 'TRATADO', 'NAO_CONSIDERADO'].includes(payload.status)) {
      return { success: false, error: 'Estado operacional inválido. Utilize Por tratar, Tratado ou Não considerado.' };
    }

    let validatedAssignedTo: string | undefined;
    if (payload.assignedTo !== undefined && payload.assignedTo.trim() !== '') {
      const candidate = payload.assignedTo.trim();
      const matchedManager = this.store.collaborators.find(
        c =>
          c.status === 'ATIVO' &&
          (c.role === 'ADMIN' || c.role === 'ADMIN_2' || c.role === 'GESTOR_STOCKS_PDE') &&
          (c.name.toLowerCase() === candidate.toLowerCase() || c.mecanographicNumber === candidate)
      );
      if (!matchedManager) {
        return {
          success: false,
          error: 'O responsável atribuído tem de ser um Administrador, Administrador 2 ou Gestor de Stocks & PDE ativo.',
        };
      }
      validatedAssignedTo = matchedManager.name;
    }

    if (payload.excessAction !== undefined && record.type === 'EXCESSO') {
      if (payload.excessAction !== 'REVISAO_PARAMETROS' && payload.excessAction !== 'PEDIDO_ACAO') {
        return {
          success: false,
          error: 'Opção inválida. Selecione "Revisão de Parâmetros" ou "Pedido de Ação".',
        };
      }
    }

    const now = new Date().toISOString();
    const todayLisbon = getLisbonDateTimeParts().dateStr;
    const changes: string[] = [];

    if (payload.status && payload.status !== record.status) {
      changes.push(`Estado: ${record.status} -> ${payload.status}`);
      record.status = payload.status;
      if (payload.status === 'TRATADO' || payload.status === 'NAO_CONSIDERADO') {
        record.resolvedAt = now;
        record.resolvedBy = user.name;
        if (record.treatmentDate !== todayLisbon) {
          changes.push(`Data de tratamento: ${record.treatmentDate} -> ${todayLisbon}`);
          record.treatmentDate = todayLisbon;
        }
      } else {
        record.resolvedAt = undefined;
        record.resolvedBy = undefined;
        if (record.treatmentDate !== record.registrationDate) {
          changes.push(`Data de tratamento: ${record.treatmentDate} -> ${record.registrationDate}`);
          record.treatmentDate = record.registrationDate;
        }
      }
    }

    if (payload.assignedTo !== undefined) {
      const nextAssigned = validatedAssignedTo || undefined;
      changes.push(`Responsável: ${nextAssigned || 'Nenhum'}`);
      record.assignedTo = nextAssigned;
    }

    if (payload.resolutionNote !== undefined) {
      changes.push(`Nota: ${payload.resolutionNote}`);
      record.resolutionNote = payload.resolutionNote?.trim() || undefined;
    }

    if (payload.boxes !== undefined && record.type === 'EXCESSO') {
      if (!Number.isInteger(payload.boxes) || payload.boxes <= 0) {
        return { success: false, error: 'Quantidade em caixas deve ser inteira e superior a zero.' };
      }
      changes.push(`Caixas: ${record.boxes} -> ${payload.boxes}`);
      record.boxes = payload.boxes;
    }

    if (payload.dateType !== undefined && record.type === 'EXCESSO') {
      changes.push(`Tipo de data: ${record.dateType} -> ${payload.dateType}`);
      record.dateType = payload.dateType;
    }

    if (payload.stockDate !== undefined && record.type === 'EXCESSO') {
      changes.push(`Data: ${record.stockDate} -> ${payload.stockDate}`);
      record.stockDate = payload.stockDate;
    }

    if (payload.excessAction !== undefined && record.type === 'EXCESSO') {
      if (payload.excessAction !== 'REVISAO_PARAMETROS' && payload.excessAction !== 'PEDIDO_ACAO') {
        return {
          success: false,
          error: 'Opção inválida. Selecione "Revisão de Parâmetros" ou "Pedido de Ação".',
        };
      }
      if (payload.excessAction !== record.excessAction) {
        const formatAction = (a?: StockExcessAction) =>
          a === 'PEDIDO_ACAO' ? 'Pedido de Ação' : a === 'REVISAO_PARAMETROS' ? 'Revisão de Parâmetros' : '—';
        changes.push(`Ação: ${formatAction(record.excessAction)} -> ${formatAction(payload.excessAction)}`);
        record.excessAction = payload.excessAction;
      }
    }

    if (payload.lot !== undefined) {
      record.lot = payload.lot?.trim() || undefined;
    }

    if (payload.observation !== undefined) {
      record.observation = payload.observation?.trim() || undefined;
    }

    record.updatedAt = now;
    if (!Array.isArray(record.history)) record.history = [];
    record.history.push({
      timestamp: now,
      authorName: user.name,
      action: 'ATUALIZAÇÃO',
      details: changes.join('; ') || 'Registo atualizado',
    });

    this.logAudit(
      user.mecanographicNumber,
      user.name,
      'ATUALIZAR_STOCK',
      'Stock',
      `Atualizado registo [${record.articleSku}]: ${changes.join('; ')}`
    );
    await this.waitBrieflyForFirestore(this.persistToFirestore('stocks', record.id, record));
    return { success: true, record };
  }

  // --- Relatório Diário e Periódico ---
  public getDailyReport(
    date: string,
    filters?: {
      articleQuery?: string;
      type?: string;
      status?: string;
      period?: ReportPeriod;
      reportScope?: ReportScope;
    }
  ): DailyReportSummary {
    const q = filters?.articleQuery?.toLowerCase().trim();
    const typeFilter = filters?.type;
    const statusFilter = filters?.status;
    const period: ReportPeriod = filters?.period || 'DIA';
    const reportScope: ReportScope = filters?.reportScope || 'TODOS';

    // Determinar filtragem temporal e etiqueta legível
    let matchPrefix = date;
    let periodLabel = date;
    let periodWeekRange: { weekStart: string; weekEnd: string; weekLabel: string } | null = null;

    if (period === 'SEMANA') {
      const baseDay = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : getLisbonDateTimeParts().dateStr;
      const refYear = Number(baseDay.slice(0, 4)) || getLisbonDateTimeParts().year;
      periodWeekRange = getWeekBoundsFromDate(baseDay, refYear);
      periodLabel = `${periodWeekRange.weekLabel} (${refYear})`;
    } else if (period === 'MES') {
      matchPrefix = date.slice(0, 7); // YYYY-MM
      const parts = matchPrefix.split('-');
      const y = parts[0];
      const m = parts[1];
      const monthsPt = [
        'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
        'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
      ];
      const mIdx = parseInt(m, 10) - 1;
      periodLabel = `${monthsPt[mIdx] || m} de ${y}`;
    } else if (period === 'ANO') {
      matchPrefix = date.slice(0, 4); // YYYY
      periodLabel = `Ano de ${matchPrefix}`;
    } else {
      matchPrefix = date.slice(0, 10); // YYYY-MM-DD
      const parts = matchPrefix.split('-');
      periodLabel = parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : matchPrefix;
    }

    const matchesPeriod = (d?: string) => {
      if (!d) return false;
      if (period === 'SEMANA' && periodWeekRange) {
        const dayPart = d.slice(0, 10);
        return dayPart >= periodWeekRange.weekStart && dayPart <= periodWeekRange.weekEnd;
      }
      return d.startsWith(matchPrefix);
    };

    // 1. Filtragem de Stocks
    const allMatches = this.store.stocks.filter(s => {
      if (typeFilter && s.type !== typeFilter) return false;
      if (statusFilter && s.status !== statusFilter) return false;
      if (q && !s.articleDescription.toLowerCase().includes(q) && !s.articleSku.includes(q)) return false;
      return true;
    });

    const dayRecordsMap = new Map<string, StockRecord>();
    for (const r of allMatches) {
      if (matchesPeriod(r.registrationDate) || matchesPeriod(r.treatmentDate)) {
        dayRecordsMap.set(r.id, r);
      }
    }
    const dayRecords = Array.from(dayRecordsMap.values());

    const dayExcessRecords = dayRecords.filter(r => r.type === 'EXCESSO');
    const dayRuptureRecords = dayRecords.filter(r => r.type === 'ROTURA');

    const previousPendingRecords = allMatches.filter(r => {
      if (r.status !== 'POR_TRATAR') return false;
      if (period === 'SEMANA' && periodWeekRange) {
        return r.treatmentDate < periodWeekRange.weekStart && r.registrationDate < periodWeekRange.weekStart;
      } else if (period === 'MES') {
        const startOfMonth = `${matchPrefix}-01`;
        return r.treatmentDate < startOfMonth && r.registrationDate < startOfMonth;
      } else if (period === 'ANO') {
        const startOfYear = `${matchPrefix}-01-01`;
        return r.treatmentDate < startOfYear && r.registrationDate < startOfYear;
      }
      return r.treatmentDate < matchPrefix && r.registrationDate < matchPrefix;
    });

    const distinctExcessArticles = new Set(dayExcessRecords.map(r => r.articleId)).size;
    const totalBoxes = dayExcessRecords.reduce((sum, r) => sum + (r.boxes || 0), 0);
    const pendingTreatmentDay = dayRecords.filter(r => r.status === 'POR_TRATAR').length;

    const prevPendingExcess = previousPendingRecords.filter(r => r.type === 'EXCESSO');
    const prevPendingRupture = previousPendingRecords.filter(r => r.type === 'ROTURA');
    const prevTotalBoxes = prevPendingExcess.reduce((sum, r) => sum + (r.boxes || 0), 0);

    // 2. Dados de PDE para o período selecionado
    const dayPdes = (this.store.pdes || []).filter(
      p => matchesPeriod(p.arrivalDate) || matchesPeriod(p.submittedAt)
    );
    const pdeMetrics = {
      totalCount: dayPdes.length,
      pendingCount: dayPdes.filter(p => p.status === 'PENDENTE').length,
      resolvedCount: dayPdes.filter(p => p.status === 'RESOLVIDO').length,
      notConsideredCount: dayPdes.filter(p => p.status === 'NAO_CONSIDERADO').length,
    };

    // 3. Desempenho de tarefas (dia/período e semana) e pontuação IP (Dia / Mês / Ano) por colaborador
    this.maybeExpireUnmarkedTasks();
    const lisbonNow = getLisbonDateTimeParts();
    const reportYear = /^\d{4}/.test(date) ? date.slice(0, 4) : String(lisbonNow.year);
    let weekRefDate = lisbonNow.dateStr;
    if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      weekRefDate = date;
    } else if (/^\d{4}-\d{2}$/.test(date)) {
      weekRefDate = lisbonNow.dateStr.startsWith(date) ? lisbonNow.dateStr : `${date}-01`;
    } else if (/^\d{4}$/.test(date)) {
      weekRefDate = lisbonNow.dateStr.startsWith(date) ? lisbonNow.dateStr : `${date}-01-01`;
    }
    const weekBounds = getWeekBoundsFromDate(weekRefDate, Number(reportYear) || lisbonNow.year);

    const periodTasks = (this.store.tasks || []).filter(
      t => matchesPeriod(t.date) && !this.isExcludedFromTasks(t.mecanographicNumber)
    );
    const activeCollaborators = this.store.collaborators.filter(
      c => c.status === 'ATIVO' && c.role !== 'ADMIN' && c.role !== 'ADMIN_2' && c.role !== 'GESTOR_STOCKS_PDE'
    );

    const colabMap = new Map<string, {
      mecanographicNumber: string;
      name: string;
      role?: Role;
      totalTasks: number;
      completedTasks: number;
      notDoneTasks: number;
      pendingTasks: number;
      completionRate: number;
    }>();

    for (const c of activeCollaborators) {
      colabMap.set(c.mecanographicNumber, {
        mecanographicNumber: c.mecanographicNumber,
        name: c.name,
        role: c.role,
        totalTasks: 0,
        completedTasks: 0,
        notDoneTasks: 0,
        pendingTasks: 0,
        completionRate: 0,
      });
    }

    for (const t of periodTasks) {
      let entry = colabMap.get(t.mecanographicNumber);
      if (!entry) {
        const knownColab = this.getCollaboratorByNumber(t.mecanographicNumber);
        entry = {
          mecanographicNumber: t.mecanographicNumber,
          name: t.collaboratorName,
          role: knownColab?.role,
          totalTasks: 0,
          completedTasks: 0,
          notDoneTasks: 0,
          pendingTasks: 0,
          completionRate: 0,
        };
        colabMap.set(t.mecanographicNumber, entry);
      }
      entry.totalTasks += 1;
      if (t.status === 'FEITA') entry.completedTasks += 1;
      else if (t.status === 'NAO_FEITA') entry.notDoneTasks += 1;
      else entry.pendingTasks += 1;
    }

    const collaboratorTasks = Array.from(colabMap.values())
      .filter(item => item.totalTasks > 0)
      .map(item => {
        const weekStats = this.getWeeklyTaskCompletion(
          weekBounds.weekStart,
          weekBounds.weekEnd,
          weekBounds.weekLabel,
          item.mecanographicNumber
        );
        return {
          ...item,
          completionRate: item.totalTasks > 0 ? Math.round((item.completedTasks / item.totalTasks) * 100) : 0,
          weeklyCompletionRate: weekStats.completionRate,
          weeklyCompletedTasks: weekStats.completedTasks,
          weeklyTotalTasks: weekStats.totalTasks,
          weeklyLabel: weekStats.weekLabel,
          ipScore: this.getCollaboratorIpScore(item.mecanographicNumber, weekRefDate),
        };
      })
      .sort((a, b) => b.totalTasks - a.totalTasks || a.name.localeCompare(b.name));

    const totalTasksCount = periodTasks.length;
    const completedTasksCount = periodTasks.filter(t => t.status === 'FEITA').length;
    const notDoneTasksCount = periodTasks.filter(t => t.status === 'NAO_FEITA').length;
    const pendingTasksCount = periodTasks.filter(t => t.status === 'POR_ASSINALAR').length;
    const globalCompletionRate = totalTasksCount > 0 ? Math.round((completedTasksCount / totalTasksCount) * 100) : 0;

    return {
      reportDate: date,
      period,
      reportScope,
      periodLabel,
      sectionName: 'Frutas e Legumes',
      generatedAt: new Date().toISOString(),
      filters: {
        articleQuery: filters?.articleQuery,
        type: filters?.type,
        status: filters?.status,
        period,
        reportScope,
      },
      metrics: {
        excessCount: dayExcessRecords.length,
        excessBoxesTotal: totalBoxes,
        distinctArticlesExcess: distinctExcessArticles,
        ruptureCount: dayRuptureRecords.length,
        pendingTreatmentCount: pendingTreatmentDay,
      },
      dayExcessRecords,
      dayRuptureRecords,
      previousPendingRecords,
      previousPendingMetrics: {
        count: previousPendingRecords.length,
        excessCount: prevPendingExcess.length,
        excessBoxesTotal: prevTotalBoxes,
        ruptureCount: prevPendingRupture.length,
      },
      pdeMetrics,
      pdeRecords: dayPdes,
      collaboratorTasks,
      tasksMetrics: {
        totalTasks: totalTasksCount,
        completedTasks: completedTasksCount,
        notDoneTasks: notDoneTasksCount,
        pendingTasks: pendingTasksCount,
        globalCompletionRate,
      },
    };
  }

  // --- Importações de Excel / PDF ---
  private sortImportsNewestFirst(): void {
    this.store.imports.sort((a, b) => {
      const timeB = new Date(b.publishedAt || b.uploadedAt || 0).getTime();
      const timeA = new Date(a.publishedAt || a.uploadedAt || 0).getTime();
      if (timeB !== timeA) return timeB - timeA;
      return (b.version || 0) - (a.version || 0);
    });
  }

  private normalizeImportPrecedence(): ImportRecord[] {
    this.sortImportsNewestFirst();
    const activeByScope = new Map<string, ImportRecord>();
    const superseded: ImportRecord[] = [];
    const supersededIds = new Set<string>();

    for (const imp of this.store.imports) {
      if (imp.status !== 'PUBLICADO') continue;
      const scopeKey = `${imp.sourceType}::${(imp.week || '').trim().toLowerCase()}`;
      const newest = activeByScope.get(scopeKey);
      if (!newest) {
        activeByScope.set(scopeKey, imp);
      } else {
        superseded.push(imp);
        supersededIds.add(imp.id);
      }
    }

    if (supersededIds.size > 0) {
      this.store.imports = this.store.imports.filter(imp => !supersededIds.has(imp.id));
    }
    return superseded;
  }

  public findConflictingImports(
    weekLabel: string,
    sourceTypes: Array<'PTD' | 'PTS'>,
    affectedDates: string[] = []
  ): ImportRecord[] {
    const normalizedWeek = (weekLabel || '').trim().toLowerCase();
    const expandedDates = new Set<string>();
    for (const dateStr of affectedDates) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) continue;
      const wb = getWeekBoundsFromDate(dateStr);
      const [my, mm, md] = wb.weekStart.split('-').map(Number);
      const monUtc = new Date(Date.UTC(my, mm - 1, md));
      for (let i = 0; i < 7; i++) {
        expandedDates.add(new Date(monUtc.getTime() + i * 86400000).toISOString().split('T')[0]);
      }
    }

    const activeImportIdsByDate = new Set<string>();
    if (expandedDates.size > 0) {
      for (const t of this.store.tasks) {
        if (t.importId && expandedDates.has(t.date)) activeImportIdsByDate.add(t.importId);
      }
      for (const m of this.store.meals) {
        if (m.importId && expandedDates.has(m.date)) activeImportIdsByDate.add(m.importId);
      }
    }

    return this.store.imports.filter(imp => {
      if (imp.status !== 'PUBLICADO') return false;
      if (!sourceTypes.includes(imp.sourceType)) return false;
      const sameWeek = Boolean(normalizedWeek && (imp.week || '').trim().toLowerCase() === normalizedWeek);
      const sharesRowDate = (imp.rows || []).some((r: any) => r?.date && expandedDates.has(r.date));
      const sharesTaskOrMealDate = activeImportIdsByDate.has(imp.id);
      return sameWeek || sharesRowDate || sharesTaskOrMealDate;
    });
  }

  public getImports(): ImportRecord[] {
    this.sortImportsNewestFirst();
    return this.store.imports;
  }

  public async publishImport(
    importRecord: ImportRecord,
    newTasks: DailyTask[],
    newMeals: MealSchedule[],
    author: Collaborator
  ): Promise<{ success: boolean; error?: string }> {
    // Preservar tarefas adicionais e respostas existentes
    const existingTasksMap = new Map<string, DailyTask>();
    for (const t of this.store.tasks) {
      const key = `${t.mecanographicNumber}_${t.date}_${t.type}_${t.description.trim().toLowerCase()}`;
      existingTasksMap.set(key, t);
    }

    const removedTasks: DailyTask[] = [];
    const removedTaskIds: string[] = [];
    this.store.tasks = this.store.tasks.filter(t => {
      if (t.type === 'ADICIONAL') return true;
      if (t.source !== importRecord.sourceType) return true;
      removedTasks.push(t);
      removedTaskIds.push(t.id);
      return false;
    });

    // Garantir preservação do histórico diário IP antes de substituir tarefas antigas
    const updatedIpRecords = this.snapshotTasksBeforeScheduleRemoval(removedTasks);

    const publishNowIso = new Date().toISOString();
    const addedTasks: DailyTask[] = [];
    for (const nt of newTasks) {
      // Requisito: Administradores e Gestores Stocks & PDE não estão presentes nas tarefas operacionais
      if (this.isExcludedFromTasks(nt.mecanographicNumber)) continue;
      nt.importId = importRecord.id;

      const key = `${nt.mecanographicNumber}_${nt.date}_${nt.type}_${nt.description.trim().toLowerCase()}`;
      const prev = existingTasksMap.get(key);
      if (prev && prev.status !== 'POR_ASSINALAR') {
        nt.status = prev.status;
        nt.autoNotDoneAfterDeadline = prev.autoNotDoneAfterDeadline;
        nt.observation = prev.observation;
        nt.answeredAt = prev.answeredAt;
        nt.answeredBy = prev.answeredBy;
        nt.updatedAt = prev.updatedAt || prev.answeredAt || publishNowIso;
        nt.history = [...prev.history];
      } else {
        const archived = this.findArchivedTaskRecord(
          nt.mecanographicNumber,
          nt.date,
          nt.type,
          nt.description
        );
        if (archived && archived.status !== 'POR_ASSINALAR') {
          nt.status = archived.status;
          nt.autoNotDoneAfterDeadline = archived.autoNotDoneAfterDeadline;
          nt.answeredAt = archived.answeredAt;
          nt.updatedAt = archived.updatedAt || archived.answeredAt || publishNowIso;
        } else if (!nt.updatedAt) {
          nt.updatedAt = publishNowIso;
        }
      }
      this.store.tasks.push(nt);
      addedTasks.push(nt);
    }

    const removedMealIds: string[] = [];
    this.store.meals = this.store.meals.filter(m => {
      if (m.source === importRecord.sourceType) {
        removedMealIds.push(m.id);
        return false;
      }
      return true;
    });
    const validMeals = newMeals
      .filter(m => !this.isExcludedFromTasks(m.mecanographicNumber))
      .map(m => ({ ...m, importId: importRecord.id }));
    this.store.meals.push(...validMeals);

    importRecord.status = 'PUBLICADO';
    importRecord.publishedAt = new Date().toISOString();
    importRecord.publishedBy = author.name;

    const idx = this.store.imports.findIndex(i => i.id === importRecord.id);
    if (idx >= 0) {
      this.store.imports[idx] = importRecord;
    } else {
      this.store.imports.unshift(importRecord);
    }
    const supersededImports = this.normalizeImportPrecedence();
    const supersededIds = supersededImports.map(i => i.id);
    this.markDeletedImportIds(supersededIds);

    this.logAudit(
      author.mecanographicNumber,
      author.name,
      'PUBLICAR_IMPORTACAO',
      'Importação',
      `Publicado ${importRecord.sourceType} [${importRecord.week}] com ${addedTasks.length} tarefas e ${validMeals.length} refeições${
        supersededIds.length > 0 ? ` (${supersededIds.length} versão(ões) antiga(s) apagada(s))` : ''
      }`
    );
    this.saveDirect();

    const newTaskIds = new Set(addedTasks.map(t => t.id));
    const newMealIds = new Set(validMeals.map(m => m.id));
    await this.waitBrieflyForFirestore(
      (async () => {
        if (updatedIpRecords.length > 0) {
          await this.persistBatchToFirestore(
            'statistics',
            updatedIpRecords.map(s => ({ ...s, docType: 'IP_DAY_RECORD' }))
          );
        }
        await Promise.all([
          this.persistToFirestore('imports', importRecord.id, importRecord),
          this.persistBatchToFirestore('tasks', addedTasks),
          this.persistBatchToFirestore('meals', validMeals),
        ]);
        await Promise.all([
          this.removeBatchFromFirestore('tasks', removedTaskIds.filter(id => !newTaskIds.has(id))),
          this.removeBatchFromFirestore('meals', removedMealIds.filter(id => !newMealIds.has(id))),
          ...supersededIds.map(oldId =>
            this.purgeImportFromFirestore(oldId, [], [], {
              excludeTaskIds: newTaskIds,
              excludeMealIds: newMealIds,
            })
          ),
        ]);
      })(),
      25_000
    );

    // Se a escala publicada inclui tarefas de hoje do Gestor de Data R, reaplicar de imediato eventos pendentes
    const todayStr = getLisbonDateTimeParts().dateStr;
    if (this.hasPendingGestorDataRTasksForDate(todayStr)) {
      void this.replayDeferredGestorDataREventsAndSync();
    }

    return { success: true };
  }

  public async revertImport(importId: string, author: Collaborator): Promise<{ success: boolean; error?: string }> {
    const target = this.store.imports.find(i => i.id === importId);
    if (!target) return { success: false, error: 'Importação não encontrada.' };

    target.status = 'ANULADO';

    // Recolher datas associadas a esta versão
    const targetDates = new Set<string>();
    (target.rows || []).forEach((r: any) => {
      if (r?.date) targetDates.add(r.date);
    });
    this.store.tasks.forEach(t => {
      if (t.importId === importId && t.date) targetDates.add(t.date);
    });
    this.store.meals.forEach(m => {
      if (m.importId === importId && m.date) targetDates.add(m.date);
    });

    // Verificar quais datas ainda estão cobertas por outra versão PUBLICADA da mesma folha
    const activeDatesSameSource = new Set<string>();
    for (const imp of this.store.imports) {
      if (imp.id === importId || imp.status !== 'PUBLICADO' || imp.sourceType !== target.sourceType) continue;
      (imp.rows || []).forEach((r: any) => {
        if (r?.date) activeDatesSameSource.add(r.date);
      });
    }
    for (const t of this.store.tasks) {
      if (t.importId && t.importId !== importId && t.source === target.sourceType && t.date) {
        const ownerImp = this.store.imports.find(i => i.id === t.importId);
        if (ownerImp?.status === 'PUBLICADO') activeDatesSameSource.add(t.date);
      }
    }

    const removedTasks: DailyTask[] = [];
    const removedTaskIds: string[] = [];
    this.store.tasks = this.store.tasks.filter(t => {
      if (t.type === 'ADICIONAL') return true;
      if (t.importId === importId) {
        removedTasks.push(t);
        removedTaskIds.push(t.id);
        return false;
      }
      if (
        t.source === target.sourceType &&
        targetDates.has(t.date) &&
        !activeDatesSameSource.has(t.date)
      ) {
        removedTasks.push(t);
        removedTaskIds.push(t.id);
        return false;
      }
      return true;
    });

    // Preservar permanentemente o histórico diário IP de todas as tarefas respondidas ou de dias já fechados
    const updatedIpRecords = this.snapshotTasksBeforeScheduleRemoval(removedTasks);

    const removedMealIds: string[] = [];
    this.store.meals = this.store.meals.filter(m => {
      if (m.importId === importId) {
        removedMealIds.push(m.id);
        return false;
      }
      if (
        m.source === target.sourceType &&
        targetDates.has(m.date) &&
        !activeDatesSameSource.has(m.date)
      ) {
        removedMealIds.push(m.id);
        return false;
      }
      return true;
    });

    this.logAudit(
      author.mecanographicNumber,
      author.name,
      'ANULAR_IMPORTACAO',
      'Importação',
      `Anulada importação ${target.fileName} (${target.sourceType} v${target.version} - ${target.week})`
    );
    this.saveDirect();

    await this.waitBrieflyForFirestore(
      (async () => {
        if (updatedIpRecords.length > 0) {
          await this.persistBatchToFirestore(
            'statistics',
            updatedIpRecords.map(s => ({ ...s, docType: 'IP_DAY_RECORD' }))
          );
        }
        await Promise.all([
          this.persistToFirestore('imports', target.id, target),
          this.removeBatchFromFirestore('tasks', removedTaskIds),
          this.removeBatchFromFirestore('meals', removedMealIds),
          deleteDocumentsByField('tasks', 'importId', importId),
          deleteDocumentsByField('meals', 'importId', importId),
        ]);
      })(),
      25_000
    );

    return { success: true };
  }

  public async deleteImportRecord(importId: string, author: Collaborator): Promise<{ success: boolean; error?: string }> {
    const target = this.store.imports.find(i => i.id === importId);
    if (!target) return { success: false, error: 'Registo de importação não encontrado.' };

    // Recolher datas associadas para limpar quaisquer tarefas/refeições restantes desta versão
    const targetDates = new Set<string>();
    (target.rows || []).forEach((r: any) => {
      if (r?.date) targetDates.add(r.date);
    });
    this.store.tasks.forEach(t => {
      if (t.importId === importId && t.date) targetDates.add(t.date);
    });
    this.store.meals.forEach(m => {
      if (m.importId === importId && m.date) targetDates.add(m.date);
    });

    const activeDatesSameSource = new Set<string>();
    for (const imp of this.store.imports) {
      if (imp.id === importId || imp.status !== 'PUBLICADO' || imp.sourceType !== target.sourceType) continue;
      (imp.rows || []).forEach((r: any) => {
        if (r?.date) activeDatesSameSource.add(r.date);
      });
    }

    const wasPublished = target.status === 'PUBLICADO';
    const removedTasks: DailyTask[] = [];
    const removedTaskIds: string[] = [];
    this.store.tasks = this.store.tasks.filter(t => {
      if (t.type === 'ADICIONAL') return true;
      if (t.importId === importId) {
        removedTasks.push(t);
        removedTaskIds.push(t.id);
        return false;
      }
      if (
        wasPublished &&
        t.source === target.sourceType &&
        targetDates.has(t.date) &&
        !activeDatesSameSource.has(t.date)
      ) {
        removedTasks.push(t);
        removedTaskIds.push(t.id);
        return false;
      }
      return true;
    });

    // Garantir que apagar uma escala antiga NUNCA altera nem apaga os registos IP acumulados
    const updatedIpRecords = this.snapshotTasksBeforeScheduleRemoval(removedTasks);

    const removedMealIds: string[] = [];
    this.store.meals = this.store.meals.filter(m => {
      if (m.importId === importId) {
        removedMealIds.push(m.id);
        return false;
      }
      if (
        wasPublished &&
        m.source === target.sourceType &&
        targetDates.has(m.date) &&
        !activeDatesSameSource.has(m.date)
      ) {
        removedMealIds.push(m.id);
        return false;
      }
      return true;
    });

    this.store.imports = this.store.imports.filter(i => i.id !== importId);
    this.markDeletedImportIds([importId]);

    this.logAudit(
      author.mecanographicNumber,
      author.name,
      'ELIMINAR_IMPORTACAO',
      'Importação',
      `Versão apagada permanentemente da base de dados: ${target.fileName} (${target.sourceType} v${target.version} - ${target.week})`
    );
    this.saveDirect();

    await this.waitBrieflyForFirestore(
      (async () => {
        if (updatedIpRecords.length > 0) {
          await this.persistBatchToFirestore(
            'statistics',
            updatedIpRecords.map(s => ({ ...s, docType: 'IP_DAY_RECORD' }))
          );
        }
        await this.purgeImportFromFirestore(importId, removedTaskIds, removedMealIds);
      })(),
      25_000
    );

    return { success: true };
  }

  // --- Estatísticas & Histórico da Secção (Persistência e Análise) ---
  public getStatistics(): DailyStatistic[] {
    const dates = this.getAvailableDates().map(d => d.date);
    const activeWorkers = this.store.collaborators.filter(
      c => c.status === 'ATIVO' && c.role !== 'ADMIN' && c.role !== 'ADMIN_2' && c.role !== 'GESTOR_STOCKS_PDE'
    ).length;

    return dates.map(date => {
      const dayTasks = this.store.tasks.filter(
        t => t.date === date && !this.isExcludedFromTasks(t.mecanographicNumber)
      );
      const totalTasks = dayTasks.length;
      const completedTasks = dayTasks.filter(t => t.status === 'FEITA').length;
      const notDoneTasks = dayTasks.filter(t => t.status === 'NAO_FEITA').length;
      const pendingTasks = dayTasks.filter(t => t.status === 'POR_ASSINALAR').length;
      const completionRate = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

      const dayStocks = this.store.stocks.filter(s => s.registrationDate === date || s.treatmentDate === date);
      const excessList = dayStocks.filter(s => s.type === 'EXCESSO');
      const ruptureList = dayStocks.filter(s => s.type === 'ROTURA');
      const totalExcessItems = excessList.length;
      const totalExcessBoxes = excessList.reduce((acc, curr) => acc + (curr.boxes || 0), 0);
      const totalRuptures = ruptureList.length;
      const resolvedStocks = dayStocks.filter(s => s.status === 'TRATADO' || (s.status as string) === 'RESOLVIDO').length;
      const pendingStocks = dayStocks.filter(s => s.status === 'POR_TRATAR').length;

      return {
        id: `stat-${date}`,
        date,
        totalTasks,
        completedTasks,
        notDoneTasks,
        pendingTasks,
        completionRate,
        totalExcessItems,
        totalExcessBoxes,
        totalRuptures,
        resolvedStocks,
        pendingStocks,
        activeCollaboratorsCount: activeWorkers,
        updatedAt: new Date().toISOString(),
      };
    });
  }

  public getHistoricalRecords() {
    const fbInfo = getFirebaseConfigInfo();
    const liveAnswered = this.store.tasks.filter(
      t => t.status !== 'POR_ASSINALAR' || (t.history && t.history.length > 0)
    );
    const seenKeys = new Set<string>(
      liveAnswered.map(
        t => `${t.mecanographicNumber}::${t.date}::${this.normalizeIpTaskDesc(t.description)}`
      )
    );
    const archivedAnswered: DailyTask[] = [];
    for (const rec of this.store.ipDayRecords || []) {
      const colab = this.getCollaboratorByNumber(rec.mecanographicNumber);
      for (const st of rec.tasks || []) {
        if (st.status === 'POR_ASSINALAR') continue;
        const key = `${rec.mecanographicNumber}::${rec.date}::${this.normalizeIpTaskDesc(st.description)}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        archivedAnswered.push({
          id: st.taskId,
          collaboratorId: colab?.id || `colab-${rec.mecanographicNumber}`,
          mecanographicNumber: rec.mecanographicNumber,
          collaboratorName: colab?.name || rec.mecanographicNumber,
          date: rec.date,
          description: st.description,
          type: st.type,
          source: st.source,
          status: st.status,
          ...(st.autoNotDoneAfterDeadline ? { autoNotDoneAfterDeadline: true } : {}),
          answeredAt: st.answeredAt,
          updatedAt: st.updatedAt,
          history: [],
        });
      }
    }
    const tasksAnswered = [...liveAnswered, ...archivedAnswered].sort((a, b) =>
      (b.answeredAt || b.date || '').localeCompare(a.answeredAt || a.date || '')
    );

    return {
      audits: this.store.audits,
      tasksAnswered,
      stocksHistory: this.store.stocks,
      totalRegisteredArticles: this.store.articles.length,
      totalRegisteredTasks: this.store.tasks.length,
      databaseInfo: {
        provider: 'Firebase Firestore',
        projectId: fbInfo.projectId,
        databaseId: fbInfo.databaseId,
        status: fbInfo.connected ? 'CONNECTED' : 'LOCAL_ONLY',
      },
    };
  }

  public async forceDatabaseSync(): Promise<{ success: boolean; message: string }> {
    try {
      const ok = await syncAllToFirestore(this.store);
      return {
        success: ok,
        message: ok ? 'Todos os dados foram sincronizados com a base de dados Firestore com sucesso.' : 'Falha na sincronização.',
      };
    } catch (err: any) {
      return { success: false, message: err.message || 'Erro ao sincronizar.' };
    }
  }

  // ---------------- PDE (Pedidos de Qualidade) ----------------
  public getPdes(filters?: { status?: string; articleQuery?: string; date?: string; collaboratorNumber?: string }): PdeRequest[] {
    let list = [...this.store.pdes];

    if (filters?.status && filters.status !== 'TODOS') {
      list = list.filter(p => p.status === filters.status);
    }

    if (filters?.date) {
      list = list.filter(p => p.arrivalDate === filters.date);
    }

    if (filters?.collaboratorNumber) {
      list = list.filter(p => p.submittedByNumber === filters.collaboratorNumber);
    }

    if (filters?.articleQuery) {
      const q = filters.articleQuery.toLowerCase().trim();
      list = list.filter(
        p =>
          p.sku.toLowerCase().includes(q) ||
          p.articleDescription.toLowerCase().includes(q) ||
          p.batchNumber.toLowerCase().includes(q)
      );
    }

    // Ordenar pelos mais recentes primeiro
    return list.sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());
  }

  public async createPde(
    data: {
      articleId: string;
      batchNumber: string;
      arrivalDate: string;
      expirationDate: string;
      quantityUnits?: number;
      defectReason: string;
      notes?: string;
      photos?: string[];
    },
    user: Collaborator
  ): Promise<{ success: boolean; pde?: PdeRequest; error?: string }> {
    if (user.role === 'GESTOR_STOCKS_PDE') {
      return {
        success: false,
        error: 'O perfil de Gestor de Stocks & PDE não tem permissão para criar novos pedidos de PDE.',
      };
    }

    if (!data.articleId || !data.batchNumber || !data.arrivalDate || !data.expirationDate || !data.defectReason) {
      return { success: false, error: 'Todos os campos obrigatórios devem ser preenchidos.' };
    }

    let parsedQuantityUnits: number | undefined;
    if (data.quantityUnits !== undefined && data.quantityUnits !== null && (data.quantityUnits as unknown) !== '') {
      const qty = Number(data.quantityUnits);
      if (!Number.isInteger(qty) || qty <= 0) {
        return {
          success: false,
          error: 'A quantidade em unidades deve ser um número inteiro superior a zero.',
        };
      }
      parsedQuantityUnits = qty;
    }

    // REGRA ESTRITA DO UTILIZADOR: "só é valido o pde se o artigo tiver chegado no proprio dia"
    const today = getLisbonDateTimeParts().dateStr;
    if (data.arrivalDate !== today) {
      return {
        success: false,
        error: `O pedido de PDE só é válido se o artigo tiver chegado no próprio dia (${today}). A data de chegada selecionada foi ${data.arrivalDate}.`,
      };
    }

    const article = this.store.articles.find(a => a.id === data.articleId || a.sku === data.articleId);
    if (!article) {
      return { success: false, error: 'Artigo não encontrado no catálogo da secção.' };
    }

    // Limite estrito de 5 fotos
    const rawPhotos = Array.isArray(data.photos) ? data.photos.slice(0, 5) : [];
    const now = new Date().toISOString();
    const batchUpper = data.batchNumber.trim().toUpperCase();
    const qtyLabel = parsedQuantityUnits ? `, Qtd: ${parsedQuantityUnits} un.` : '';

    const newPde: PdeRequest = {
      id: `pde-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
      articleId: article.id,
      sku: article.sku,
      articleDescription: article.description,
      category: article.category,
      unit: article.unit,
      quantityUnits: parsedQuantityUnits,
      batchNumber: batchUpper,
      arrivalDate: data.arrivalDate,
      expirationDate: data.expirationDate,
      defectReason: data.defectReason,
      notes: data.notes?.trim() || undefined,
      photos: rawPhotos,
      submittedByNumber: user.mecanographicNumber,
      submittedByName: user.name,
      submittedAt: now,
      updatedAt: now,
      status: 'PENDENTE',
      history: [
        {
          timestamp: now,
          authorNumber: user.mecanographicNumber,
          authorName: user.name,
          action: 'CRIADO',
          newStatus: 'PENDENTE',
          details: `Pedido criado para [${article.sku}] ${article.description} (Lote: ${batchUpper}${qtyLabel}, Motivo: ${data.defectReason}, ${rawPhotos.length} fotos).`,
        },
      ],
    };

    this.store.pdes.unshift(newPde);
    this.logAudit(
      user.mecanographicNumber,
      user.name,
      'CRIAR_PDE',
      'PDE',
      `Pedido de PDE de qualidade criado para ${article.sku} - ${article.description} (Lote: ${newPde.batchNumber}${qtyLabel}, Motivo: ${newPde.defectReason}) com ${newPde.photos.length} fotos`
    );

    // Notificar Administradores (Admin / Admin 2) e Gestores de Stocks & PDE sobre o novo pedido PDE
    const pdeRecipients = this.store.collaborators.filter(
      c =>
        c.status === 'ATIVO' &&
        (c.role === 'ADMIN' || c.role === 'ADMIN_2' || c.role === 'GESTOR_STOCKS_PDE') &&
        c.mecanographicNumber !== user.mecanographicNumber
    );
    const pdeNotifications: InAppNotification[] = [];
    for (const recipient of pdeRecipients) {
      const notif: InAppNotification = {
        id: `notif-pde-${Date.now()}-${Math.random().toString(36).substr(2, 5)}-${recipient.mecanographicNumber}`,
        recipientNumber: recipient.mecanographicNumber,
        recipientName: recipient.name,
        senderNumber: user.mecanographicNumber,
        senderName: user.name,
        category: 'PDE',
        title: 'Novo Pedido PDE de Qualidade',
        message: `${user.name} submeteu PDE para [${newPde.sku}] ${newPde.articleDescription} (Lote: ${newPde.batchNumber}${newPde.quantityUnits ? ` · ${newPde.quantityUnits} un.` : ''} · ${newPde.defectReason}).`,
        pdeId: newPde.id,
        date: newPde.arrivalDate,
        createdAt: newPde.submittedAt,
        read: false,
      };
      this.store.notifications.push(notif);
      pdeNotifications.push(notif);
    }

    this.saveDirect();
    await this.waitBrieflyForFirestore(
      Promise.all([
        this.persistToFirestore('pdes', newPde.id, newPde),
        this.persistBatchToFirestore('notifications', pdeNotifications),
      ])
    );

    return { success: true, pde: newPde };
  }

  public async updatePdeStatus(
    id: string,
    update: {
      status: PdeStatus;
      resolutionNotes?: string;
    },
    user: Collaborator
  ): Promise<{ success: boolean; pde?: PdeRequest; error?: string }> {
    const pde = this.store.pdes.find(p => p.id === id);
    if (!pde) {
      return { success: false, error: 'Pedido de PDE não encontrado.' };
    }

    this.ensurePdeHistoryAndCleanup(pde);
    const prevStatus = pde.status;
    const now = new Date().toISOString();
    const cleanedNotes = update.resolutionNotes?.trim() || undefined;
    const photosRemovedCount = Array.isArray(pde.photos) ? pde.photos.length : 0;

    pde.status = update.status;
    pde.updatedAt = now;

    // REGRA ESTRITA DO UTILIZADOR:
    // No pedido PDE a única coisa que se apagam são as fotos depois de o pedido passar ao estado RESOLVIDO ou NAO_CONSIDERADO.
    // O registo e o seu histórico ficam permanentemente gravados.
    if (update.status === 'RESOLVIDO' || update.status === 'NAO_CONSIDERADO') {
      pde.photos = []; // APENAS AS FOTOS SÃO APAGADAS DA BASE DE DADOS
      pde.resolvedAt = now;
      pde.resolvedByNumber = user.mecanographicNumber;
      pde.resolvedByName = user.name;
      pde.resolutionNotes = cleanedNotes;
      pde.resolutionAction = undefined;
    } else if (update.status === 'PENDENTE') {
      pde.resolvedAt = undefined;
      pde.resolvedByNumber = undefined;
      pde.resolvedByName = undefined;
      pde.resolutionNotes = cleanedNotes;
      pde.resolutionAction = undefined;
    }

    const actionLabel =
      update.status === 'RESOLVIDO'
        ? 'RESOLVIDO'
        : update.status === 'NAO_CONSIDERADO'
        ? 'NAO_CONSIDERADO'
        : 'REABERTO';

    const detailParts: string[] = [`Estado alterado de ${prevStatus} para ${update.status}.`];
    if (cleanedNotes) {
      detailParts.push(`Notas: ${cleanedNotes}`);
    }
    if (update.status === 'RESOLVIDO' || update.status === 'NAO_CONSIDERADO') {
      detailParts.push(
        photosRemovedCount > 0
          ? `${photosRemovedCount} fotografia(s) removida(s); histórico preservado.`
          : 'Registo e histórico preservados.'
      );
    }

    if (!Array.isArray(pde.history)) pde.history = [];
    pde.history.push({
      timestamp: now,
      authorNumber: user.mecanographicNumber,
      authorName: user.name,
      action: actionLabel,
      previousStatus: prevStatus,
      newStatus: update.status,
      details: detailParts.join(' '),
    });

    this.logAudit(
      user.mecanographicNumber,
      user.name,
      'ATUALIZAR_PDE',
      'PDE',
      `PDE ${pde.id} (${pde.sku}) alterado de ${prevStatus} para ${pde.status} · Tratado por ${user.name} (${user.mecanographicNumber}). ${
        update.status === 'RESOLVIDO' || update.status === 'NAO_CONSIDERADO'
          ? 'Fotografias apagadas; histórico preservado.'
          : ''
      }`
    );

    this.saveDirect();
    await this.waitBrieflyForFirestore(this.persistToFirestore('pdes', pde.id, pde));

    return { success: true, pde };
  }

  public async deletePde(id: string, user: Collaborator): Promise<{ success: boolean; error?: string }> {
    const index = this.store.pdes.findIndex(p => p.id === id);
    if (index === -1) {
      return { success: false, error: 'Pedido de PDE não encontrado.' };
    }

    const pde = this.store.pdes[index];
    const canManagePde =
      user.role === 'ADMIN' || user.role === 'ADMIN_2' || user.role === 'GESTOR_STOCKS_PDE';
    if (!canManagePde && pde.submittedByNumber !== user.mecanographicNumber) {
      return { success: false, error: 'Apenas tem permissão para apagar os pedidos de PDE submetidos por si.' };
    }

    this.store.pdes.splice(index, 1);
    this.logAudit(
      user.mecanographicNumber,
      user.name,
      'APAGAR_PDE',
      'PDE',
      `Pedido de PDE ${pde.id} (${pde.sku} - Lote ${pde.batchNumber}) removido da secção por ${user.name}`
    );

    this.saveDirect();
    await this.waitBrieflyForFirestore(this.removeFromFirestore('pdes', pde.id));
    return { success: true };
  }

  public async publishSpreadsheetImport(
    importRecord: ImportRecord,
    tasks: DailyTask[],
    meals: MealSchedule[],
    user: Collaborator
  ): Promise<{ success: boolean; error?: string }> {
    try {
      importRecord.status = 'PUBLICADO';
      importRecord.publishedAt = new Date().toISOString();
      importRecord.publishedBy = user.name;

      // Datas afetadas por esta folha (incluindo linhas FOLGA/FÉRIAS e expansão para a semana completa Seg–Dom)
      const seedDates = new Set<string>();
      tasks.forEach(t => t.date && seedDates.add(t.date));
      meals.forEach(m => m.date && seedDates.add(m.date));
      (importRecord.rows || []).forEach((r: any) => r.date && seedDates.add(r.date));

      const affectedDates = new Set<string>(seedDates);
      for (const dateStr of seedDates) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) continue;
        const wb = getWeekBoundsFromDate(dateStr);
        const [my, mm, md] = wb.weekStart.split('-').map(Number);
        const monUtc = new Date(Date.UTC(my, mm - 1, md));
        for (let i = 0; i < 7; i++) {
          affectedDates.add(new Date(monUtc.getTime() + i * 86400000).toISOString().split('T')[0]);
        }
      }

      // A versão mais atual prevalece: apagar permanentemente do servidor e base de dados versões anteriores da mesma folha e semana/datas
      const supersededIds = new Set<string>();
      const normalizedWeek = (importRecord.week || '').trim().toLowerCase();

      for (const prevImp of this.store.imports) {
        if (prevImp.id === importRecord.id) continue;
        if (prevImp.sourceType !== importRecord.sourceType) continue;

        const sameWeek = Boolean(normalizedWeek && (prevImp.week || '').trim().toLowerCase() === normalizedWeek);
        const sharesDate = (prevImp.rows || []).some((r: any) => r?.date && affectedDates.has(r.date));

        if (sameWeek || sharesDate) {
          supersededIds.add(prevImp.id);
          (prevImp.rows || []).forEach((r: any) => {
            if (r?.date) affectedDates.add(r.date);
          });
        }
      }

      if (supersededIds.size > 0) {
        this.store.imports = this.store.imports.filter(imp => !supersededIds.has(imp.id));
      }

      this.store.imports.unshift(importRecord);
      const extraSuperseded = this.normalizeImportPrecedence();
      for (const es of extraSuperseded) {
        supersededIds.add(es.id);
      }

      const supersededIdList = Array.from(supersededIds);
      this.markDeletedImportIds(supersededIdList);

      // Preservar respostas existentes por chave lógica
      const existingTasksMap = new Map<string, DailyTask>();
      for (const t of this.store.tasks) {
        const key = `${t.mecanographicNumber}_${t.date}_${t.type}_${t.description.trim().toLowerCase()}`;
        existingTasksMap.set(key, t);
      }

      // Substituir tarefas da mesma fonte nas datas importadas ou de versões substituídas, preservando ADICIONAL e outras semanas
      const removedTasks: DailyTask[] = [];
      const removedTaskIds: string[] = [];
      this.store.tasks = this.store.tasks.filter(t => {
        if (t.type === 'ADICIONAL') return true;
        if (t.importId && supersededIds.has(t.importId)) {
          removedTasks.push(t);
          removedTaskIds.push(t.id);
          return false;
        }
        if (t.source === importRecord.sourceType && affectedDates.has(t.date)) {
          removedTasks.push(t);
          removedTaskIds.push(t.id);
          return false;
        }
        return true;
      });

      // Preservar permanentemente o histórico diário IP de todas as tarefas respondidas ou de dias fechados antes de substituir a escala
      const updatedIpRecords = this.snapshotTasksBeforeScheduleRemoval(removedTasks);

      const preparedTasks: DailyTask[] = [];
      for (const nt of tasks) {
        if (this.isExcludedFromTasks(nt.mecanographicNumber)) continue;
        nt.importId = importRecord.id;
        const key = `${nt.mecanographicNumber}_${nt.date}_${nt.type}_${nt.description.trim().toLowerCase()}`;
        const prev = existingTasksMap.get(key);
        if (prev && prev.status !== 'POR_ASSINALAR') {
          nt.status = prev.status;
          nt.autoNotDoneAfterDeadline = prev.autoNotDoneAfterDeadline;
          nt.observation = prev.observation;
          nt.answeredAt = prev.answeredAt;
          nt.answeredBy = prev.answeredBy;
          nt.history = [...prev.history];
        } else {
          const archived = this.findArchivedTaskRecord(
            nt.mecanographicNumber,
            nt.date,
            nt.type,
            nt.description
          );
          if (archived && archived.status !== 'POR_ASSINALAR') {
            nt.status = archived.status;
            nt.autoNotDoneAfterDeadline = archived.autoNotDoneAfterDeadline;
            nt.answeredAt = archived.answeredAt;
            nt.updatedAt = archived.updatedAt || archived.answeredAt;
          }
        }
        preparedTasks.push(nt);
      }
      this.store.tasks = [...preparedTasks, ...this.store.tasks];

      // Substituir horários de refeição da mesma fonte nas datas importadas ou de versões substituídas
      const removedMealIds: string[] = [];
      const validMeals = meals
        .filter(m => !this.isExcludedFromTasks(m.mecanographicNumber))
        .map(m => ({ ...m, importId: importRecord.id }));
      if (importRecord.sourceType === 'PTD' || validMeals.length > 0) {
        this.store.meals = this.store.meals.filter(m => {
          if (m.importId && supersededIds.has(m.importId)) {
            removedMealIds.push(m.id);
            return false;
          }
          if (m.source === importRecord.sourceType && affectedDates.has(m.date)) {
            removedMealIds.push(m.id);
            return false;
          }
          return true;
        });
        this.store.meals = [...validMeals, ...this.store.meals];
      }

      this.logAudit(
        user.mecanographicNumber,
        user.name,
        'PUBLICAR_IMPORTACAO_EXCEL',
        'Importações',
        `Importação ${importRecord.sourceType} v${importRecord.version} (${importRecord.fileName}) publicada: ${preparedTasks.length} tarefas e ${validMeals.length} refeições${
          supersededIdList.length > 0 ? ` (${supersededIdList.length} versão(ões) anterior(es) apagada(s))` : ''
        }`
      );

      this.saveDirect();

      const newTaskIds = new Set(preparedTasks.map(t => t.id));
      const newMealIds = new Set(validMeals.map(m => m.id));

      // Garantir escrita sequencial segura (1. registos diários IP -> 2. nova versão -> 3. limpeza de versões antigas excluindo os novos IDs)
      await this.waitBrieflyForFirestore(
        (async () => {
          if (updatedIpRecords.length > 0) {
            await this.persistBatchToFirestore(
              'statistics',
              updatedIpRecords.map(s => ({ ...s, docType: 'IP_DAY_RECORD' }))
            );
          }
          await Promise.all([
            this.persistToFirestore('imports', importRecord.id, importRecord),
            this.persistBatchToFirestore('tasks', preparedTasks),
            this.persistBatchToFirestore('meals', validMeals),
          ]);
          await Promise.all([
            this.removeBatchFromFirestore('tasks', removedTaskIds.filter(id => !newTaskIds.has(id))),
            this.removeBatchFromFirestore('meals', removedMealIds.filter(id => !newMealIds.has(id))),
            ...supersededIdList.map(oldId =>
              this.purgeImportFromFirestore(oldId, [], [], {
                excludeTaskIds: newTaskIds,
                excludeMealIds: newMealIds,
              })
            ),
          ]);
        })(),
        25_000
      );

      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message || 'Erro ao publicar importação.' };
    }
  }

  // --- Notificações na App (apenas mensagens por ler permanecem visíveis) ---
  public getNotifications(recipientNumber: string): InAppNotification[] {
    const normalizedRecipient = String(recipientNumber || '').trim();
    const user = this.getCollaboratorByNumber(normalizedRecipient);
    const isAdminOrGestor =
      user?.role === 'ADMIN' || user?.role === 'ADMIN_2' || user?.role === 'GESTOR_STOCKS_PDE';

    return (this.store.notifications || [])
      .filter(n => {
        if (n.read) return false;
        if (String(n.recipientNumber || '').trim() !== normalizedRecipient) return false;
        if (isAdminOrGestor) {
          return n.category === 'STOCK' || n.category === 'PDE';
        }
        return !n.category || n.category === 'TAREFA';
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  public async markNotificationAsRead(id: string, recipientNumber: string): Promise<boolean> {
    const normalizedRecipient = String(recipientNumber || '').trim();
    const notif = (this.store.notifications || []).find(
      n => n.id === id && String(n.recipientNumber || '').trim() === normalizedRecipient
    );
    if (!notif) return false;
    if (notif.read) return true;
    notif.read = true;
    this.saveDirect();
    await this.waitBrieflyForFirestore(this.persistToFirestore('notifications', notif.id, notif));
    return true;
  }

  public async markAllNotificationsAsRead(recipientNumber: string): Promise<number> {
    const normalizedRecipient = String(recipientNumber || '').trim();
    const updated: InAppNotification[] = [];
    for (const notif of this.store.notifications || []) {
      if (String(notif.recipientNumber || '').trim() === normalizedRecipient && !notif.read) {
        notif.read = true;
        updated.push(notif);
      }
    }
    if (updated.length > 0) {
      this.saveDirect();
      await this.waitBrieflyForFirestore(this.persistBatchToFirestore('notifications', updated), 15_000);
    }
    return updated.length;
  }

  // --- Cumprimento Semanal e Pontuação Anual de Colaboradores ---
  public getWeeklyTaskCompletion(
    weekStart: string,
    weekEnd: string,
    weekLabel: string,
    mecanographicNumber?: string
  ): WeeklyTaskCompletion {
    const weekTasks = (this.store.tasks || []).filter(t => {
      if (this.isExcludedFromTasks(t.mecanographicNumber)) return false;
      if (mecanographicNumber && t.mecanographicNumber !== mecanographicNumber) return false;
      return t.date >= weekStart && t.date <= weekEnd;
    });
    const totalTasks = weekTasks.length;
    const completedTasks = weekTasks.filter(t => t.status === 'FEITA').length;
    const notDoneTasks = weekTasks.filter(t => t.status === 'NAO_FEITA').length;
    const pendingTasks = weekTasks.filter(t => t.status === 'POR_ASSINALAR').length;
    const completionRate = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

    return {
      weekStart,
      weekEnd,
      weekLabel,
      totalTasks,
      completedTasks,
      notDoneTasks,
      pendingTasks,
      completionRate,
    };
  }

  private getMergedIpTasksByDateForCollaboratorYear(
    mecanographicNumber: string,
    year: string
  ): Map<string, IpTaskRecord[]> {
    const normalizedNum = String(mecanographicNumber || '').trim();
    const yearPrefix = `${year}-`;
    const byDate = new Map<string, IpTaskRecord[]>();

    // 1. Carregar histórico diário IP desacoplado (permanece intacto mesmo que escalas antigas sejam apagadas)
    for (const rec of this.store.ipDayRecords || []) {
      if (String(rec.mecanographicNumber || '').trim() !== normalizedNum) continue;
      if (!rec.date.startsWith(yearPrefix) || rec.date < OFFICIAL_LAUNCH_DATE) continue;
      const list = byDate.get(rec.date) || [];
      for (const st of rec.tasks || []) {
        const normDesc = this.normalizeIpTaskDesc(st.description);
        const idx = list.findIndex(
          item =>
            item.taskId === st.taskId ||
            (item.type === st.type && this.normalizeIpTaskDesc(item.description) === normDesc)
        );
        if (idx >= 0) {
          list[idx] = this.mergeIpTaskRecordEntry(list[idx], st);
        } else {
          list.push({ ...st });
        }
      }
      byDate.set(rec.date, list);
    }

    // 2. Sobrepor tarefas ativas (garante cálculo em tempo real e correções administrativas sem duplicações)
    for (const t of this.store.tasks || []) {
      if (String(t.mecanographicNumber || '').trim() !== normalizedNum) continue;
      if (!t.date.startsWith(yearPrefix) || t.date < OFFICIAL_LAUNCH_DATE) continue;
      const incoming = this.toIpTaskRecord(t);
      const list = byDate.get(t.date) || [];
      const normDesc = this.normalizeIpTaskDesc(incoming.description);
      const idx = list.findIndex(
        item =>
          item.taskId === incoming.taskId ||
          (item.type === incoming.type && this.normalizeIpTaskDesc(item.description) === normDesc)
      );
      if (idx >= 0) {
        list[idx] = this.mergeIpTaskRecordEntry(list[idx], incoming);
      } else {
        list.push(incoming);
      }
      byDate.set(t.date, list);
    }

    return byDate;
  }

  public getCollaboratorIpScore(
    mecanographicNumber: string,
    referenceDate?: string,
    now: Date = new Date()
  ): CollaboratorIpScore {
    this.maybeExpireUnmarkedTasks(now);
    const lisbonNow = getLisbonDateTimeParts(now);
    const validRefDate =
      referenceDate && /^\d{4}-\d{2}-\d{2}$/.test(referenceDate)
        ? referenceDate
        : lisbonNow.dateStr;
    const year = validRefDate.slice(0, 4);
    const yearPrefix = `${year}-`;

    const colab = this.getCollaboratorByNumber(mecanographicNumber);
    const eligible = Boolean(colab && colab.role === 'COLABORADOR');

    if (!eligible) {
      return computeCollaboratorIpScore({
        eligible: false,
        referenceDate: validRefDate,
        todayStr: lisbonNow.dateStr,
        officialLaunchDate: OFFICIAL_LAUNCH_DATE,
        tasksByDate: new Map(),
        pdeCountByDate: new Map(),
        stockCountByDate: new Map(),
        isDayClosedAfter2am: d => isTaskStatusLockedForCollaborator(d, now),
      });
    }

    const normalizedNum = String(mecanographicNumber || '').trim();
    const tasksByDate = this.getMergedIpTasksByDateForCollaboratorYear(normalizedNum, year);

    // Contar pedidos de PDE submetidos pelo colaborador por dia (hora de Lisboa)
    const pdeCountByDate = new Map<string, number>();
    for (const p of this.store.pdes || []) {
      if (String(p.submittedByNumber || '').trim() !== normalizedNum) continue;
      if (p.submittedAt && p.submittedAt < OFFICIAL_LAUNCH_CUTOFF_ISO) continue;
      let dateRef = '';
      if (p.submittedAt) {
        const dt = new Date(p.submittedAt);
        dateRef = !Number.isNaN(dt.getTime())
          ? getLisbonDateTimeParts(dt).dateStr
          : p.submittedAt.slice(0, 10);
      } else if (p.arrivalDate) {
        dateRef = p.arrivalDate;
      }
      if (!dateRef || !dateRef.startsWith(yearPrefix) || dateRef < OFFICIAL_LAUNCH_DATE) continue;
      pdeCountByDate.set(dateRef, (pdeCountByDate.get(dateRef) || 0) + 1);
    }

    // Contar pedidos de Excesso de Stock ou Rotura/Revisão registados pelo colaborador por dia
    const stockCountByDate = new Map<string, number>();
    for (const s of this.store.stocks || []) {
      if (s.type !== 'EXCESSO' && s.type !== 'ROTURA') continue;
      if (String(s.authorNumber || '').trim() !== normalizedNum) continue;
      if (s.createdAt && s.createdAt < OFFICIAL_LAUNCH_CUTOFF_ISO) continue;
      let dateRef = s.registrationDate || '';
      if (!dateRef && s.createdAt) {
        const dt = new Date(s.createdAt);
        dateRef = !Number.isNaN(dt.getTime())
          ? getLisbonDateTimeParts(dt).dateStr
          : s.createdAt.slice(0, 10);
      }
      if (!dateRef || !dateRef.startsWith(yearPrefix) || dateRef < OFFICIAL_LAUNCH_DATE) continue;
      stockCountByDate.set(dateRef, (stockCountByDate.get(dateRef) || 0) + 1);
    }

    return computeCollaboratorIpScore({
      eligible: true,
      referenceDate: validRefDate,
      todayStr: lisbonNow.dateStr,
      officialLaunchDate: OFFICIAL_LAUNCH_DATE,
      tasksByDate,
      pdeCountByDate,
      stockCountByDate,
      isDayClosedAfter2am: d => isTaskStatusLockedForCollaborator(d, now),
    });
  }

  public getTaskPerformance(dateStr: string, mecanographicNumber?: string): TaskPerformanceResponse {
    this.maybeExpireUnmarkedTasks();
    const windowInfo = getCollaboratorVisibleWeekWindow();
    const validSelectedDate = /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? dateStr : windowInfo.todayStr;
    const cacheKey = `${this.dataRevision}|${windowInfo.todayStr}|${validSelectedDate}|${mecanographicNumber || 'ALL'}`;
    const cached = this.performanceCache.get(cacheKey);
    if (cached) {
      return cached;
    }

    const targetColab = mecanographicNumber ? this.getCollaboratorByNumber(mecanographicNumber) : undefined;
    const selectedYear = Number(validSelectedDate.slice(0, 4)) || windowInfo.currentYear;
    const selectedBounds = getWeekBoundsFromDate(validSelectedDate, selectedYear);

    const currentWeek = this.getWeeklyTaskCompletion(
      windowInfo.currentWeek.weekStart,
      windowInfo.currentWeek.weekEnd,
      windowInfo.currentWeek.weekLabel,
      mecanographicNumber
    );

    const selectedWeek = this.getWeeklyTaskCompletion(
      selectedBounds.weekStart,
      selectedBounds.weekEnd,
      selectedBounds.weekLabel,
      mecanographicNumber
    );

    const ipScore =
      mecanographicNumber && targetColab
        ? this.getCollaboratorIpScore(mecanographicNumber, validSelectedDate)
        : null;

    const workingCollaboratorsDaily = !mecanographicNumber
      ? this.getAllShiftsForDate(validSelectedDate)
          .filter(s => s.shiftStatus === 'TRABALHO')
          .map(shift => {
            const dayTasks = this.getTasks({
              date: validSelectedDate,
              mecanographicNumber: shift.collaboratorNumber,
            });
            const totalTasks = dayTasks.length;
            const completedTasks = dayTasks.filter(t => t.status === 'FEITA').length;
            const notDoneTasks = dayTasks.filter(t => t.status === 'NAO_FEITA').length;
            const pendingTasks = dayTasks.filter(t => t.status === 'POR_ASSINALAR').length;
            const completionRate = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

            return {
              mecanographicNumber: shift.collaboratorNumber,
              name: shift.collaboratorName,
              mealTime: shift.mealTime,
              totalTasks,
              completedTasks,
              notDoneTasks,
              pendingTasks,
              completionRate,
              ipScore: this.getCollaboratorIpScore(shift.collaboratorNumber, validSelectedDate),
            };
          })
          .sort((a, b) => a.name.localeCompare(b.name, 'pt'))
      : undefined;

    const result: TaskPerformanceResponse = {
      collaboratorNumber: targetColab?.mecanographicNumber,
      collaboratorName: targetColab?.name,
      role: targetColab?.role,
      currentWeek,
      selectedWeek,
      ipScore,
      workingCollaboratorsDaily,
    };

    if (this.performanceCache.size >= 64) {
      const oldestKey = this.performanceCache.keys().next().value;
      if (oldestKey) this.performanceCache.delete(oldestKey);
    }
    this.performanceCache.set(cacheKey, result);
    return result;
  }

  // ==================== VENDAS DE DEZEMBRO 2026 & POP-UP DIÁRIO ====================

  public getSalesDashboard(): SalesDashboardSummary {
    const todayLisbonStr = getLisbonDateTimeParts().dateStr;
    return buildSalesDashboardSummary(this.store.salesEntries || [], todayLisbonStr);
  }

  private parseSalesAmount(rawAmount: unknown): number | null {
    if (typeof rawAmount === 'number') {
      return Number.isFinite(rawAmount) ? Math.round((rawAmount + Number.EPSILON) * 100) / 100 : null;
    }
    if (typeof rawAmount === 'string') {
      let cleaned = rawAmount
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
      const parsed = Number(cleaned);
      if (!Number.isFinite(parsed)) return null;
      return Math.round((parsed + Number.EPSILON) * 100) / 100;
    }
    return null;
  }

  public async upsertDailySalesEntry(
    date: string,
    rawAmount: unknown,
    author: Collaborator
  ): Promise<{ success: boolean; error?: string; entry?: DailySalesEntry; dashboard?: SalesDashboardSummary }> {
    const normalizedDate = String(date || '').trim();
    if (!/^2026-12-(0[1-9]|[12]\d|3[01])$/.test(normalizedDate)) {
      return {
        success: false,
        error: 'Selecione um dia válido de Dezembro de 2026 (01/12/2026 a 31/12/2026).',
      };
    }

    const amount = this.parseSalesAmount(rawAmount);
    if (amount === null || Math.abs(amount) > 100_000_000) {
      return {
        success: false,
        error: 'Introduza um valor de vendas válido em euros (EUR).',
      };
    }

    const now = new Date().toISOString();
    const docId = `sales-day-${normalizedDate}`;
    const existingIdx = this.store.salesEntries.findIndex(e => e.date === normalizedDate);
    const entry: DailySalesEntry = {
      id: docId,
      docType: 'SALES_ENTRY',
      date: normalizedDate,
      amount,
      updatedAt: now,
      updatedByNumber: author.mecanographicNumber,
      updatedByName: author.name,
    };

    if (existingIdx >= 0) {
      this.store.salesEntries[existingIdx] = entry;
    } else {
      this.store.salesEntries.push(entry);
      this.store.salesEntries.sort((a, b) => a.date.localeCompare(b.date));
    }

    const [y, m, d] = normalizedDate.split('-');
    this.logAudit(
      author.mecanographicNumber,
      author.name,
      'REGISTAR_VENDAS',
      'Vendas',
      `Vendas de ${d}/${m}/${y} registadas: ${amount.toLocaleString('pt-PT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`
    );

    this.save();
    await this.waitBrieflyForFirestore(this.persistToFirestore('statistics', entry.id, entry));

    return {
      success: true,
      entry,
      dashboard: this.getSalesDashboard(),
    };
  }

  public async deleteDailySalesEntry(
    date: string,
    author: Collaborator
  ): Promise<{ success: boolean; error?: string; dashboard?: SalesDashboardSummary }> {
    const normalizedDate = String(date || '').trim();
    const existingIdx = this.store.salesEntries.findIndex(e => e.date === normalizedDate);
    if (existingIdx < 0) {
      return { success: false, error: 'Não existe registo de vendas para esse dia.' };
    }

    const removed = this.store.salesEntries[existingIdx];
    this.store.salesEntries.splice(existingIdx, 1);

    const [y, m, d] = normalizedDate.split('-');
    this.logAudit(
      author.mecanographicNumber,
      author.name,
      'APAGAR_VENDAS',
      'Vendas',
      `Registo de vendas de ${d}/${m}/${y} (${removed.amount.toLocaleString('pt-PT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €) removido`
    );

    this.save();
    await this.waitBrieflyForFirestore(this.removeFromFirestore('statistics', removed.id || `sales-day-${normalizedDate}`));

    return {
      success: true,
      dashboard: this.getSalesDashboard(),
    };
  }

  public getSalesPopupForUser(
    user: Collaborator,
    preview = false,
    includeLatest = false
  ): SalesPopupResponse {
    const dashboard = this.getSalesDashboard();
    const popup = buildCollaboratorSalesPopupData(dashboard);

    if (!popup) {
      return { shouldShow: false, popup: null };
    }

    if ((user.role === 'ADMIN' || user.role === 'ADMIN_2') && (preview || includeLatest)) {
      return { shouldShow: false, popup };
    }

    if (user.role !== 'COLABORADOR') {
      return { shouldShow: false, popup: null };
    }

    const ack = (this.store.salesPopupAcks || []).find(
      a => a.mecanographicNumber === user.mecanographicNumber
    );
    const alreadySeen =
      Boolean(ack) &&
      ack!.lastSeenSaleDate === popup.saleDate &&
      ack!.lastSeenSaleUpdatedAt === popup.saleUpdatedAt;

    return {
      shouldShow: !alreadySeen,
      popup: includeLatest || !alreadySeen ? popup : null,
    };
  }

  public async acknowledgeSalesPopup(
    user: Collaborator,
    saleDate: string,
    saleUpdatedAt: string
  ): Promise<{ success: boolean }> {
    const normalizedDate = String(saleDate || '').trim();
    const normalizedUpdatedAt = String(saleUpdatedAt || '').trim();
    if (!normalizedDate) {
      return { success: false };
    }

    const now = new Date().toISOString();
    const docId = `sales-ack-${user.mecanographicNumber}`;
    const ack: SalesPopupAck = {
      id: docId,
      docType: 'SALES_POPUP_ACK',
      mecanographicNumber: user.mecanographicNumber,
      lastSeenSaleDate: normalizedDate,
      lastSeenSaleUpdatedAt: normalizedUpdatedAt,
      seenAt: now,
    };

    const existingIdx = this.store.salesPopupAcks.findIndex(
      a => a.mecanographicNumber === user.mecanographicNumber
    );
    if (existingIdx >= 0) {
      this.store.salesPopupAcks[existingIdx] = ack;
    } else {
      this.store.salesPopupAcks.push(ack);
    }

    this.save();
    await this.waitBrieflyForFirestore(this.persistToFirestore('statistics', ack.id, ack));
    return { success: true };
  }

  // ---------------- FÉRIAS 2027 ----------------

  private ensureDefaultCollaboratorVacationProfiles(): boolean {
    let modified = false;
    for (const c of this.store.collaborators || []) {
      // Vínculo e definições de férias de secção não são aplicáveis a ADMIN, ADMIN_2 e GESTOR_STOCKS_PDE
      if (c.role !== 'COLABORADOR') {
        if (
          c.contractType !== undefined ||
          c.vacationShift !== undefined ||
          c.restCycleWeek1Index !== undefined ||
          c.vacationDaysEntitlement !== undefined ||
          c.vacationRestDayOverrides2027 !== undefined
        ) {
          delete c.contractType;
          delete c.vacationShift;
          delete c.restCycleWeek1Index;
          delete c.vacationDaysEntitlement;
          delete c.vacationRestDayOverrides2027;
          delete (c as any).vacationCycleManualOverride;
          modified = true;
        }
        continue;
      }

      const def = findDefaultVacationProfile(c);
      if (def) {
        if (c.contractType === undefined) {
          c.contractType = def.contractType;
          modified = true;
        }
        if (c.vacationShift === undefined) {
          c.vacationShift = def.shift;
          modified = true;
        }
        if (c.restCycleWeek1Index === undefined) {
          c.restCycleWeek1Index = def.restCycleWeek1Index;
          modified = true;
        } else if (
          c.mecanographicNumber === '50813' &&
          c.restCycleWeek1Index === 3 &&
          !(c as any).vacationCycleManualOverride
        ) {
          // Correção solicitada: na semana de 04/01/2027 o Henrique Sousa folga Segunda e Terça (índice 4)
          c.restCycleWeek1Index = 4;
          modified = true;
          syncDocument('collaborators', c.id, c);
        }
        if (c.vacationDaysEntitlement === undefined) {
          c.vacationDaysEntitlement = def.entitledDays;
          modified = true;
        }
      } else if (c.contractType === undefined) {
        c.contractType = 'CONTRATO';
        modified = true;
      }
    }
    return modified;
  }

  public async updateCollaboratorVacationSettings(
    id: string,
    updates: {
      contractType?: ContractType;
      vacationShift?: VacationShift;
      restCycleWeek1Index?: number;
      vacationDaysEntitlement?: number;
    },
    author: Collaborator
  ): Promise<{ success: boolean; error?: string; collaborator?: Collaborator }> {
    const target = this.store.collaborators.find(c => c.id === id);
    if (!target) {
      return { success: false, error: 'Colaborador não encontrado.' };
    }
    if (target.role !== 'COLABORADOR') {
      return {
        success: false,
        error: 'O vínculo não é aplicável a perfis Administrador, Administrador 2 ou Gestor Stocks & PDE.',
      };
    }

    const changes: string[] = [];

    if (updates.contractType !== undefined) {
      if (updates.contractType !== 'EFETIVO' && updates.contractType !== 'CONTRATO') {
        return { success: false, error: 'Tipo de vínculo inválido (Efetivo ou Contrato).' };
      }
      if (target.contractType !== updates.contractType) {
        changes.push(`Vínculo: ${target.contractType || '—'} -> ${updates.contractType}`);
        target.contractType = updates.contractType;
      }
      if (updates.contractType === 'EFETIVO') {
        const def = findDefaultVacationProfile(target);
        if (!target.vacationShift) target.vacationShift = def?.shift || 'MANHA';
        if (target.restCycleWeek1Index === undefined) {
          target.restCycleWeek1Index = def?.restCycleWeek1Index ?? 0;
        }
        if (target.vacationDaysEntitlement === undefined) {
          target.vacationDaysEntitlement = def?.entitledDays ?? DEFAULT_VACATION_ENTITLEMENT;
        }
      }
    }

    if (updates.vacationShift !== undefined) {
      if (updates.vacationShift !== 'MANHA' && updates.vacationShift !== 'TARDE') {
        return { success: false, error: 'Turno inválido (Manhã ou Tarde).' };
      }
      if (target.vacationShift !== updates.vacationShift) {
        changes.push(`Turno férias: ${target.vacationShift || '—'} -> ${updates.vacationShift}`);
        target.vacationShift = updates.vacationShift;
        // Atualizar o turno nos períodos existentes do colaborador em 2027
        (this.store.vacationPeriods || []).forEach(p => {
          if (p.year === VACATION_YEAR && p.mecanographicNumber === target.mecanographicNumber) {
            p.shift = updates.vacationShift!;
            p.updatedAt = new Date().toISOString();
            syncDocument('statistics', p.id, { ...p, docType: 'VACATION_PERIOD' });
          }
        });
      }
    }

    if (updates.restCycleWeek1Index !== undefined) {
      const idx = Number(updates.restCycleWeek1Index);
      if (!Number.isInteger(idx) || idx < 0 || idx > 5) {
        return { success: false, error: 'Ciclo de folga inicial inválido (0 a 5).' };
      }
      if (target.restCycleWeek1Index !== idx) {
        changes.push(
          `Folga semana 1: ${REST_CYCLE_SEQUENCE[idx]?.label || idx}`
        );
        target.restCycleWeek1Index = idx;
        (target as any).vacationCycleManualOverride = true;
        delete target.vacationRestDayOverrides2027;
      }
    }

    if (updates.vacationDaysEntitlement !== undefined) {
      const days = Number(updates.vacationDaysEntitlement);
      if (!Number.isInteger(days) || days < MIN_VACATION_ENTITLEMENT || days > MAX_VACATION_ENTITLEMENT) {
        return {
          success: false,
          error: `Os dias de férias devem ser um número inteiro entre ${MIN_VACATION_ENTITLEMENT} e ${MAX_VACATION_ENTITLEMENT}.`,
        };
      }
      const alreadyBooked = (this.store.vacationPeriods || [])
        .filter(p => p.year === VACATION_YEAR && p.mecanographicNumber === target.mecanographicNumber)
        .reduce((acc, p) => acc + p.daysCount, 0);
      if (days < alreadyBooked) {
        return {
          success: false,
          error: `${target.name} já tem ${alreadyBooked} dias marcados em 2027. Não pode reduzir o direito para ${days} dias sem remover primeiro um período.`,
        };
      }
      if (target.vacationDaysEntitlement !== days) {
        changes.push(`Direito férias 2027: ${target.vacationDaysEntitlement ?? DEFAULT_VACATION_ENTITLEMENT} -> ${days} dias`);
        target.vacationDaysEntitlement = days;
      }
    }

    target.updatedAt = new Date().toISOString();
    if (changes.length > 0) {
      this.logAudit(
        author.mecanographicNumber,
        author.name,
        'CONFIGURAR_FERIAS_COLABORADOR',
        'Férias',
        `${target.name} (${target.mecanographicNumber}): ${changes.join(' · ')}`
      );
    }
    this.save();
    await this.waitBrieflyForFirestore(this.persistToFirestore('collaborators', target.id, target));
    return { success: true, collaborator: target };
  }

  private buildVacationCollaboratorSummary(colab: Collaborator): VacationCollaboratorSummary {
    const def = findDefaultVacationProfile(colab);
    const shift: VacationShift = colab.vacationShift || def?.shift || 'MANHA';
    const restCycleWeek1Index =
      typeof colab.restCycleWeek1Index === 'number' &&
      colab.restCycleWeek1Index >= 0 &&
      colab.restCycleWeek1Index <= 5
        ? colab.restCycleWeek1Index
        : def?.restCycleWeek1Index ?? 0;
    const entitledDays =
      typeof colab.vacationDaysEntitlement === 'number' && Number.isInteger(colab.vacationDaysEntitlement)
        ? colab.vacationDaysEntitlement
        : DEFAULT_VACATION_ENTITLEMENT;

    const periods = (this.store.vacationPeriods || [])
      .filter(p => p.year === VACATION_YEAR && p.mecanographicNumber === colab.mecanographicNumber)
      .sort((a, b) => a.phase - b.phase || a.startDate.localeCompare(b.startDate));

    const bookedDays = periods.reduce((acc, p) => acc + p.daysCount, 0);
    const remainingDays = Math.max(0, entitledDays - bookedDays);
    const hasTenDayPeriod = periods.some(p => p.daysCount >= 10);
    const hasSummerPeriod = periods.some(p => p.isSummerPeriod);

    const restDayOverrides = colab.vacationRestDayOverrides2027;
    const carryOverPeriods = getCarryOverVacationPeriodsForCollaborator(
      colab,
      restCycleWeek1Index,
      restDayOverrides
    );
    const monthlyShiftOverrides = getMonthlyShiftOverridesForCollaborator(colab);
    const restDays2027 = computeAllRestDaysForYear(
      VACATION_YEAR,
      restCycleWeek1Index,
      restDayOverrides
    );
    const movedRestDays2027 = computeMovedRestDaysForYear(
      VACATION_YEAR,
      restCycleWeek1Index,
      restDayOverrides
    );

    return {
      id: colab.id,
      mecanographicNumber: colab.mecanographicNumber,
      name: colab.name,
      role: colab.role,
      contractType: colab.contractType || 'CONTRATO',
      shift,
      ...(monthlyShiftOverrides ? { monthlyShiftOverrides } : {}),
      restCycleWeek1Index,
      restCycleWeek1Label: REST_CYCLE_SEQUENCE[restCycleWeek1Index]?.label || 'Sábado e Domingo',
      entitledDays,
      bookedDays,
      remainingDays,
      hasTenDayPeriod,
      hasSummerPeriod,
      periods,
      carryOverPeriods,
      restDays2027,
      ...(movedRestDays2027.length > 0 ? { movedRestDays2027 } : {}),
    };
  }

  public getVacationOverview(viewer: Collaborator): VacationOverviewResponse {
    const todayDate = getLisbonDateTimeParts().dateStr;
    const activePhase = getActiveVacationPhase(todayDate);

    const effectiveCollaborators = (this.store.collaborators || [])
      .filter(c => c.status === 'ATIVO' && c.role === 'COLABORADOR' && c.contractType === 'EFETIVO')
      .map(c => this.buildVacationCollaboratorSummary(c))
      .sort((a, b) => {
        if (a.shift !== b.shift) return a.shift === 'MANHA' ? -1 : 1;
        return a.name.localeCompare(b.name, 'pt');
      });

    const periods = (this.store.vacationPeriods || [])
      .filter(p => p.year === VACATION_YEAR)
      .sort((a, b) => a.startDate.localeCompare(b.startDate));

    const currentUserSummary =
      effectiveCollaborators.find(c => c.mecanographicNumber === viewer.mecanographicNumber) || null;

    let canBookNow = false;
    let canBookReason: string | undefined = undefined;

    if (viewer.role === 'ADMIN') {
      canBookNow = true;
    } else if (!currentUserSummary) {
      canBookNow = false;
      canBookReason = 'A marcação de férias para 2027 aplica-se apenas a colaboradores efetivos.';
    } else if (!activePhase) {
      canBookNow = false;
      const nextPhase = VACATION_PHASES_2027.find(p => todayDate < p.startDate);
      if (nextPhase) {
        canBookReason = `A ${nextPhase.label} abre a ${formatDatePtShort(nextPhase.startDate)}.`;
      } else {
        canBookReason = 'As 3 fases de marcação de férias de 2027 encontram-se encerradas.';
      }
    } else if (currentUserSummary.remainingDays <= 0) {
      canBookNow = false;
      canBookReason = `Já tem todos os ${currentUserSummary.entitledDays} dias de férias de 2027 marcados.`;
    } else if (currentUserSummary.periods.some(p => p.phase === activePhase.phase)) {
      canBookNow = false;
      canBookReason = `Já marcou o seu período da ${activePhase.label}.`;
    } else {
      canBookNow = true;
    }

    return {
      year: VACATION_YEAR,
      todayDate,
      activePhase,
      phases: [...VACATION_PHASES_2027],
      holidays: [...PORTUGAL_HOLIDAYS_2027],
      easterBlockedRange: { ...EASTER_BLOCKED_RANGE },
      quinzenas: [...QUINZENAS_2027],
      collaborators: effectiveCollaborators,
      periods,
      currentUserSummary,
      canBookNow,
      canBookReason,
    };
  }

  public getVacationPopupForUser(
    user: Collaborator,
    previewPhase?: VacationPhaseNumber,
    previewCollaboratorNumber?: string
  ): VacationPopupResponse {
    const todayDate = getLisbonDateTimeParts().dateStr;
    const overview = this.getVacationOverview(user);

    // Pré-visualização de Administrador (permite ver o pop-up de qualquer fase e qualquer colaborador efetivo)
    if (user.role === 'ADMIN' && previewPhase) {
      const phaseCfg = getPhaseConfig(previewPhase);
      const targetSummary =
        (previewCollaboratorNumber
          ? overview.collaborators.find(c => c.mecanographicNumber === previewCollaboratorNumber)
          : undefined) ||
        overview.collaborators[0] ||
        null;
      return {
        shouldShow: Boolean(targetSummary),
        phase: phaseCfg,
        todayDate,
        collaborator: targetSummary,
        overview,
      };
    }

    const activePhase = overview.activePhase;
    const summary = overview.currentUserSummary;

    if (!activePhase || !summary) {
      return { shouldShow: false, phase: activePhase, todayDate, collaborator: summary };
    }

    // Já marcou nesta fase ou não tem dias por marcar (Fase 3 só aparece a quem ainda tem dias!)
    if (summary.remainingDays <= 0 || summary.periods.some(p => p.phase === activePhase.phase)) {
      return { shouldShow: false, phase: activePhase, todayDate, collaborator: summary };
    }

    // Verificar se já fechou o pop-up HOJE (aparece no primeiro login de cada dia durante a fase)
    const ack = (this.store.vacationPopupAcks || []).find(
      a => a.year === VACATION_YEAR && a.mecanographicNumber === user.mecanographicNumber
    );
    const alreadyDismissedToday =
      Boolean(ack) && ack!.phase === activePhase.phase && ack!.lastSeenDate === todayDate;

    return {
      shouldShow: !alreadyDismissedToday,
      phase: activePhase,
      todayDate,
      collaborator: summary,
      overview: !alreadyDismissedToday ? overview : undefined,
    };
  }

  public async acknowledgeVacationPopup(
    user: Collaborator,
    phase: VacationPhaseNumber
  ): Promise<{ success: boolean }> {
    const todayDate = getLisbonDateTimeParts().dateStr;
    const now = new Date().toISOString();
    const docId = `vac-ack-${user.mecanographicNumber}-${VACATION_YEAR}`;
    const ack: VacationPopupAck = {
      id: docId,
      docType: 'VACATION_POPUP_ACK',
      year: VACATION_YEAR,
      mecanographicNumber: user.mecanographicNumber,
      phase,
      lastSeenDate: todayDate,
      seenAt: now,
    };

    const idx = (this.store.vacationPopupAcks || []).findIndex(
      a => a.year === VACATION_YEAR && a.mecanographicNumber === user.mecanographicNumber
    );
    if (idx >= 0) {
      this.store.vacationPopupAcks[idx] = ack;
    } else {
      this.store.vacationPopupAcks.push(ack);
    }

    this.save();
    await this.waitBrieflyForFirestore(this.persistToFirestore('statistics', ack.id, ack));
    return { success: true };
  }

  public async bookVacationPeriod(
    payload: {
      collaboratorNumber?: string;
      phase: VacationPhaseNumber;
      quinzenaId?: string;
      startDate?: string;
      requestedDays: number;
    },
    actor: Collaborator
  ): Promise<{
    success: boolean;
    error?: string;
    period?: VacationPeriod;
    overview?: VacationOverviewResponse;
  }> {
    const isAdmin = actor.role === 'ADMIN';
    const targetNumber =
      isAdmin && payload.collaboratorNumber
        ? String(payload.collaboratorNumber).trim()
        : actor.mecanographicNumber;

    if (!isAdmin && targetNumber !== actor.mecanographicNumber) {
      return { success: false, error: 'Só pode marcar férias para o seu próprio perfil.' };
    }

    const colab = this.store.collaborators.find(
      c => c.mecanographicNumber === targetNumber && c.status === 'ATIVO'
    );
    if (!colab) {
      return { success: false, error: 'Colaborador não encontrado ou inativo.' };
    }

    const phaseNum = Number(payload.phase) as VacationPhaseNumber;
    if (phaseNum !== 1 && phaseNum !== 2 && phaseNum !== 3) {
      return { success: false, error: 'Fase de marcação inválida (1, 2 ou 3).' };
    }

    const summary = this.buildVacationCollaboratorSummary(colab);
    const todayDate = getLisbonDateTimeParts().dateStr;

    const validation = validateVacationBooking({
      collaborator: {
        id: colab.id,
        mecanographicNumber: colab.mecanographicNumber,
        name: colab.name,
        contractType: summary.contractType,
        shift: summary.shift,
        restCycleWeek1Index: summary.restCycleWeek1Index,
        restDayOverrides: colab.vacationRestDayOverrides2027,
        entitledDays: summary.entitledDays,
      },
      phase: phaseNum,
      quinzenaId: payload.quinzenaId ? String(payload.quinzenaId).trim() : undefined,
      startDate: payload.startDate ? String(payload.startDate).trim() : undefined,
      requestedDays: Number(payload.requestedDays),
      existingPeriodsAll: this.store.vacationPeriods || [],
      todayLisbonDate: todayDate,
      isAdminOverride: isAdmin,
    });

    if (!validation.valid || !validation.computed) {
      return { success: false, error: validation.error || 'Marcação de férias inválida.' };
    }

    const now = new Date().toISOString();
    const newPeriod: VacationPeriod = {
      id: `vac-period-${colab.mecanographicNumber}-${VACATION_YEAR}-p${phaseNum}-${Date.now()}`,
      docType: 'VACATION_PERIOD',
      year: VACATION_YEAR,
      phase: phaseNum,
      collaboratorId: colab.id,
      mecanographicNumber: colab.mecanographicNumber,
      collaboratorName: colab.name,
      shift: summary.shift,
      quinzenaId: validation.computed.quinzenaId,
      quinzenaLabel: validation.computed.quinzenaLabel,
      startDate: validation.computed.startDate,
      endDate: validation.computed.endDate,
      vacationDates: validation.computed.vacationDates,
      daysCount: validation.computed.vacationDates.length,
      isSummerPeriod: validation.computed.isSummerPeriod,
      createdAt: now,
      createdByNumber: actor.mecanographicNumber,
      createdByName: actor.name,
      updatedAt: now,
    };

    this.store.vacationPeriods.push(newPeriod);
    this.store.vacationPeriods.sort((a, b) => a.startDate.localeCompare(b.startDate));

    this.logAudit(
      actor.mecanographicNumber,
      actor.name,
      'MARCAR_FERIAS',
      'Férias',
      `${colab.name} (${colab.mecanographicNumber}) · Fase ${phaseNum}: ${formatDatePtShort(newPeriod.startDate)} a ${formatDatePtShort(newPeriod.endDate)} (${newPeriod.daysCount} dias úteis)`
    );

    this.save();
    await this.waitBrieflyForFirestore(
      this.persistToFirestore('statistics', newPeriod.id, newPeriod)
    );

    return {
      success: true,
      period: newPeriod,
      overview: this.getVacationOverview(actor),
    };
  }

  public async updateVacationPeriod(
    periodId: string,
    payload: {
      phase: VacationPhaseNumber;
      quinzenaId?: string;
      startDate?: string;
      requestedDays: number;
    },
    actor: Collaborator
  ): Promise<{
    success: boolean;
    error?: string;
    period?: VacationPeriod;
    overview?: VacationOverviewResponse;
  }> {
    if (actor.role !== 'ADMIN') {
      return { success: false, error: 'Apenas o Administrador pode editar períodos de férias.' };
    }

    const idx = (this.store.vacationPeriods || []).findIndex(p => p.id === periodId);
    if (idx < 0) {
      return { success: false, error: 'Período de férias não encontrado.' };
    }

    const existing = this.store.vacationPeriods[idx];
    const colab = this.store.collaborators.find(
      c => c.mecanographicNumber === existing.mecanographicNumber && c.status === 'ATIVO'
    );
    if (!colab) {
      return { success: false, error: 'Colaborador não encontrado ou inativo.' };
    }

    const phaseNum = Number(payload.phase) as VacationPhaseNumber;
    if (phaseNum !== 1 && phaseNum !== 2 && phaseNum !== 3) {
      return { success: false, error: 'Fase de marcação inválida (1, 2 ou 3).' };
    }

    const summary = this.buildVacationCollaboratorSummary(colab);
    const todayDate = getLisbonDateTimeParts().dateStr;

    const validation = validateVacationBooking({
      collaborator: {
        id: colab.id,
        mecanographicNumber: colab.mecanographicNumber,
        name: colab.name,
        contractType: summary.contractType,
        shift: summary.shift,
        restCycleWeek1Index: summary.restCycleWeek1Index,
        restDayOverrides: colab.vacationRestDayOverrides2027,
        entitledDays: summary.entitledDays,
      },
      phase: phaseNum,
      quinzenaId: payload.quinzenaId ? String(payload.quinzenaId).trim() : undefined,
      startDate: payload.startDate ? String(payload.startDate).trim() : undefined,
      requestedDays: Number(payload.requestedDays),
      existingPeriodsAll: this.store.vacationPeriods || [],
      excludePeriodId: periodId,
      todayLisbonDate: todayDate,
      isAdminOverride: true,
    });

    if (!validation.valid || !validation.computed) {
      return { success: false, error: validation.error || 'Alteração de período de férias inválida.' };
    }

    const previousRange = `${formatDatePtShort(existing.startDate)} a ${formatDatePtShort(existing.endDate)} (${existing.daysCount}d)`;
    const now = new Date().toISOString();

    const updatedPeriod: VacationPeriod = {
      ...existing,
      phase: phaseNum,
      shift: summary.shift,
      quinzenaId: validation.computed.quinzenaId,
      quinzenaLabel: validation.computed.quinzenaLabel,
      startDate: validation.computed.startDate,
      endDate: validation.computed.endDate,
      vacationDates: validation.computed.vacationDates,
      daysCount: validation.computed.vacationDates.length,
      isSummerPeriod: validation.computed.isSummerPeriod,
      updatedAt: now,
    };

    this.store.vacationPeriods[idx] = updatedPeriod;
    this.store.vacationPeriods.sort((a, b) => a.startDate.localeCompare(b.startDate));

    this.logAudit(
      actor.mecanographicNumber,
      actor.name,
      'EDITAR_FERIAS',
      'Férias',
      `${colab.name} (${colab.mecanographicNumber}) · Fase ${phaseNum}: ${previousRange} -> ${formatDatePtShort(updatedPeriod.startDate)} a ${formatDatePtShort(updatedPeriod.endDate)} (${updatedPeriod.daysCount} dias úteis)`
    );

    this.save();
    await this.waitBrieflyForFirestore(
      this.persistToFirestore('statistics', updatedPeriod.id, updatedPeriod)
    );

    return {
      success: true,
      period: updatedPeriod,
      overview: this.getVacationOverview(actor),
    };
  }

  public async deleteVacationPeriod(
    periodId: string,
    actor: Collaborator
  ): Promise<{ success: boolean; error?: string; overview?: VacationOverviewResponse }> {
    if (actor.role !== 'ADMIN') {
      return { success: false, error: 'Apenas o Administrador pode eliminar períodos de férias.' };
    }

    const idx = (this.store.vacationPeriods || []).findIndex(p => p.id === periodId);
    if (idx < 0) {
      return { success: false, error: 'Período de férias não encontrado.' };
    }

    const period = this.store.vacationPeriods[idx];
    this.store.vacationPeriods.splice(idx, 1);

    this.logAudit(
      actor.mecanographicNumber,
      actor.name,
      'ELIMINAR_FERIAS',
      'Férias',
      `Removido período de férias de ${period.collaboratorName} (${period.mecanographicNumber}) · Fase ${period.phase}: ${formatDatePtShort(period.startDate)} a ${formatDatePtShort(period.endDate)} (${period.daysCount} dias)`
    );

    this.save();
    await this.waitBrieflyForFirestore(this.removeFromFirestore('statistics', period.id));

    return {
      success: true,
      overview: this.getVacationOverview(actor),
    };
  }

  public async toggleCollaboratorVacationDay(
    collaboratorNumber: string,
    date: string,
    actor: Collaborator
  ): Promise<{
    success: boolean;
    error?: string;
    action?: 'ADD' | 'REMOVE';
    collaboratorNumber?: string;
    date?: string;
    overview?: VacationOverviewResponse;
  }> {
    if (actor.role !== 'ADMIN') {
      return {
        success: false,
        error: 'Apenas o Administrador pode marcar ou ajustar férias diretamente no calendário.',
      };
    }

    const normalizedNum = String(collaboratorNumber || '').trim();
    const normalizedDate = String(date || '').trim();

    const colab = this.store.collaborators.find(
      c => c.mecanographicNumber === normalizedNum && c.status === 'ATIVO'
    );
    if (!colab) {
      return { success: false, error: 'Colaborador não encontrado ou inativo.' };
    }

    const summary = this.buildVacationCollaboratorSummary(colab);
    const validation = validateCollaboratorToggleDay({
      collaborator: {
        id: colab.id,
        mecanographicNumber: colab.mecanographicNumber,
        name: colab.name,
        contractType: summary.contractType,
        shift: summary.shift,
        restCycleWeek1Index: summary.restCycleWeek1Index,
        restDayOverrides: colab.vacationRestDayOverrides2027,
        entitledDays: summary.entitledDays,
      },
      date: normalizedDate,
      existingPeriodsAll: this.store.vacationPeriods || [],
    });

    if (!validation.valid || !validation.action || !validation.blocks) {
      return {
        success: false,
        error: validation.error || 'Não foi possível atualizar o dia de férias selecionado.',
      };
    }

    const allPeriods = this.store.vacationPeriods || [];
    const otherPeriods = allPeriods.filter(
      p => !(p.year === VACATION_YEAR && p.mecanographicNumber === colab.mecanographicNumber)
    );
    const existingOwnPeriods = allPeriods.filter(
      p => p.year === VACATION_YEAR && p.mecanographicNumber === colab.mecanographicNumber
    );

    const blocks = validation.blocks;
    const matchedByBlockIdx = new Map<number, VacationPeriod>();
    const usedExistingIds = new Set<string>();

    // Emparelhar cada bloco contínuo com o período existente com maior sobreposição de datas
    const pairCandidates: Array<{ blockIdx: number; period: VacationPeriod; overlap: number }> = [];
    blocks.forEach((block, blockIdx) => {
      const blockDateSet = new Set(block.vacationDates);
      for (const existing of existingOwnPeriods) {
        let overlap = 0;
        for (const d of existing.vacationDates || []) {
          if (blockDateSet.has(d)) overlap += 1;
        }
        if (overlap > 0) {
          pairCandidates.push({ blockIdx, period: existing, overlap });
        }
      }
    });

    pairCandidates.sort(
      (a, b) =>
        b.overlap - a.overlap ||
        a.period.phase - b.period.phase ||
        a.period.startDate.localeCompare(b.period.startDate)
    );

    for (const cand of pairCandidates) {
      if (matchedByBlockIdx.has(cand.blockIdx)) continue;
      if (usedExistingIds.has(cand.period.id)) continue;
      matchedByBlockIdx.set(cand.blockIdx, cand.period);
      usedExistingIds.add(cand.period.id);
    }

    const usedPhases = new Set<VacationPhaseNumber>();
    for (const matched of matchedByBlockIdx.values()) {
      usedPhases.add(matched.phase);
    }
    const availablePhases: VacationPhaseNumber[] = ([1, 2, 3] as VacationPhaseNumber[]).filter(
      ph => !usedPhases.has(ph)
    );

    const now = new Date().toISOString();
    const nowTs = Date.now();
    const nextOwnPeriods: VacationPeriod[] = blocks.map((block, blockIdx) => {
      const matched = matchedByBlockIdx.get(blockIdx);
      const phase: VacationPhaseNumber = matched
        ? matched.phase
        : availablePhases.shift() || 3;

      const keepQuinzena = phase === 1 || phase === 2;
      const quinzenaId = keepQuinzena ? block.quinzenaId : undefined;
      const quinzenaLabel = keepQuinzena ? block.quinzenaLabel : undefined;

      return {
        id: matched
          ? matched.id
          : `vac-period-${colab.mecanographicNumber}-${VACATION_YEAR}-p${phase}-${nowTs}-${blockIdx}`,
        docType: 'VACATION_PERIOD',
        year: VACATION_YEAR,
        phase,
        collaboratorId: colab.id,
        mecanographicNumber: colab.mecanographicNumber,
        collaboratorName: colab.name,
        shift: summary.shift,
        quinzenaId,
        quinzenaLabel,
        startDate: block.startDate,
        endDate: block.endDate,
        vacationDates: block.vacationDates,
        daysCount: block.daysCount,
        isSummerPeriod: block.isSummerPeriod,
        createdAt: matched ? matched.createdAt : now,
        createdByNumber: matched ? matched.createdByNumber : actor.mecanographicNumber,
        createdByName: matched ? matched.createdByName : actor.name,
        updatedAt: now,
      };
    });

    const nextIds = new Set(nextOwnPeriods.map(p => p.id));
    const removedPeriods = existingOwnPeriods.filter(p => !nextIds.has(p.id));

    this.store.vacationPeriods = [...otherPeriods, ...nextOwnPeriods].sort((a, b) =>
      a.startDate.localeCompare(b.startDate)
    );

    const actionVerb = validation.action === 'ADD' ? 'Marcado' : 'Removido';
    this.logAudit(
      actor.mecanographicNumber,
      actor.name,
      validation.action === 'ADD' ? 'MARCAR_FERIAS' : 'DESMARCAR_FERIAS',
      'Férias',
      `${actionVerb} dia ${formatDatePtShort(normalizedDate)} para ${colab.name} (${colab.mecanographicNumber}) via calendário · Total: ${validation.nextDates?.length || 0}/${summary.entitledDays} dias`
    );

    this.save();

    const firestoreOps: Array<Promise<unknown>> = [
      ...nextOwnPeriods.map(p => this.persistToFirestore('statistics', p.id, p)),
      ...removedPeriods.map(p => this.removeFromFirestore('statistics', p.id)),
    ];
    if (firestoreOps.length > 0) {
      await this.waitBrieflyForFirestore(Promise.all(firestoreOps), 300);
    }

    return {
      success: true,
      action: validation.action,
      collaboratorNumber: colab.mecanographicNumber,
      date: normalizedDate,
      overview: this.getVacationOverview(actor),
    };
  }

  public async moveCollaboratorRestDay(
    collaboratorNumber: string,
    fromDate: string,
    toDate: string,
    actor: Collaborator
  ): Promise<{
    success: boolean;
    error?: string;
    collaboratorNumber?: string;
    fromDate?: string;
    toDate?: string;
    isNowMoved?: boolean;
    overview?: VacationOverviewResponse;
  }> {
    if (actor.role !== 'ADMIN') {
      return {
        success: false,
        error: 'Apenas o Administrador pode alterar dias de folga no mapa de férias.',
      };
    }

    const normalizedNum = String(collaboratorNumber || '').trim();
    const normalizedFrom = String(fromDate || '').trim();
    const normalizedTo = String(toDate || '').trim();

    const colab = this.store.collaborators.find(
      c => c.mecanographicNumber === normalizedNum && c.status === 'ATIVO'
    );
    if (!colab) {
      return { success: false, error: 'Colaborador não encontrado ou inativo.' };
    }

    const summary = this.buildVacationCollaboratorSummary(colab);
    const validation = validateAndComputeMoveRestDay({
      collaborator: {
        id: colab.id,
        mecanographicNumber: colab.mecanographicNumber,
        name: colab.name,
        contractType: summary.contractType,
        restCycleWeek1Index: summary.restCycleWeek1Index,
        restDayOverrides: colab.vacationRestDayOverrides2027,
      },
      fromDate: normalizedFrom,
      toDate: normalizedTo,
      existingPeriodsAll: this.store.vacationPeriods || [],
    });

    if (!validation.valid || !validation.nextOverrides) {
      return {
        success: false,
        error: validation.error || 'Não foi possível mover a folga para o dia selecionado.',
      };
    }

    if (Object.keys(validation.nextOverrides).length > 0) {
      colab.vacationRestDayOverrides2027 = validation.nextOverrides;
    } else {
      delete colab.vacationRestDayOverrides2027;
    }
    colab.updatedAt = new Date().toISOString();

    this.logAudit(
      actor.mecanographicNumber,
      actor.name,
      'MOVER_FOLGA',
      'Férias',
      `Folga de ${colab.name} (${colab.mecanographicNumber}) alterada: ${formatDatePtShort(normalizedFrom)} -> ${formatDatePtShort(normalizedTo)}${validation.isNowMoved ? ' (fora do dia original)' : ' (reposta no dia original)'}`
    );

    this.save();
    await this.waitBrieflyForFirestore(
      this.persistToFirestore('collaborators', colab.id, colab),
      300
    );

    return {
      success: true,
      collaboratorNumber: colab.mecanographicNumber,
      fromDate: normalizedFrom,
      toDate: normalizedTo,
      isNowMoved: validation.isNowMoved,
      overview: this.getVacationOverview(actor),
    };
  }

  // ---------------- FÉRIAS CHF 2027 (Chefias Frescos Cascais) ----------------

  private getChfRecordsMap(): Map<string, ChfVacationRecord> {
    const map = new Map<string, ChfVacationRecord>();
    for (const r of this.store.chfVacationRecords || []) {
      if (r && r.memberId) {
        map.set(r.memberId, r);
      }
    }
    return map;
  }

  public getChfVacationOverview(viewer: Collaborator): ChfVacationOverviewResponse {
    const lisbon = getLisbonDateTimeParts();
    const recordsMap = this.getChfRecordsMap();
    const members = CHF_MEMBERS_2027.map(m => buildChfMemberSummary(m, recordsMap.get(m.id)));

    return {
      year: VACATION_YEAR,
      todayDate: lisbon.dateStr,
      allowedMinDate: CHF_VACATION_MIN_DATE,
      allowedMaxDate: CHF_VACATION_MAX_DATE,
      canEdit: viewer.role === 'ADMIN_2',
      holidays: PORTUGAL_HOLIDAYS_2027.map(h => ({ ...h })),
      easterBlockedRange: { ...EASTER_BLOCKED_RANGE },
      members,
    };
  }

  public async toggleChfVacationDay(
    memberId: string,
    date: string,
    actor: Collaborator
  ): Promise<{
    success: boolean;
    error?: string;
    action?: 'ADD' | 'REMOVE';
    memberId?: string;
    date?: string;
    overview?: ChfVacationOverviewResponse;
  }> {
    if (actor.role !== 'ADMIN_2') {
      return {
        success: false,
        error: 'Apenas o Administrador 2 pode marcar ou apagar dias de férias das chefias.',
      };
    }

    const member = findChfMember(memberId);
    if (!member) {
      return { success: false, error: 'Chefia não encontrada.' };
    }

    const recordsMap = this.getChfRecordsMap();
    const validation = validateChfToggleDay({
      member,
      date: String(date || '').trim(),
      recordsByMember: recordsMap,
    });

    if (!validation.valid || !validation.action || !validation.nextDates) {
      return {
        success: false,
        error: validation.error || 'Não foi possível atualizar o dia de férias selecionado.',
      };
    }

    const nowIso = new Date().toISOString();
    const existing = recordsMap.get(member.id);
    const docId = existing?.id || `chf-vac-${member.id}-${VACATION_YEAR}`;

    const updatedRecord: ChfVacationRecord = {
      id: docId,
      docType: 'CHF_VACATION_RECORD',
      year: VACATION_YEAR,
      memberId: member.id,
      entitledDays: existing?.entitledDays ?? member.defaultEntitlement,
      vacationDates: validation.nextDates,
      updatedAt: nowIso,
      updatedByNumber: actor.mecanographicNumber,
      updatedByName: actor.name,
    };

    this.store.chfVacationRecords = this.store.chfVacationRecords || [];
    const idx = this.store.chfVacationRecords.findIndex(r => r.memberId === member.id);
    if (idx >= 0) {
      this.store.chfVacationRecords[idx] = updatedRecord;
    } else {
      this.store.chfVacationRecords.push(updatedRecord);
    }

    this.logAudit(
      actor.mecanographicNumber,
      actor.name,
      validation.action === 'ADD' ? 'MARCAR_FERIAS_CHF' : 'DESMARCAR_FERIAS_CHF',
      'Férias CHF',
      `${validation.action === 'ADD' ? 'Marcado' : 'Removido'} dia ${formatDatePtShort(date)} para ${member.name} (total: ${updatedRecord.vacationDates.length}/${updatedRecord.entitledDays} dias úteis)`
    );

    this.save();
    await this.waitBrieflyForFirestore(
      this.persistToFirestore('statistics', updatedRecord.id, updatedRecord)
    );

    return {
      success: true,
      action: validation.action,
      memberId: member.id,
      date,
      overview: this.getChfVacationOverview(actor),
    };
  }

  public async updateChfMemberEntitlement(
    memberId: string,
    entitledDays: number,
    actor: Collaborator
  ): Promise<{
    success: boolean;
    error?: string;
    overview?: ChfVacationOverviewResponse;
  }> {
    if (actor.role !== 'ADMIN_2') {
      return {
        success: false,
        error: 'Apenas o Administrador 2 pode alterar os dias de direito de férias das chefias.',
      };
    }

    const member = findChfMember(memberId);
    if (!member) {
      return { success: false, error: 'Chefia não encontrada.' };
    }

    const parsed = Number(entitledDays);
    if (!Number.isInteger(parsed) || parsed < CHF_MIN_ENTITLEMENT || parsed > CHF_MAX_ENTITLEMENT) {
      return {
        success: false,
        error: `O direito de férias deve estar entre ${CHF_MIN_ENTITLEMENT} e ${CHF_MAX_ENTITLEMENT} dias úteis.`,
      };
    }

    const recordsMap = this.getChfRecordsMap();
    const existing = recordsMap.get(member.id);
    const bookedCount = existing ? existing.vacationDates.length : 0;

    if (parsed < bookedCount) {
      return {
        success: false,
        error: `${member.name} já tem ${bookedCount} dias úteis marcados. Não é possível reduzir o direito para ${parsed} dias.`,
      };
    }

    const nowIso = new Date().toISOString();
    const docId = existing?.id || `chf-vac-${member.id}-${VACATION_YEAR}`;
    const updatedRecord: ChfVacationRecord = {
      id: docId,
      docType: 'CHF_VACATION_RECORD',
      year: VACATION_YEAR,
      memberId: member.id,
      entitledDays: parsed,
      vacationDates: existing ? [...existing.vacationDates] : [],
      updatedAt: nowIso,
      updatedByNumber: actor.mecanographicNumber,
      updatedByName: actor.name,
    };

    this.store.chfVacationRecords = this.store.chfVacationRecords || [];
    const idx = this.store.chfVacationRecords.findIndex(r => r.memberId === member.id);
    if (idx >= 0) {
      this.store.chfVacationRecords[idx] = updatedRecord;
    } else {
      this.store.chfVacationRecords.push(updatedRecord);
    }

    this.logAudit(
      actor.mecanographicNumber,
      actor.name,
      'ATUALIZAR_DIREITO_FERIAS_CHF',
      'Férias CHF',
      `Alterado direito de férias de ${member.name} para ${parsed} dias úteis`
    );

    this.save();
    await this.waitBrieflyForFirestore(
      this.persistToFirestore('statistics', updatedRecord.id, updatedRecord)
    );

    return {
      success: true,
      overview: this.getChfVacationOverview(actor),
    };
  }

  // ---------------- INTEGRAÇÃO AUTOMÁTICA: GESTOR DE DATA R ----------------

  private normalizeMecanographicForMatch(raw?: string): string {
    if (!raw) return '';
    const trimmed = raw.trim();
    const digitsOnly = trimmed.replace(/\D+/g, '');
    if (digitsOnly) {
      return digitsOnly.replace(/^0+/, '') || '0';
    }
    return normalizeIntegrationText(trimmed);
  }

  private resolveCollaboratorForIntegration(
    mecanographicNumber?: string,
    collaboratorName?: string,
    candidateTasks?: DailyTask[]
  ): { mecanographicNumber?: string; name?: string } | null {
    const cleanMec = mecanographicNumber?.trim();
    const cleanName = collaboratorName?.trim();

    const findByMec = (mecCandidate: string) => {
      const exact = this.store.collaborators.find(
        c => c.mecanographicNumber.trim() === mecCandidate
      );
      if (exact) return exact;
      const normTarget = this.normalizeMecanographicForMatch(mecCandidate);
      if (!normTarget) return undefined;
      return this.store.collaborators.find(
        c => this.normalizeMecanographicForMatch(c.mecanographicNumber) === normTarget
      );
    };

    if (cleanMec) {
      const byMec = findByMec(cleanMec);
      if (byMec) {
        return { mecanographicNumber: byMec.mecanographicNumber, name: byMec.name };
      }
      return { mecanographicNumber: cleanMec, name: cleanName || undefined };
    }

    if (!cleanName) return null;

    // Se collaboratorName vier no formato "436450 - YASMIN" ou "YASMIN (436450)", tentar número mecanográfico embutido
    const embeddedNumberMatch = cleanName.match(/\b(\d{4,10})\b/);
    if (embeddedNumberMatch) {
      const byEmbedded = findByMec(embeddedNumberMatch[1]);
      if (byEmbedded) {
        return { mecanographicNumber: byEmbedded.mecanographicNumber, name: byEmbedded.name };
      }
    }

    const normTarget = normalizeIntegrationText(cleanName);
    const exactMatch = this.store.collaborators.find(
      c => normalizeIntegrationText(c.name) === normTarget
    );
    if (exactMatch) {
      return { mecanographicNumber: exactMatch.mecanographicNumber, name: exactMatch.name };
    }

    const targetTokens = normTarget.split(' ').filter(Boolean);
    const matchInPool = (pool: Array<{ mecanographicNumber: string; name: string }>) => {
      if (targetTokens.length >= 2) {
        const tokenMatches = pool.filter(c => {
          const colabTokens = normalizeIntegrationText(c.name).split(' ').filter(Boolean);
          return targetTokens.every(tok => colabTokens.includes(tok));
        });
        if (tokenMatches.length === 1) return tokenMatches[0];

        // Também aceitar correspondência onde todos os tokens do nome curto do colaborador estão no nome completo enviado
        const reverseMatches = pool.filter(c => {
          const colabTokens = normalizeIntegrationText(c.name).split(' ').filter(Boolean);
          return colabTokens.length >= 2 && colabTokens.every(tok => targetTokens.includes(tok));
        });
        if (reverseMatches.length === 1) return reverseMatches[0];
      } else if (targetTokens.length === 1) {
        const firstTokenMatches = pool.filter(c => {
          const colabTokens = normalizeIntegrationText(c.name).split(' ').filter(Boolean);
          return colabTokens[0] === targetTokens[0];
        });
        if (firstTokenMatches.length === 1) return firstTokenMatches[0];
      }
      return null;
    };

    const allColabsMatch = matchInPool(this.store.collaborators);
    if (allColabsMatch) {
      return {
        mecanographicNumber: allColabsMatch.mecanographicNumber,
        name: allColabsMatch.name,
      };
    }

    // Desempate seguro pelos colaboradores que efetivamente têm a tarefa nesse dia
    if (candidateTasks && candidateTasks.length > 0) {
      const uniqueTaskColabs = Array.from(
        new Map(
          candidateTasks.map(t => [
            t.mecanographicNumber,
            { mecanographicNumber: t.mecanographicNumber, name: t.collaboratorName },
          ])
        ).values()
      );
      const dayPoolMatch = matchInPool(uniqueTaskColabs);
      if (dayPoolMatch) {
        return {
          mecanographicNumber: dayPoolMatch.mecanographicNumber,
          name: dayPoolMatch.name,
        };
      }
    }

    return { name: cleanName };
  }

  public async applyGestorDataREvent(
    payload: ParsedGestorDataREvent,
    options?: { allowHistoricalRecovery?: boolean; forceTargetDate?: string }
  ): Promise<{
    success: boolean;
    statusCode?: number;
    error?: string;
    event?: ParsedGestorDataREvent['event'];
    date?: string;
    matchMode?: 'COLLABORATOR' | 'DAY_FALLBACK' | 'ALL';
    matchingDayTasksCount?: number;
    actorDayTasksCount?: number;
    selectedTasksCount?: number;
    updatedCount?: number;
    alreadyCompletedCount?: number;
    skippedNonPendingCount?: number;
    updatedTasks?: Array<{
      id: string;
      description: string;
      mecanographicNumber: string;
      collaboratorName: string;
      date: string;
      status: TaskStatus;
    }>;
  }> {
    const todayLisbon = getLisbonDateTimeParts().dateStr;
    // Preferir sempre a data real da ação (createdAt/timestamp) quando <= hoje, porque `date`
    // pode conter uma data de validade do artigo (anterior ou posterior ao dia de trabalho).
    let targetDate = todayLisbon;
    if (options?.forceTargetDate) {
      targetDate = options.forceTargetDate;
    } else if (payload.actionDate && payload.actionDate <= todayLisbon) {
      targetDate = payload.actionDate;
    } else if (payload.date && payload.date <= todayLisbon) {
      targetDate = payload.date;
    }

    if (!options?.allowHistoricalRecovery && isTaskStatusLockedForCollaborator(targetDate)) {
      return {
        success: false,
        statusCode: 409,
        error:
          'O prazo para atualizar automaticamente tarefas deste dia terminou às 02:00 do dia seguinte.',
      };
    }

    const dayTasks = this.store.tasks.filter(t => t.date === targetDate);
    const matchingDayTasks = dayTasks.filter(t =>
      matchesGestorDataRTargetTask(t.description, payload.event)
    );

    const hasCollaboratorHint = Boolean(payload.mecanographicNumber || payload.collaboratorName);
    const resolvedActor = hasCollaboratorHint
      ? this.resolveCollaboratorForIntegration(
          payload.mecanographicNumber,
          payload.collaboratorName,
          matchingDayTasks.length > 0 ? matchingDayTasks : dayTasks
        )
      : null;

    let selectedTasks: DailyTask[] = [];
    let actorDayTasksCount = dayTasks.length;
    let matchMode: 'COLLABORATOR' | 'DAY_FALLBACK' | 'ALL' = 'COLLABORATOR';

    if (payload.scope === 'ALL') {
      selectedTasks = matchingDayTasks;
      matchMode = 'ALL';
    } else {
      // Comportamento padrão obrigatório: marcar APENAS as tarefas do colaborador que adicionou/tratou a data R.
      // Nunca marcar tarefas de outros colaboradores caso o colaborador não venha identificado.
      if (!hasCollaboratorHint) {
        return {
          success: false,
          statusCode: 400,
          error:
            'Evento sem identificação do colaborador (envie mecanographicNumber ou collaboratorName para marcar apenas a tarefa desse colaborador).',
        };
      }

      actorDayTasksCount = dayTasks.filter(task =>
        this.doesTaskBelongToActor(task, resolvedActor, payload.collaboratorName)
      ).length;
      selectedTasks = matchingDayTasks.filter(task =>
        this.doesTaskBelongToActor(task, resolvedActor, payload.collaboratorName)
      );
      matchMode = 'COLLABORATOR';
    }

    const nowIso = new Date().toISOString();
    const actorDisplay =
      resolvedActor?.name || payload.collaboratorName || payload.mecanographicNumber || '';
    const answeredByLabel = actorDisplay
      ? `Gestor de Data R (${actorDisplay})`
      : 'Gestor de Data R';

    const actionSummary =
      payload.event === 'ADD_DATE' ? 'Data adicionada no dia' : "R's tratado";
    const metaParts: string[] = [];
    if (actorDisplay) metaParts.push(`por ${actorDisplay}`);
    if (payload.sku) metaParts.push(`SKU ${payload.sku}`);
    if (payload.article) metaParts.push(payload.article);
    if (payload.details) metaParts.push(payload.details);
    const autoObservation = `Automático via Gestor de Data R — ${actionSummary}${
      metaParts.length > 0 ? ` (${metaParts.join(' · ')})` : ''
    }`;

    const updatedTasks: DailyTask[] = [];
    let alreadyCompletedCount = 0;
    let skippedNonPendingCount = 0;

    for (const task of selectedTasks) {
      if (task.status === 'FEITA') {
        alreadyCompletedCount++;
        continue;
      }
      const isAutoExpiredRecoverable =
        Boolean(options?.allowHistoricalRecovery) &&
        task.status === 'NAO_FEITA' &&
        task.autoNotDoneAfterDeadline === true;
      if (task.status !== 'POR_ASSINALAR' && !isAutoExpiredRecoverable) {
        skippedNonPendingCount++;
        continue;
      }

      if (!Array.isArray(task.history)) task.history = [];
      task.history.push({
        status: task.status,
        observation: task.observation,
        answeredAt: task.answeredAt || nowIso,
        answeredBy: task.answeredBy || answeredByLabel,
      });

      task.status = 'FEITA';
      task.autoNotDoneAfterDeadline = undefined;
      task.observation = task.observation
        ? `${task.observation} | ${autoObservation}`
        : autoObservation;
      task.answeredAt = nowIso;
      task.answeredBy = answeredByLabel;
      task.updatedAt = nowIso;
      updatedTasks.push(task);
    }

    if (updatedTasks.length > 0) {
      const affectedMecs = Array.from(new Set(updatedTasks.map(t => t.mecanographicNumber)));
      const syncOps: Promise<any>[] = updatedTasks.map(task =>
        this.persistToFirestore('tasks', task.id, task)
      );

      for (const mec of affectedMecs) {
        const updatedIpRecord = this.snapshotLiveDayForIp(mec, targetDate, {
          forceIfRecordExists: true,
        });
        if (updatedIpRecord) {
          syncOps.push(
            this.persistToFirestore('statistics', updatedIpRecord.id, {
              ...updatedIpRecord,
              docType: 'IP_DAY_RECORD',
            })
          );
        }
      }

      const taskSummary = updatedTasks
        .map(t => `"${t.description}" (${t.collaboratorName})`)
        .join(', ');
      this.logAudit(
        resolvedActor?.mecanographicNumber || 'INTEGRACAO',
        answeredByLabel,
        'INTEGRACAO_GESTOR_DATA_R',
        'Tarefa',
        `Evento ${payload.event} em ${targetDate} concluiu automaticamente ${updatedTasks.length} tarefa(s): ${taskSummary}`
      );

      this.save();
      await this.waitBrieflyForFirestore(Promise.all(syncOps), 4000);
    }

    return {
      success: true,
      event: payload.event,
      date: targetDate,
      matchMode,
      matchingDayTasksCount: matchingDayTasks.length,
      actorDayTasksCount,
      selectedTasksCount: selectedTasks.length,
      updatedCount: updatedTasks.length,
      alreadyCompletedCount,
      skippedNonPendingCount,
      updatedTasks: updatedTasks.map(t => ({
        id: t.id,
        description: t.description,
        mecanographicNumber: t.mecanographicNumber,
        collaboratorName: t.collaboratorName,
        date: t.date,
        status: t.status,
      })),
    };
  }

  private lastGestorDataRSyncAt = 0;
  private gestorDataRSyncPromise: Promise<number> | null = null;

  private getPreviousDateStr(dateStr: string): string {
    const dt = new Date(`${dateStr}T12:00:00.000Z`);
    if (Number.isNaN(dt.getTime())) return dateStr;
    dt.setUTCDate(dt.getUTCDate() - 1);
    return dt.toISOString().slice(0, 10);
  }

  private getActiveGestorDataRDates(): string[] {
    const lisbon = getLisbonDateTimeParts();
    const dates = [lisbon.dateStr];
    // Entre 00:00 e 02:00 (hora de Lisboa), o dia anterior ainda está aberto para tarefas automáticas
    if (lisbon.hour < 2) {
      const yesterdayStr = this.getPreviousDateStr(lisbon.dateStr);
      if (!isTaskStatusLockedForCollaborator(yesterdayStr)) {
        dates.unshift(yesterdayStr);
      }
    }
    return dates;
  }

  public hasPendingGestorDataRTasksForDate(dateStr?: string): boolean {
    const targetDate = dateStr || getLisbonDateTimeParts().dateStr;
    return this.store.tasks.some(
      t =>
        t.date === targetDate &&
        t.status === 'POR_ASSINALAR' &&
        isAutoManagedGestorDataRTask(t.description)
    );
  }

  public hasRecoverableGestorDataRTasksForDate(dateStr: string): boolean {
    return this.store.tasks.some(
      t =>
        t.date === dateStr &&
        isAutoManagedGestorDataRTask(t.description) &&
        (t.status === 'POR_ASSINALAR' ||
          (t.status === 'NAO_FEITA' && t.autoNotDoneAfterDeadline === true))
    );
  }

  private hasLocallyProcessedGestorEvent(eventKey: string): boolean {
    const list = this.store.processedGestorEventIds;
    return Array.isArray(list) && list.includes(eventKey);
  }

  private rememberLocallyProcessedGestorEvent(eventKey: string): void {
    if (!Array.isArray(this.store.processedGestorEventIds)) {
      this.store.processedGestorEventIds = [];
    }
    if (!this.store.processedGestorEventIds.includes(eventKey)) {
      this.store.processedGestorEventIds.push(eventKey);
      if (this.store.processedGestorEventIds.length > 500) {
        this.store.processedGestorEventIds = this.store.processedGestorEventIds.slice(-500);
      }
      this.save();
    }
  }

  private scheduleGestorDataRReconnect(): void {
    if (this.gestorDataRReconnectTimer) return;
    this.gestorDataRReconnectTimer = setTimeout(() => {
      this.gestorDataRReconnectTimer = null;
      this.startGestorDataRRealtimeSync();
    }, 60_000);
    if (typeof (this.gestorDataRReconnectTimer as any).unref === 'function') {
      (this.gestorDataRReconnectTimer as any).unref();
    }
  }

  private stopGestorDataRRealtimeSync(): void {
    if (this.gestorDataRUnsubscribe) {
      try {
        this.gestorDataRUnsubscribe();
      } catch {
        // ignore
      }
      this.gestorDataRUnsubscribe = null;
    }
    this.gestorDataRListenerActive = false;
    this.gestorDataRListenerHealthy = false;
    this.gestorDataRListenerKey = null;
  }

  private startGestorDataRRealtimeSync(): void {
    const activeDates = this.getActiveGestorDataRDates();
    const listenerKey = activeDates.join(',');
    if (
      this.gestorDataRListenerActive &&
      this.gestorDataRListenerHealthy &&
      this.gestorDataRListenerKey === listenerKey
    ) {
      return;
    }
    const fbInfo = getFirebaseConfigInfo();
    const hasPrimary = fbInfo.connected || fbInfo.projectId !== 'não configurado';
    if (!hasPrimary && !hasExternalGestorDataRFirebaseConfig()) return;

    this.stopGestorDataRRealtimeSync();

    try {
      this.gestorDataRUnsubscribe = subscribePendingGestorDataREvents(
        docs => {
          this.gestorDataRListenerHealthy = true;
          void this.processFirestoreGestorDataRDocs(docs);
        },
        (source, collectionName) => {
          console.warn(
            `[GestorDataR] Listener em ${source}:${collectionName} interrompido; a ativar fallback e reconexão automática.`
          );
          this.stopGestorDataRRealtimeSync();
          this.scheduleGestorDataRReconnect();
        },
        activeDates
      );
      this.gestorDataRListenerActive = true;
      this.gestorDataRListenerHealthy = true;
      this.gestorDataRListenerKey = listenerKey;
      console.log(
        `[GestorDataR] Listener em tempo real ativo no Firestore para [${listenerKey}] (com recuperação automática).`
      );
    } catch (err) {
      this.gestorDataRListenerActive = false;
      this.gestorDataRListenerHealthy = false;
      this.gestorDataRListenerKey = null;
      console.warn('[GestorDataR] Aviso ao ativar listener em tempo real:', err);
      this.scheduleGestorDataRReconnect();
    }
  }

  private async replayDeferredGestorDataREventsAndSync(): Promise<void> {
    if (this.deferredTodayGestorEvents.size > 0) {
      const pending = Array.from(this.deferredTodayGestorEvents.values());
      this.deferredTodayGestorEvents.clear();
      await this.processFirestoreGestorDataRDocs(pending, { ignoreLocalProcessedCache: true });
    }
    for (const activeDate of this.getActiveGestorDataRDates()) {
      if (this.hasPendingGestorDataRTasksForDate(activeDate)) {
        await this.recoverGestorDataREventsForDate(activeDate);
      }
    }
  }

  private async processFirestoreGestorDataRDocs(
    pendingDocs: FirestoreGestorDataREventDoc[],
    options?: {
      ignoreLocalProcessedCache?: boolean;
      allowHistoricalRecovery?: boolean;
      onlyForDate?: string;
    }
  ): Promise<{
    updatedCount: number;
    alreadyCompletedCount: number;
    unmatchedCount: number;
    sampleIssues: string[];
  }> {
    if (!pendingDocs || pendingDocs.length === 0) {
      return { updatedCount: 0, alreadyCompletedCount: 0, unmatchedCount: 0, sampleIssues: [] };
    }
    const todayLisbon = getLisbonDateTimeParts().dateStr;
    const ignoreLocalCache = Boolean(options?.ignoreLocalProcessedCache);
    const allowHistoricalRecovery = Boolean(options?.allowHistoricalRecovery);
    const onlyForDate = options?.onlyForDate;
    let totalTasksUpdated = 0;
    let totalAlreadyCompleted = 0;
    let unmatchedCount = 0;
    const sampleIssues: string[] = [];

    for (const docItem of pendingDocs) {
      const eventKey = `${docItem.source}:${docItem.collectionName}/${docItem.id}`;
      if (this.processingGestorEventIds.has(eventKey)) continue;
      if (!ignoreLocalCache && this.hasLocallyProcessedGestorEvent(eventKey)) continue;
      this.processingGestorEventIds.add(eventKey);

      const wasAlreadyMarkedProcessedInRemote =
        docItem.data.processed === true || docItem.data.docType === 'GESTOR_DATA_R_EVENT_PROCESSED';

      try {
        const parsed = parseGestorDataREventPayload(docItem.data);
        if (!parsed.ok) {
          unmatchedCount++;
          if (sampleIssues.length < 5) {
            sampleIssues.push(`${eventKey}: ${parsed.error} (chaves: ${Object.keys(docItem.data).slice(0, 8).join(',')})`);
          }
          console.warn(`[GestorDataR] Evento inválido (${eventKey}): ${parsed.error}`);
          this.rememberLocallyProcessedGestorEvent(eventKey);
          if (!wasAlreadyMarkedProcessedInRemote) {
            await markGestorDataREventProcessedInFirestore(
              docItem.id,
              { status: 'INVALID', note: parsed.error },
              docItem.collectionName,
              docItem.source
            );
          }
          continue;
        }

        // Em modo de recuperação focada numa data (ex: 2026-12-17), ignorar eventos de outros dias
        const inferredEventDate =
          parsed.data.actionDate && parsed.data.actionDate <= todayLisbon
            ? parsed.data.actionDate
            : parsed.data.date && parsed.data.date <= todayLisbon
            ? parsed.data.date
            : undefined;
        if (onlyForDate && inferredEventDate && inferredEventDate !== onlyForDate) {
          continue;
        }

        const result = await this.applyGestorDataREvent(parsed.data, {
          allowHistoricalRecovery,
          forceTargetDate: onlyForDate,
        });
        if (!result.success) {
          unmatchedCount++;
          if (sampleIssues.length < 5) {
            sampleIssues.push(`${eventKey}: ${result.error}`);
          }
          console.warn(`[GestorDataR] Evento bloqueado/ignorado (${eventKey}): ${result.error}`);
          this.rememberLocallyProcessedGestorEvent(eventKey);
          if (!wasAlreadyMarkedProcessedInRemote) {
            await markGestorDataREventProcessedInFirestore(
              docItem.id,
              {
                status: result.statusCode === 409 ? 'LOCKED' : 'IGNORED',
                note: result.error,
              },
              docItem.collectionName,
              docItem.source
            );
          }
          continue;
        }

        const updatedCount = result.updatedCount || 0;
        const alreadyCompleted = result.alreadyCompletedCount || 0;
        const skippedNonPending = result.skippedNonPendingCount || 0;
        const actorDayTasksCount = result.actorDayTasksCount || 0;
        const selectedTasksCount = result.selectedTasksCount || 0;
        const matchingCount = result.matchingDayTasksCount || 0;
        totalTasksUpdated += updatedCount;
        totalAlreadyCompleted += alreadyCompleted;

        if (updatedCount === 0 && alreadyCompleted === 0 && selectedTasksCount === 0) {
          unmatchedCount++;
          if (sampleIssues.length < 5) {
            sampleIssues.push(
              `${eventKey}: ${parsed.data.event} (${result.date}) ator="${parsed.data.mecanographicNumber || parsed.data.collaboratorName || '?'}" sem tarefa R correspondente (tarefas ator no dia=${actorDayTasksCount})`
            );
          }
        }

        if (updatedCount > 0 || !wasAlreadyMarkedProcessedInRemote) {
          console.log(
            `[GestorDataR] Firestore ${eventKey} -> ${parsed.data.event} (${result.date}): ${updatedCount} atualizada(s), ${alreadyCompleted} já feita(s), ${selectedTasksCount} tarefa(s) do colaborador / ${matchingCount} no dia.`
          );
        }

        const isPastDayEvent = Boolean(
          result.date && result.date < todayLisbon && isTaskStatusLockedForCollaborator(result.date)
        );
        const actorHasScheduleWithoutTargetTask = actorDayTasksCount > 0 && selectedTasksCount === 0;

        if (
          updatedCount > 0 ||
          alreadyCompleted > 0 ||
          skippedNonPending > 0 ||
          actorHasScheduleWithoutTargetTask ||
          isPastDayEvent
        ) {
          this.deferredTodayGestorEvents.delete(eventKey);
          this.rememberLocallyProcessedGestorEvent(eventKey);
          if (!wasAlreadyMarkedProcessedInRemote || updatedCount > 0) {
            await markGestorDataREventProcessedInFirestore(
              docItem.id,
              {
                status:
                  selectedTasksCount > 0 || updatedCount > 0 || alreadyCompleted > 0
                    ? 'PROCESSED'
                    : 'IGNORED',
                updatedCount,
                note:
                  updatedCount > 0 || alreadyCompleted > 0
                    ? `${parsed.data.event} em ${result.date}: ${updatedCount} atualizada(s), ${alreadyCompleted} já feita(s).`
                    : `${parsed.data.event} em ${result.date}: colaborador sem tarefa R alvo neste dia.`,
              },
              docItem.collectionName,
              docItem.source
            );
          }
        } else {
          // Escala do dia do colaborador ainda não carregada/publicada: guardar em memória para aplicar assim que disponível
          this.deferredTodayGestorEvents.set(eventKey, docItem);
        }
      } finally {
        this.processingGestorEventIds.delete(eventKey);
      }
    }

    return {
      updatedCount: totalTasksUpdated,
      alreadyCompletedCount: totalAlreadyCompleted,
      unmatchedCount,
      sampleIssues,
    };
  }

  /**
   * Recupera e reaplica todos os eventos do Gestor de Data R para uma data específica (incluindo
   * eventos já marcados como processados/ignorados anteriormente no Firestore).
   */
  public async recoverGestorDataREventsForDate(
    targetDate: string,
    options?: { allowHistoricalRecovery?: boolean }
  ): Promise<{
    date: string;
    eventsFound: number;
    tasksUpdated: number;
    alreadyCompleted: number;
    unmatchedCount: number;
    sampleIssues: string[];
  }> {
    const fbInfo = getFirebaseConfigInfo();
    const hasPrimary = fbInfo.connected || fbInfo.projectId !== 'não configurado';
    if (!hasPrimary && !hasExternalGestorDataRFirebaseConfig()) {
      return {
        date: targetDate,
        eventsFound: 0,
        tasksUpdated: 0,
        alreadyCompleted: 0,
        unmatchedCount: 0,
        sampleIssues: ['Firebase não configurado neste ambiente.'],
      };
    }

    const mergedMap = new Map<string, FirestoreGestorDataREventDoc>();
    const [pendingDocs, dayDocs] = await Promise.all([
      loadPendingGestorDataREventsFromFirestore(targetDate),
      loadTodayGestorDataREventsFromFirestore(targetDate),
    ]);
    for (const d of pendingDocs) {
      mergedMap.set(`${d.source}:${d.collectionName}/${d.id}`, d);
    }
    for (const d of dayDocs) {
      const k = `${d.source}:${d.collectionName}/${d.id}`;
      if (!mergedMap.has(k)) {
        mergedMap.set(k, d);
      }
    }

    this.replayedHistoryDates.add(targetDate);
    this.lastGestorDataRSyncAt = Date.now();

    const allDocs = Array.from(mergedMap.values());
    const stats = await this.processFirestoreGestorDataRDocs(allDocs, {
      ignoreLocalProcessedCache: true,
      allowHistoricalRecovery: Boolean(options?.allowHistoricalRecovery),
      onlyForDate: targetDate,
    });

    console.log(
      `[GestorDataR] Recuperação ${targetDate}: ${allDocs.length} evento(s) lido(s), ${stats.updatedCount} tarefa(s) atualizada(s), ${stats.alreadyCompletedCount} já feita(s), ${stats.unmatchedCount} sem correspondência.${
        stats.sampleIssues.length > 0 ? ` Detalhes: ${stats.sampleIssues.join(' | ')}` : ''
      }`
    );

    return {
      date: targetDate,
      eventsFound: allDocs.length,
      tasksUpdated: stats.updatedCount,
      alreadyCompleted: stats.alreadyCompletedCount,
      unmatchedCount: stats.unmatchedCount,
      sampleIssues: stats.sampleIssues,
    };
  }

  /**
   * Verificação inteligente orientada por atividade:
   * - Cobre o dia de hoje, o dia anterior durante a janela de tolerância (00:00–02:00 Lisboa)
   *   e a recuperação única de 2026-12-17 (incluindo tarefas auto-expiradas após as 02:00).
   * - 0 leituras se já não houver tarefas R pendentes/recuperáveis para a data consultada!
   */
  public async maybeTriggerGestorDataRSyncForDate(
    requestedDate?: string,
    options?: { allowBriefWaitOnFirstSync?: boolean }
  ): Promise<void> {
    const activeDates = this.getActiveGestorDataRDates();
    const todayStr = activeDates[activeDates.length - 1];
    const effectiveDate = requestedDate || todayStr;

    const isActiveDate = activeDates.includes(effectiveDate);
    const isOneTime20261217Recovery =
      effectiveDate === '2026-12-17' && !this.replayedHistoryDates.has('2026-12-17');

    if (!isActiveDate && !isOneTime20261217Recovery) return;

    const hasTasksToCheck = isOneTime20261217Recovery
      ? this.hasRecoverableGestorDataRTasksForDate(effectiveDate)
      : this.hasPendingGestorDataRTasksForDate(effectiveDate);
    if (!hasTasksToCheck) return;

    const expectedListenerKey = activeDates.join(',');
    if (!this.gestorDataRListenerHealthy || this.gestorDataRListenerKey !== expectedListenerKey) {
      this.startGestorDataRRealtimeSync();
    }

    const now = Date.now();
    const minIntervalMs = this.gestorDataRListenerHealthy ? 180_000 : 60_000;
    const needsDateHistoryRecovery = !this.replayedHistoryDates.has(effectiveDate);
    const isFirstSync = this.lastGestorDataRSyncAt === 0 || needsDateHistoryRecovery;
    if (!isFirstSync && now - this.lastGestorDataRSyncAt < minIntervalMs) {
      return;
    }

    const syncPromise = needsDateHistoryRecovery
      ? this.recoverGestorDataREventsForDate(effectiveDate, {
          allowHistoricalRecovery: isOneTime20261217Recovery,
        }).then(r => r.tasksUpdated)
      : this.syncPendingGestorDataREventsFromFirestore(true, { targetDate: effectiveDate });

    if (options?.allowBriefWaitOnFirstSync && isFirstSync) {
      await Promise.race([
        syncPromise.catch(() => 0),
        new Promise<void>(resolve => setTimeout(resolve, 3000)),
      ]);
    } else {
      syncPromise.catch(err => {
        console.warn('[GestorDataR] Aviso na sincronização em segundo plano:', err);
      });
    }
  }

  public async syncPendingGestorDataREventsFromFirestore(
    force = false,
    options?: { includeTodayHistory?: boolean; targetDate?: string }
  ): Promise<number> {
    const fbInfo = getFirebaseConfigInfo();
    const hasPrimary = fbInfo.connected || fbInfo.projectId !== 'não configurado';
    if (!hasPrimary && !hasExternalGestorDataRFirebaseConfig()) return 0;

    const targetDate = options?.targetDate || getLisbonDateTimeParts().dateStr;
    if (!force && !this.hasPendingGestorDataRTasksForDate(targetDate)) {
      return 0;
    }

    if (this.gestorDataRSyncPromise) {
      return this.gestorDataRSyncPromise;
    }

    const now = Date.now();
    const cooldownMs = this.gestorDataRListenerHealthy ? 180_000 : 60_000;
    const includeTodayHistory = Boolean(options?.includeTodayHistory);
    if (!force && !includeTodayHistory && now - this.lastGestorDataRSyncAt < cooldownMs) return 0;

    this.lastGestorDataRSyncAt = now;
    this.gestorDataRSyncPromise = (async () => {
      try {
        const mergedMap = new Map<string, FirestoreGestorDataREventDoc>();
        const pendingDocs = await loadPendingGestorDataREventsFromFirestore(targetDate);
        for (const d of pendingDocs) {
          mergedMap.set(`${d.source}:${d.collectionName}/${d.id}`, d);
        }

        if (includeTodayHistory) {
          const dayAllDocs = await loadTodayGestorDataREventsFromFirestore(targetDate);
          for (const d of dayAllDocs) {
            const k = `${d.source}:${d.collectionName}/${d.id}`;
            if (!mergedMap.has(k)) {
              mergedMap.set(k, d);
            }
          }
          this.replayedHistoryDates.add(targetDate);
        }

        const allDocs = Array.from(mergedMap.values());
        if (allDocs.length > 0) {
          console.log(
            `[GestorDataR] Encontrados ${allDocs.length} evento(s) no Firestore${
              includeTodayHistory ? ` (incl. recuperação de ${targetDate})` : ''
            }.`
          );
        }
        const stats = await this.processFirestoreGestorDataRDocs(allDocs, {
          ignoreLocalProcessedCache: includeTodayHistory,
        });
        return stats.updatedCount;
      } catch (err) {
        console.warn('[GestorDataR] Erro ao processar eventos do Firestore:', err);
        return 0;
      } finally {
        this.gestorDataRSyncPromise = null;
      }
    })();

    return this.gestorDataRSyncPromise;
  }

  private doesTaskBelongToActor(
    task: DailyTask,
    resolvedActor: { mecanographicNumber?: string; name?: string } | null,
    fallbackName?: string
  ): boolean {
    const actorMec = resolvedActor?.mecanographicNumber?.trim();
    const actorMecNorm = this.normalizeMecanographicForMatch(actorMec);
    const actorNormName = resolvedActor?.name
      ? normalizeIntegrationText(resolvedActor.name)
      : fallbackName
      ? normalizeIntegrationText(fallbackName)
      : '';
    const actorTokens = actorNormName ? actorNormName.split(' ').filter(Boolean) : [];

    if (actorMec && task.mecanographicNumber.trim() === actorMec) return true;
    if (
      actorMecNorm &&
      this.normalizeMecanographicForMatch(task.mecanographicNumber) === actorMecNorm
    ) {
      return true;
    }
    const taskNormName = normalizeIntegrationText(task.collaboratorName);
    if (actorNormName && taskNormName === actorNormName) {
      return true;
    }
    if (actorTokens.length >= 2) {
      const taskTokens = taskNormName.split(' ').filter(Boolean);
      if (actorTokens.every(tok => taskTokens.includes(tok))) {
        return true;
      }
    }
    return false;
  }

  private stripAutoGestorDataRObservation(observation?: string): string | undefined {
    if (!observation) return undefined;
    const parts = observation
      .split('|')
      .map(p => p.trim())
      .filter(p => p.length > 0 && !p.includes('Automático via Gestor de Data R'));
    return parts.length > 0 ? parts.join(' | ') : undefined;
  }

  private extractActorFromAutoTask(task: DailyTask): string {
    const answeredBy = (task.answeredBy || '').trim();
    const byMatch = answeredBy.match(/^Gestor de Data R\s*\(([^)]{1,120})\)\s*$/i);
    if (byMatch?.[1]?.trim()) return byMatch[1].trim();

    const obs = (task.observation || '').trim();
    const obsMatch = obs.match(/Automático via Gestor de Data R[^(]*\([^)]*\bpor\s+([^·)]{1,120})/i);
    if (obsMatch?.[1]?.trim()) return obsMatch[1].trim();

    return '';
  }

  private isTaskAutoMarkedByGestorDataR(task: DailyTask): boolean {
    const answeredBy = (task.answeredBy || '').trim();
    const obs = (task.observation || '').trim();
    return /^Gestor de Data R\b/i.test(answeredBy) || obs.includes('Automático via Gestor de Data R');
  }

  /**
   * Analisa as tarefas automáticas do Gestor de Data R de hoje (VERIFICAR R's e VALIDADES,
   * DEPRECIADOS (APP R's) e DEPRECIADOS (PML)) e reverte para POR_ASSINALAR as que foram
   * indevidamente assinaladas para outros colaboradores, repondo depois apenas os colaboradores
   * que efetivamente registaram ou trataram uma data R nesse dia.
   */
  public async reconcileMisattributedGestorDataRTasksForDate(dateStr?: string): Promise<{
    date: string;
    revertedCount: number;
    replayedEventsUpdatedCount: number;
  }> {
    const targetDate = dateStr || getLisbonDateTimeParts().dateStr;
    const dayTasks = this.store.tasks.filter(t => t.date === targetDate);
    const autoDoneTasks = dayTasks.filter(
      t =>
        isAutoManagedGestorDataRTask(t.description) &&
        t.status === 'FEITA' &&
        this.isTaskAutoMarkedByGestorDataR(t)
    );

    if (autoDoneTasks.length === 0) {
      return { date: targetDate, revertedCount: 0, replayedEventsUpdatedCount: 0 };
    }

    // Detetar marcações em massa sem nome de colaborador (vários colaboradores com o mesmo answeredAt)
    const unnamedTimestampCounts = new Map<string, Set<string>>();
    for (const t of autoDoneTasks) {
      const actorHint = this.extractActorFromAutoTask(t);
      if (!actorHint && t.answeredAt) {
        const bucketKey = `${matchesGestorDataRTargetTask(t.description, 'ADD_DATE') ? 'ADD' : 'TREAT'}:${t.answeredAt}`;
        if (!unnamedTimestampCounts.has(bucketKey)) {
          unnamedTimestampCounts.set(bucketKey, new Set());
        }
        unnamedTimestampCounts.get(bucketKey)!.add(t.mecanographicNumber);
      }
    }

    const nowIso = new Date().toISOString();
    const revertedTasks: DailyTask[] = [];

    for (const task of autoDoneTasks) {
      const actorHint = this.extractActorFromAutoTask(task);
      let shouldRevert = false;

      if (actorHint) {
        const isPureDigits = /^\d{3,12}$/.test(actorHint);
        const resolvedActor = this.resolveCollaboratorForIntegration(
          isPureDigits ? actorHint : undefined,
          isPureDigits ? undefined : actorHint,
          dayTasks
        );
        if (!this.doesTaskBelongToActor(task, resolvedActor, actorHint)) {
          shouldRevert = true;
        }
      } else if (task.answeredAt) {
        const bucketKey = `${matchesGestorDataRTargetTask(task.description, 'ADD_DATE') ? 'ADD' : 'TREAT'}:${task.answeredAt}`;
        if ((unnamedTimestampCounts.get(bucketKey)?.size || 0) >= 2) {
          shouldRevert = true;
        }
      }

      if (!shouldRevert) continue;

      if (Array.isArray(task.history) && task.history.length > 0) {
        const lastHist = task.history[task.history.length - 1];
        if (lastHist.status === 'POR_ASSINALAR') {
          task.history.pop();
        }
      }

      task.status = 'POR_ASSINALAR';
      task.observation = this.stripAutoGestorDataRObservation(task.observation);
      task.answeredAt = undefined;
      task.answeredBy = undefined;
      task.updatedAt = nowIso;
      revertedTasks.push(task);
    }

    if (revertedTasks.length === 0) {
      return { date: targetDate, revertedCount: 0, replayedEventsUpdatedCount: 0 };
    }

    const affectedMecs = Array.from(new Set(revertedTasks.map(t => t.mecanographicNumber)));
    const syncOps: Promise<any>[] = revertedTasks.map(task =>
      this.persistToFirestore('tasks', task.id, task)
    );

    for (const mec of affectedMecs) {
      const updatedIpRecord = this.snapshotLiveDayForIp(mec, targetDate, {
        forceIfRecordExists: true,
      });
      if (updatedIpRecord) {
        syncOps.push(
          this.persistToFirestore('statistics', updatedIpRecord.id, {
            ...updatedIpRecord,
            docType: 'IP_DAY_RECORD',
          })
        );
      }
    }

    const summary = revertedTasks
      .map(t => `"${t.description}" (${t.collaboratorName})`)
      .join(', ');
    this.logAudit(
      'SISTEMA',
      'Reajuste Automático Gestor de Data R',
      'REAJUSTE_GESTOR_DATA_R',
      'Tarefa',
      `Reajustadas ${revertedTasks.length} tarefa(s) em ${targetDate} para POR_ASSINALAR (atribuição individual por colaborador): ${summary}`
    );

    this.save();
    await this.waitBrieflyForFirestore(Promise.all(syncOps));

    // Reaplicar estritamente por colaborador os eventos já processados hoje no Firestore,
    // garantindo que qualquer colaborador que realmente adicionou/tratou um R hoje fica marcado como FEITA
    let replayedEventsUpdatedCount = 0;
    try {
      const processedEvents = await loadProcessedGestorDataREventsFromFirestore(targetDate);
      for (const docItem of processedEvents) {
        const parsed = parseGestorDataREventPayload(docItem.data);
        if (!parsed.ok) continue;
        if (!parsed.data.mecanographicNumber && !parsed.data.collaboratorName) continue;

        const eventDate = parsed.data.date;
        const processedAtDate =
          typeof docItem.data.processedAt === 'string'
            ? docItem.data.processedAt.slice(0, 10)
            : '';
        const matchesDay =
          eventDate === targetDate ||
          (!eventDate && processedAtDate === targetDate) ||
          (eventDate && eventDate > targetDate && processedAtDate === targetDate);
        if (!matchesDay) continue;

        const replayResult = await this.applyGestorDataREvent({
          ...parsed.data,
          date: targetDate,
          scope: 'COLLABORATOR',
        });
        if (replayResult.success && replayResult.updatedCount) {
          replayedEventsUpdatedCount += replayResult.updatedCount;
        }
      }
    } catch (err) {
      console.warn('[GestorDataR] Aviso ao reaplicar eventos processados de hoje:', err);
    }

    console.log(
      `[GestorDataR] Reajuste de ${targetDate}: ${revertedTasks.length} tarefa(s) revertida(s) para POR_ASSINALAR, ${replayedEventsUpdatedCount} tarefa(s) confirmada(s) individualmente.`
    );

    return {
      date: targetDate,
      revertedCount: revertedTasks.length,
      replayedEventsUpdatedCount,
    };
  }
}

export const storage = new StorageManager();
