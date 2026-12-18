import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { initializeApp, getApps } from 'firebase/app';
import {
  initializeFirestore,
  getFirestore,
  doc,
  setDoc,
  deleteDoc,
  getDoc,
  getDocs,
  collection,
  query,
  where,
  limit,
  onSnapshot,
  writeBatch,
  Timestamp,
  Firestore,
  type Unsubscribe,
} from 'firebase/firestore';
import type {
  Collaborator,
  DailyTask,
  MealSchedule,
  Article,
  StockRecord,
  AuditLog,
  PdeRequest,
  InAppNotification,
  ImportRecord,
  DailySalesEntry,
  SalesPopupAck,
  IpDayRecord,
  VacationPeriod,
  VacationPopupAck,
  ChfVacationRecord,
} from '../src/types/index.ts';

export interface DailyStatistic {
  id: string; // date YYYY-MM-DD
  date: string;
  totalTasks: number;
  completedTasks: number;
  notDoneTasks: number;
  pendingTasks: number;
  completionRate: number; // percentage
  totalExcessItems: number;
  totalExcessBoxes: number;
  totalRuptures: number;
  resolvedStocks: number;
  pendingStocks: number;
  activeCollaboratorsCount: number;
  updatedAt: string;
}

let db: Firestore | null = null;
let isInitialized = false;
let activeProjectId = '';
let activeDatabaseId = '(default)';

interface ResolvedFirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId: string;
  firestoreDatabaseId?: string;
}

function cleanEnvValue(value: string | undefined): string {
  if (!value) return '';
  return value.trim().replace(/^['"]+|['"]+$/g, '').trim();
}

function resolveFirebaseConfig(): ResolvedFirebaseConfig | null {
  let fileConfig: Partial<ResolvedFirebaseConfig> = {};
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');

  if (fs.existsSync(configPath)) {
    try {
      fileConfig = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
    } catch (err) {
      console.warn('[Firebase] Erro ao ler firebase-applet-config.json:', err);
    }
  }

  const apiKey = cleanEnvValue(process.env.FIREBASE_API_KEY) || fileConfig.apiKey || '';
  const projectId = cleanEnvValue(process.env.FIREBASE_PROJECT_ID) || fileConfig.projectId || '';
  const appId = cleanEnvValue(process.env.FIREBASE_APP_ID) || fileConfig.appId || '';
  const authDomain =
    cleanEnvValue(process.env.FIREBASE_AUTH_DOMAIN) ||
    fileConfig.authDomain ||
    (projectId ? `${projectId}.firebaseapp.com` : '');
  const storageBucket =
    cleanEnvValue(process.env.FIREBASE_STORAGE_BUCKET) ||
    fileConfig.storageBucket ||
    (projectId ? `${projectId}.firebasestorage.app` : '');
  const messagingSenderId =
    cleanEnvValue(process.env.FIREBASE_MESSAGING_SENDER_ID) || fileConfig.messagingSenderId || '';
  const firestoreDatabaseId =
    cleanEnvValue(process.env.FIREBASE_FIRESTORE_DATABASE_ID) || fileConfig.firestoreDatabaseId || '(default)';

  if (!apiKey || !projectId || !appId) {
    return null;
  }

  return {
    apiKey,
    authDomain,
    projectId,
    storageBucket,
    messagingSenderId,
    appId,
    firestoreDatabaseId,
  };
}

export function getFirebaseConfigInfo() {
  const cfg = resolveFirebaseConfig();
  return {
    projectId: activeProjectId || cfg?.projectId || 'não configurado',
    databaseId: activeDatabaseId !== '(default)' ? activeDatabaseId : cfg?.firestoreDatabaseId || '(default)',
    connected: isInitialized && db !== null,
  };
}

const FIRESTORE_OP_TIMEOUT_MS = 12000;
const FIRESTORE_HYDRATE_TIMEOUT_MS = 20000;
const FIRESTORE_MAX_DOC_BYTES = 900_000;

let quotaBackoffUntil = 0;

function isQuotaExhaustedError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  const code = (err as any)?.code ? String((err as any).code) : '';
  return (
    code === 'resource-exhausted' ||
    msg.toLowerCase().includes('resource-exhausted') ||
    msg.toLowerCase().includes('quota exceeded')
  );
}

function noteFirestoreError(label: string, err: unknown) {
  if (isQuotaExhaustedError(err)) {
    quotaBackoffUntil = Date.now() + 60_000;
    console.warn(`[Firebase] Limite de quota atingido em ${label}. Pausa de proteção de 60s ativada.`);
  } else {
    console.warn(`[Firebase] Erro em ${label}:`, err);
  }
}

export function isFirestoreInQuotaBackoff(): boolean {
  return Date.now() < quotaBackoffUntil;
}

/**
 * Garante que um documento nunca excede o limite de 1 MiB do Firestore
 * (ex: pedidos PDE com várias fotografias em base64).
 * Mantém sempre os metadados e o histórico do PDE intactos.
 */
function prepareDocumentForFirestore(collectionName: string, docData: any): any {
  const clean = sanitizeForFirestore(docData);
  if (collectionName === 'pdes' && clean && Array.isArray(clean.photos) && clean.photos.length > 0) {
    let serializedBytes = Buffer.byteLength(JSON.stringify(clean), 'utf8');
    if (serializedBytes > FIRESTORE_MAX_DOC_BYTES) {
      const trimmedPhotos = [...clean.photos];
      while (trimmedPhotos.length > 0 && serializedBytes > FIRESTORE_MAX_DOC_BYTES) {
        trimmedPhotos.pop();
        serializedBytes = Buffer.byteLength(JSON.stringify({ ...clean, photos: trimmedPhotos }), 'utf8');
      }
      console.warn(
        `[Firebase] Documento PDE ${clean.id} excedia 900KB; sincronizado com ${trimmedPhotos.length}/${clean.photos.length} fotos para garantir gravação do histórico.`
      );
      return { ...clean, photos: trimmedPhotos };
    }
  }
  return clean;
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<T>(resolve => {
        timer = setTimeout(() => {
          console.warn(`[Firebase] Timeout (${ms}ms) em ${label}. A continuar sem bloquear.`);
          resolve(fallback);
        }, ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function initFirebase(): Firestore | null {
  if (isInitialized && db) return db;

  try {
    const config = resolveFirebaseConfig();
    if (!config) {
      console.warn(
        '[Firebase] Configuração não encontrada. Defina as variáveis FIREBASE_* ou disponibilize firebase-applet-config.json.'
      );
      return null;
    }

    const app = initializeApp({
      apiKey: config.apiKey,
      authDomain: config.authDomain,
      projectId: config.projectId,
      storageBucket: config.storageBucket,
      messagingSenderId: config.messagingSenderId,
      appId: config.appId,
    });

    // Conectar à base de dados Firestore aprovisionada (Long Polling evita bloqueios WebChannel em Node/Hostinger)
    const databaseId = config.firestoreDatabaseId || '(default)';
    try {
      db = initializeFirestore(app, { experimentalForceLongPolling: true }, databaseId);
    } catch {
      db = getFirestore(app, databaseId);
    }
    activeProjectId = config.projectId;
    activeDatabaseId = databaseId;
    isInitialized = true;
    console.log(`[Firebase] Conectado com sucesso ao Firestore (${config.projectId} / ${databaseId})`);
    return db;
  } catch (error) {
    console.error('[Firebase] Erro ao inicializar Firestore:', error);
    return null;
  }
}

/**
 * Remove recursivamente todos os campos com valor undefined para que o Firestore
 * setDoc/updateDoc nunca falhe com "Unsupported field value: undefined".
 */
export function sanitizeForFirestore<T>(data: T): T {
  if (data === null || data === undefined) {
    return null as any;
  }
  if (Array.isArray(data)) {
    return data.map(item => sanitizeForFirestore(item)) as any;
  }
  if (typeof data === 'object' && !(data instanceof Date)) {
    const cleaned: Record<string, any> = {};
    for (const [key, val] of Object.entries(data)) {
      if (val !== undefined) {
        cleaned[key] = sanitizeForFirestore(val);
      }
    }
    return cleaned as T;
  }
  return data;
}

const FIRESTORE_BATCH_LIMIT = 400;

/**
 * Gravação em lotes (chunks de até 400 documentos) no Firestore.
 */
export async function syncDocumentsBatch(
  collectionName: string,
  items: Array<{ id: string } & Record<string, any>>
): Promise<boolean> {
  if (!items || items.length === 0) return true;
  if (isFirestoreInQuotaBackoff()) return false;
  const firestore = initFirebase();
  if (!firestore) return false;

  try {
    for (let i = 0; i < items.length; i += FIRESTORE_BATCH_LIMIT) {
      const chunk = items.slice(i, i + FIRESTORE_BATCH_LIMIT);
      const batch = writeBatch(firestore);
      for (const item of chunk) {
        if (!item?.id) continue;
        batch.set(doc(firestore, collectionName, item.id), prepareDocumentForFirestore(collectionName, item));
      }
      const ok = await withTimeout(
        batch.commit().then(() => true),
        FIRESTORE_OP_TIMEOUT_MS,
        `syncDocumentsBatch(${collectionName})`,
        false
      );
      if (!ok) return false;
    }
    return true;
  } catch (err) {
    noteFirestoreError(`syncDocumentsBatch(${collectionName})`, err);
    return false;
  }
}

/**
 * Remoção em lotes (chunks de até 400 documentos) no Firestore.
 */
export async function deleteDocumentsBatch(collectionName: string, ids: string[]): Promise<boolean> {
  const uniqueIds = Array.from(new Set((ids || []).filter(Boolean)));
  if (uniqueIds.length === 0) return true;
  if (isFirestoreInQuotaBackoff()) return false;
  const firestore = initFirebase();
  if (!firestore) return false;

  try {
    for (let i = 0; i < uniqueIds.length; i += FIRESTORE_BATCH_LIMIT) {
      const chunk = uniqueIds.slice(i, i + FIRESTORE_BATCH_LIMIT);
      const batch = writeBatch(firestore);
      for (const id of chunk) {
        batch.delete(doc(firestore, collectionName, id));
      }
      const ok = await withTimeout(
        batch.commit().then(() => true),
        FIRESTORE_OP_TIMEOUT_MS,
        `deleteDocumentsBatch(${collectionName})`,
        false
      );
      if (!ok) return false;
    }
    return true;
  } catch (err) {
    noteFirestoreError(`deleteDocumentsBatch(${collectionName})`, err);
    return false;
  }
}

/**
 * Remove todos os documentos de uma coleção no Firestore cujo campo iguale o valor indicado
 * (garante eliminação de documentos órfãos mesmo que já não existam em memória local).
 */
export async function deleteDocumentsByField(
  collectionName: string,
  fieldName: string,
  value: string,
  excludeIds?: Set<string>
): Promise<boolean> {
  if (!value) return true;
  if (isFirestoreInQuotaBackoff()) return false;
  const firestore = initFirebase();
  if (!firestore) return false;

  try {
    const q = query(collection(firestore, collectionName), where(fieldName, '==', value));
    const snap = await withTimeout(
      getDocs(q),
      FIRESTORE_OP_TIMEOUT_MS,
      `deleteDocumentsByField.query(${collectionName}.${fieldName})`,
      null
    );
    if (!snap) return false;
    if (snap.empty) return true;

    const docIds: string[] = [];
    snap.forEach(d => {
      if (!excludeIds || !excludeIds.has(d.id)) {
        docIds.push(d.id);
      }
    });
    if (docIds.length === 0) return true;
    return await deleteDocumentsBatch(collectionName, docIds);
  } catch (err) {
    noteFirestoreError(`deleteDocumentsByField(${collectionName}.${fieldName})`, err);
    return false;
  }
}

/**
 * Sincronização completa da base de dados local para o Firestore
 */
export async function syncAllToFirestore(
  data: {
    collaborators: Collaborator[];
    articles: Article[];
    tasks: DailyTask[];
    meals: MealSchedule[];
    stocks: StockRecord[];
    audits: AuditLog[];
    pdes?: PdeRequest[];
    notifications?: InAppNotification[];
    imports?: ImportRecord[];
    salesEntries?: DailySalesEntry[];
    salesPopupAcks?: SalesPopupAck[];
    ipDayRecords?: IpDayRecord[];
    vacationPeriods?: VacationPeriod[];
    vacationPopupAcks?: VacationPopupAck[];
    chfVacationRecords?: ChfVacationRecord[];
  },
  options?: { includeArticles?: boolean }
): Promise<boolean> {
  const firestore = initFirebase();
  if (!firestore) return false;

  try {
    // Executar cada coleção sequencialmente para evitar picos de tarefas simultâneas no processo Node.js
    const statisticsDocs: Array<{ id: string } & Record<string, any>> = [
      ...(data.salesEntries || []).map(e => ({ ...e, docType: 'SALES_ENTRY' })),
      ...(data.salesPopupAcks || []).map(a => ({ ...a, docType: 'SALES_POPUP_ACK' })),
      ...(data.ipDayRecords || []).map(s => ({ ...s, docType: 'IP_DAY_RECORD' })),
      ...(data.vacationPeriods || []).map(v => ({ ...v, docType: 'VACATION_PERIOD' })),
      ...(data.vacationPopupAcks || []).map(a => ({ ...a, docType: 'VACATION_POPUP_ACK' })),
      ...(data.chfVacationRecords || []).map(r => ({ ...r, docType: 'CHF_VACATION_RECORD' })),
    ];

    const collectionsToSync: Array<[string, Array<{ id: string } & Record<string, any>>]> = [
      ['collaborators', data.collaborators],
      ['tasks', data.tasks],
      ['meals', data.meals],
      ['stocks', data.stocks],
      ['pdes', data.pdes || []],
      ['notifications', data.notifications || []],
      ['imports', data.imports || []],
      ['statistics', statisticsDocs],
    ];

    if (options?.includeArticles !== false) {
      collectionsToSync.push(['articles', data.articles]);
    }

    let allOk = true;
    for (const [colName, items] of collectionsToSync) {
      const ok = await syncDocumentsBatch(colName, items);
      if (!ok) allOk = false;
    }

    if (allOk) {
      console.log('[Firebase] Sincronização completa com o Firestore concluída com sucesso!');
    }
    return allOk;
  } catch (error) {
    console.error('[Firebase] Erro ao sincronizar dados com o Firestore:', error);
    return false;
  }
}

/**
 * Gravação pontual de documento no Firestore (com sanitização automática de undefined)
 */
export async function syncDocument(collectionName: string, id: string, docData: any): Promise<boolean> {
  if (isFirestoreInQuotaBackoff()) return false;
  const firestore = initFirebase();
  if (!firestore) return false;
  try {
    const cleanData = prepareDocumentForFirestore(collectionName, docData);
    return await withTimeout(
      setDoc(doc(firestore, collectionName, id), cleanData).then(() => true),
      FIRESTORE_OP_TIMEOUT_MS,
      `syncDocument(${collectionName}/${id})`,
      false
    );
  } catch (err) {
    noteFirestoreError(`syncDocument(${collectionName}/${id})`, err);
    return false;
  }
}

/**
 * Remoção pontual de documento no Firestore
 */
export async function deleteDocument(collectionName: string, id: string): Promise<boolean> {
  if (isFirestoreInQuotaBackoff()) return false;
  const firestore = initFirebase();
  if (!firestore) return false;
  try {
    return await withTimeout(
      deleteDoc(doc(firestore, collectionName, id)).then(() => true),
      FIRESTORE_OP_TIMEOUT_MS,
      `deleteDocument(${collectionName}/${id})`,
      false
    );
  } catch (err) {
    noteFirestoreError(`deleteDocument(${collectionName}/${id})`, err);
    return false;
  }
}

/**
 * Gravação e cálculo de estatística diária consolidada
 */
export async function computeAndSaveDailyStat(
  date: string,
  tasks: DailyTask[],
  stocks: StockRecord[],
  activeCollaboratorsCount: number
): Promise<DailyStatistic> {
  const dayTasks = tasks.filter(t => t.date === date);
  const totalTasks = dayTasks.length;
  const completedTasks = dayTasks.filter(t => t.status === 'FEITA').length;
  const notDoneTasks = dayTasks.filter(t => t.status === 'NAO_FEITA').length;
  const pendingTasks = dayTasks.filter(t => t.status === 'POR_ASSINALAR').length;
  const completionRate = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

  const dayStocks = stocks.filter(s => s.registrationDate === date || s.treatmentDate === date);
  const excessList = dayStocks.filter(s => s.type === 'EXCESSO');
  const ruptureList = dayStocks.filter(s => s.type === 'ROTURA');
  const totalExcessItems = excessList.length;
  const totalExcessBoxes = excessList.reduce((acc, curr) => acc + (curr.boxes || 0), 0);
  const totalRuptures = ruptureList.length;
  const resolvedStocks = dayStocks.filter(s => s.status === 'TRATADO' || (s.status as string) === 'RESOLVIDO').length;
  const pendingStocks = dayStocks.filter(s => s.status === 'POR_TRATAR').length;

  const stat: DailyStatistic = {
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
    activeCollaboratorsCount,
    updatedAt: new Date().toISOString(),
  };

  await syncDocument('statistics', stat.id, stat);
  return stat;
}

export const ALL_SYNC_COLLECTIONS = [
  'tasks',
  'meals',
  'stocks',
  'pdes',
  'notifications',
  'collaborators',
  'articles',
  'imports',
  'statistics',
] as const;

export type SyncCollectionName = (typeof ALL_SYNC_COLLECTIONS)[number];

export const SYNC_META_DOC_ID = '__sync_meta__';

export interface FirestoreSyncMeta {
  id: string;
  docType: 'SYNC_META';
  collections: Partial<Record<SyncCollectionName, string>>;
  deletions?: Partial<Record<SyncCollectionName, string>>;
  updatedAt: string;
  updatedByInstance?: string;
}

/**
 * Lê apenas 1 documento sentinela (1 unidade de leitura) para verificar quais coleções
 * sofreram alterações remotas desde a última sincronização local em disco.
 */
export async function fetchFirestoreSyncMeta(): Promise<FirestoreSyncMeta | null> {
  if (isFirestoreInQuotaBackoff()) return null;
  const firestore = initFirebase();
  if (!firestore) return null;

  try {
    const snap = await withTimeout(
      getDoc(doc(firestore, 'statistics', SYNC_META_DOC_ID)),
      6000,
      'fetchFirestoreSyncMeta',
      null
    );
    if (!snap || !snap.exists()) return null;
    const data = snap.data() as Partial<FirestoreSyncMeta> | undefined;
    if (!data || typeof data.collections !== 'object' || !data.collections) return null;
    return {
      id: SYNC_META_DOC_ID,
      docType: 'SYNC_META',
      collections: data.collections,
      deletions:
        data.deletions && typeof data.deletions === 'object' ? data.deletions : undefined,
      updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : '',
      updatedByInstance:
        typeof data.updatedByInstance === 'string' ? data.updatedByInstance : undefined,
    };
  } catch (err) {
    noteFirestoreError('fetchFirestoreSyncMeta', err);
    return null;
  }
}

/**
 * Atualiza o documento sentinela com os timestamps mais recentes das coleções alteradas/apagadas.
 */
export async function updateFirestoreSyncMeta(
  collectionsPatch: Partial<Record<SyncCollectionName, string>>,
  instanceId: string,
  deletionsPatch?: Partial<Record<SyncCollectionName, string>>
): Promise<boolean> {
  if (isFirestoreInQuotaBackoff()) return false;
  const firestore = initFirebase();
  if (!firestore) return false;

  try {
    const payload = sanitizeForFirestore({
      id: SYNC_META_DOC_ID,
      docType: 'SYNC_META',
      collections: collectionsPatch,
      ...(deletionsPatch && Object.keys(deletionsPatch).length > 0
        ? { deletions: deletionsPatch }
        : {}),
      updatedAt: new Date().toISOString(),
      updatedByInstance: instanceId,
    });
    return await withTimeout(
      setDoc(doc(firestore, 'statistics', SYNC_META_DOC_ID), payload, { merge: true }).then(
        () => true
      ),
      FIRESTORE_OP_TIMEOUT_MS,
      'updateFirestoreSyncMeta',
      false
    );
  } catch (err) {
    noteFirestoreError('updateFirestoreSyncMeta', err);
    return false;
  }
}

export interface FirestoreLoadedData {
  loadedCollections: SyncCollectionName[];
  deltaCollections: SyncCollectionName[];
  collaborators?: Collaborator[];
  articles?: Article[];
  tasks?: DailyTask[];
  meals?: MealSchedule[];
  stocks?: StockRecord[];
  pdes?: PdeRequest[];
  notifications?: InAppNotification[];
  imports?: ImportRecord[];
  audits?: AuditLog[];
  salesEntries?: DailySalesEntry[];
  salesPopupAcks?: SalesPopupAck[];
  ipDayRecords?: IpDayRecord[];
  legacyIpaStatisticIds?: string[];
  staleProcessedGestorEventIds?: string[];
  vacationPeriods?: VacationPeriod[];
  vacationPopupAcks?: VacationPopupAck[];
  chfVacationRecords?: ChfVacationRecord[];
  pendingGestorDataREvents?: FirestoreGestorDataREventDoc[];
}

export const DELTA_SUPPORTED_COLLECTIONS: ReadonlySet<SyncCollectionName> = new Set([
  'tasks',
  'stocks',
  'pdes',
  'collaborators',
  'articles',
  'statistics',
]);

/**
 * Carrega apenas as coleções solicitadas do Firestore (com suporte a consultas delta por updatedAt),
 * poupando milhares de unidades de leitura em arranques quentes e frios.
 */
export async function loadCollectionsFromFirestore(
  collectionsToLoad: ReadonlyArray<SyncCollectionName>,
  options?: { deltaSince?: Partial<Record<SyncCollectionName, string>> }
): Promise<FirestoreLoadedData | null> {
  if (isFirestoreInQuotaBackoff()) return null;
  const firestore = initFirebase();
  if (!firestore) return null;

  const uniqueCols = Array.from(new Set(collectionsToLoad));
  if (uniqueCols.length === 0) {
    return { loadedCollections: [], deltaCollections: [] };
  }

  const deltaSince = options?.deltaSince || {};
  const deltaCols: SyncCollectionName[] = [];

  try {
    const loadChunked = async () => {
      const results = new Map<SyncCollectionName, Awaited<ReturnType<typeof getDocs>>>();
      const CHUNK_SIZE = 3;
      for (let i = 0; i < uniqueCols.length; i += CHUNK_SIZE) {
        const slice = uniqueCols.slice(i, i + CHUNK_SIZE);
        const chunkSnaps = await Promise.all(
          slice.map(async name => {
            const sinceIso = deltaSince[name];
            if (sinceIso && DELTA_SUPPORTED_COLLECTIONS.has(name)) {
              deltaCols.push(name);
              const q = query(collection(firestore, name), where('updatedAt', '>', sinceIso));
              return [name, await getDocs(q)] as const;
            }
            return [name, await getDocs(collection(firestore, name))] as const;
          })
        );
        for (const [name, snap] of chunkSnaps) {
          results.set(name, snap);
        }
      }
      return results;
    };

    const snapMap = await withTimeout(
      loadChunked(),
      FIRESTORE_HYDRATE_TIMEOUT_MS,
      `loadCollectionsFromFirestore(${uniqueCols.join(',')})`,
      null
    );

    if (!snapMap) {
      return null;
    }

    const out: FirestoreLoadedData = {
      loadedCollections: uniqueCols,
      deltaCollections: deltaCols,
    };

    const tasksSnap = snapMap.get('tasks');
    if (tasksSnap) {
      const tasks: DailyTask[] = [];
      tasksSnap.forEach(d => {
        const data = d.data() as DailyTask;
        if (data && data.id) tasks.push(data);
      });
      out.tasks = tasks;
    }

    const mealsSnap = snapMap.get('meals');
    if (mealsSnap) {
      const meals: MealSchedule[] = [];
      mealsSnap.forEach(d => {
        const data = d.data() as MealSchedule;
        if (data && data.id) meals.push(data);
      });
      out.meals = meals;
    }

    const stocksSnap = snapMap.get('stocks');
    if (stocksSnap) {
      const stocks: StockRecord[] = [];
      stocksSnap.forEach(d => {
        const data = d.data() as StockRecord;
        if (data && data.id) stocks.push(data);
      });
      out.stocks = stocks;
    }

    const pdesSnap = snapMap.get('pdes');
    if (pdesSnap) {
      const pdes: PdeRequest[] = [];
      pdesSnap.forEach(d => {
        const data = d.data() as PdeRequest;
        if (data && data.id) pdes.push(data);
      });
      out.pdes = pdes;
    }

    const notifsSnap = snapMap.get('notifications');
    if (notifsSnap) {
      const notifications: InAppNotification[] = [];
      notifsSnap.forEach(d => {
        const data = d.data() as InAppNotification;
        if (data && data.id) notifications.push(data);
      });
      out.notifications = notifications;
    }

    const colabsSnap = snapMap.get('collaborators');
    if (colabsSnap) {
      const collaborators: Collaborator[] = [];
      colabsSnap.forEach(d => {
        const data = d.data() as Collaborator;
        if (data && data.id) collaborators.push(data);
      });
      out.collaborators = collaborators;
    }

    const articlesSnap = snapMap.get('articles');
    if (articlesSnap) {
      const articles: Article[] = [];
      articlesSnap.forEach(d => {
        const data = d.data() as Article;
        if (data && data.id) articles.push(data);
      });
      out.articles = articles;
    }

    const importsSnap = snapMap.get('imports');
    if (importsSnap) {
      const imports: ImportRecord[] = [];
      importsSnap.forEach(d => {
        const data = d.data() as ImportRecord;
        if (data && data.id) imports.push(data);
      });
      out.imports = imports;
    }

    const statisticsSnap = snapMap.get('statistics');
    if (statisticsSnap) {
      const salesEntries: DailySalesEntry[] = [];
      const salesPopupAcks: SalesPopupAck[] = [];
      const ipDayRecords: IpDayRecord[] = [];
      const legacyIpaStatisticIds: string[] = [];
      const vacationPeriods: VacationPeriod[] = [];
      const vacationPopupAcks: VacationPopupAck[] = [];
      const chfVacationRecords: ChfVacationRecord[] = [];
      const pendingGestorDataREvents: FirestoreGestorDataREventDoc[] = [];
      const staleProcessedGestorEventIds: string[] = [];
      const processedEventCutoffIso = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString();

      statisticsSnap.forEach(d => {
        const data = d.data() as any;
        if (!data) return;
        const docId = String(data.id || d.id || '');
        if (!docId || docId === SYNC_META_DOC_ID || data.docType === 'SYNC_META') return;

        if (data.docType === 'GESTOR_DATA_R_EVENT' && data.processed !== true) {
          pendingGestorDataREvents.push({
            id: d.id,
            source: 'primary',
            collectionName: 'statistics',
            data,
          });
        } else if (data.docType === 'GESTOR_DATA_R_EVENT_PROCESSED') {
          if (typeof data.processedAt === 'string' && data.processedAt < processedEventCutoffIso) {
            staleProcessedGestorEventIds.push(d.id);
          }
        } else if (data.docType === 'SALES_ENTRY' || docId.startsWith('sales-day-')) {
          if (typeof data.date === 'string' && typeof data.amount === 'number') {
            salesEntries.push(data as DailySalesEntry);
          }
        } else if (data.docType === 'SALES_POPUP_ACK' || docId.startsWith('sales-ack-')) {
          if (typeof data.mecanographicNumber === 'string') {
            salesPopupAcks.push(data as SalesPopupAck);
          }
        } else if (data.docType === 'IP_DAY_RECORD' || docId.startsWith('ip-day-')) {
          if (
            typeof data.mecanographicNumber === 'string' &&
            typeof data.date === 'string' &&
            Array.isArray(data.tasks)
          ) {
            ipDayRecords.push({
              id: `ip-day-${data.mecanographicNumber}-${data.date}`,
              docType: 'IP_DAY_RECORD',
              mecanographicNumber: data.mecanographicNumber,
              date: data.date,
              tasks: data.tasks.map((t: any) => ({
                taskId: t.taskId,
                description: t.description,
                type: t.type,
                source: t.source,
                status: t.status,
                ...(t.autoNotDoneAfterDeadline ? { autoNotDoneAfterDeadline: true } : {}),
                ...(t.answeredAt ? { answeredAt: t.answeredAt } : {}),
                ...(t.updatedAt ? { updatedAt: t.updatedAt } : {}),
              })),
              updatedAt: data.updatedAt || new Date().toISOString(),
            });
          }
        } else if (
          data.docType === 'IPA_DAY_SNAPSHOT' ||
          docId.startsWith('ipa-day-') ||
          data.docType === 'IPA_ADJUSTMENT' ||
          docId.startsWith('ipa-adj-')
        ) {
          legacyIpaStatisticIds.push(d.id);
          if (
            (data.docType === 'IPA_DAY_SNAPSHOT' || docId.startsWith('ipa-day-')) &&
            typeof data.mecanographicNumber === 'string' &&
            typeof data.date === 'string' &&
            Array.isArray(data.tasks)
          ) {
            ipDayRecords.push({
              id: `ip-day-${data.mecanographicNumber}-${data.date}`,
              docType: 'IP_DAY_RECORD',
              mecanographicNumber: data.mecanographicNumber,
              date: data.date,
              tasks: data.tasks.map((t: any) => ({
                taskId: t.taskId,
                description: t.description,
                type: t.type,
                source: t.source,
                status: t.status,
                ...(t.answeredAt ? { answeredAt: t.answeredAt } : {}),
                ...(t.updatedAt ? { updatedAt: t.updatedAt } : {}),
              })),
              updatedAt: data.updatedAt || new Date().toISOString(),
            });
          }
        } else if (data.docType === 'VACATION_PERIOD' || docId.startsWith('vac-period-')) {
          if (
            typeof data.mecanographicNumber === 'string' &&
            typeof data.startDate === 'string' &&
            typeof data.endDate === 'string'
          ) {
            vacationPeriods.push(data as VacationPeriod);
          }
        } else if (data.docType === 'VACATION_POPUP_ACK' || docId.startsWith('vac-ack-')) {
          if (typeof data.mecanographicNumber === 'string' && typeof data.lastSeenDate === 'string') {
            vacationPopupAcks.push(data as VacationPopupAck);
          }
        } else if (data.docType === 'CHF_VACATION_RECORD' || docId.startsWith('chf-vac-')) {
          if (typeof data.memberId === 'string' && Array.isArray(data.vacationDates)) {
            chfVacationRecords.push(data as ChfVacationRecord);
          }
        }
      });

      out.salesEntries = salesEntries;
      out.salesPopupAcks = salesPopupAcks;
      out.ipDayRecords = ipDayRecords;
      out.legacyIpaStatisticIds = legacyIpaStatisticIds;
      out.staleProcessedGestorEventIds = staleProcessedGestorEventIds;
      out.vacationPeriods = vacationPeriods;
      out.vacationPopupAcks = vacationPopupAcks;
      out.chfVacationRecords = chfVacationRecords;
      out.pendingGestorDataREvents = pendingGestorDataREvents;
    }

    const modeSuffix = deltaCols.length > 0 ? ` [delta: ${deltaCols.join(', ')}]` : '';
    console.log(
      `[Firebase] Hidratação concluída (${uniqueCols.join(', ')})${modeSuffix}: ${out.tasks?.length ?? '-'} tarefas, ${out.meals?.length ?? '-'} refeições, ${out.stocks?.length ?? '-'} stocks, ${out.pdes?.length ?? '-'} PDEs, ${out.imports?.length ?? '-'} importações, ${out.collaborators?.length ?? '-'} colaboradores, ${out.articles?.length ?? '-'} artigos.`
    );

    return out;
  } catch (error) {
    noteFirestoreError('loadCollectionsFromFirestore', error);
    return null;
  }
}

/**
 * Carrega todos os registos persistidos no Firestore para hidratar a base de dados em memória
 */
export async function loadAllFromFirestore(): Promise<FirestoreLoadedData | null> {
  return loadCollectionsFromFirestore(ALL_SYNC_COLLECTIONS);
}

/**
 * Carrega os registos da coleção 'audits' no Firestore sob demanda (usado na recuperação do histórico IPA).
 */
export async function loadAuditsFromFirestore(): Promise<AuditLog[]> {
  if (isFirestoreInQuotaBackoff()) return [];
  const firestore = initFirebase();
  if (!firestore) return [];

  try {
    const snap = await withTimeout(
      getDocs(collection(firestore, 'audits')),
      FIRESTORE_HYDRATE_TIMEOUT_MS,
      'loadAuditsFromFirestore',
      null
    );
    if (!snap) return [];

    const audits: AuditLog[] = [];
    snap.forEach(d => {
      const data = d.data() as AuditLog;
      if (data && data.action && data.timestamp) {
        audits.push({ ...data, id: data.id || d.id });
      }
    });
    console.log(`[Firebase] Carregados ${audits.length} registos de auditoria do Firestore para recuperação IPA.`);
    return audits;
  } catch (err) {
    noteFirestoreError('loadAuditsFromFirestore', err);
    return [];
  }
}

export type GestorDataREventSource = 'primary' | 'external';

export interface FirestoreGestorDataREventDoc {
  id: string;
  source: GestorDataREventSource;
  collectionName: string;
  data: Record<string, unknown>;
}

let externalGestorDataRDb: Firestore | null = null;
let externalGestorDataRInitialized = false;
const deniedCollectionsUntil = new Map<string, number>();

function resolveExternalGestorDataRFirebaseConfig(): ResolvedFirebaseConfig | null {
  const apiKey = cleanEnvValue(process.env.GESTOR_DATA_R_FIREBASE_API_KEY);
  const projectId = cleanEnvValue(process.env.GESTOR_DATA_R_FIREBASE_PROJECT_ID);
  const appId = cleanEnvValue(process.env.GESTOR_DATA_R_FIREBASE_APP_ID);
  if (!apiKey || !projectId || !appId) {
    return null;
  }

  const authDomain =
    cleanEnvValue(process.env.GESTOR_DATA_R_FIREBASE_AUTH_DOMAIN) || `${projectId}.firebaseapp.com`;
  const storageBucket =
    cleanEnvValue(process.env.GESTOR_DATA_R_FIREBASE_STORAGE_BUCKET) || `${projectId}.firebasestorage.app`;
  const messagingSenderId = cleanEnvValue(process.env.GESTOR_DATA_R_FIREBASE_MESSAGING_SENDER_ID);
  const firestoreDatabaseId =
    cleanEnvValue(process.env.GESTOR_DATA_R_FIREBASE_DATABASE_ID) || '(default)';

  return {
    apiKey,
    authDomain,
    projectId,
    storageBucket,
    messagingSenderId,
    appId,
    firestoreDatabaseId,
  };
}

export function hasExternalGestorDataRFirebaseConfig(): boolean {
  return resolveExternalGestorDataRFirebaseConfig() !== null;
}

function initExternalGestorDataRFirebase(): Firestore | null {
  if (externalGestorDataRInitialized && externalGestorDataRDb) {
    return externalGestorDataRDb;
  }

  const config = resolveExternalGestorDataRFirebaseConfig();
  if (!config) return null;

  try {
    const appName = 'gestor-data-r-external';
    const existing = getApps().find(a => a.name === appName);
    const app =
      existing ||
      initializeApp(
        {
          apiKey: config.apiKey,
          authDomain: config.authDomain,
          projectId: config.projectId,
          storageBucket: config.storageBucket,
          messagingSenderId: config.messagingSenderId,
          appId: config.appId,
        },
        appName
      );

    const databaseId = config.firestoreDatabaseId || '(default)';
    try {
      externalGestorDataRDb = initializeFirestore(
        app,
        { experimentalForceLongPolling: true },
        databaseId
      );
    } catch {
      externalGestorDataRDb = getFirestore(app, databaseId);
    }

    externalGestorDataRInitialized = true;
    console.log(
      `[Firebase] Ligação externa ao Gestor de Data R ativa (${config.projectId} / ${databaseId})`
    );
    return externalGestorDataRDb;
  } catch (err) {
    console.error('[Firebase] Erro ao inicializar ligação externa ao Gestor de Data R:', err);
    return null;
  }
}

function isPermissionDeniedError(err: unknown): boolean {
  const code = String((err as any)?.code || '').toLowerCase();
  const msg = String((err as any)?.message || err || '').toLowerCase();
  return (
    code.includes('permission-denied') ||
    msg.includes('permission_denied') ||
    msg.includes('missing or insufficient permissions')
  );
}

function buildTodayQueryBounds(targetDateStr: string): {
  isoDate: string;
  ptDate: string;
  ptDashDate: string;
  startWindowIso: string;
  endWindowIso: string;
  startWindowMs: number;
  endWindowMs: number;
  startWindowTimestamp: Timestamp;
  endWindowTimestamp: Timestamp;
} {
  const [y, m, d] = targetDateStr.split('-');
  const ptDate = y && m && d ? `${d}/${m}/${y}` : targetDateStr;
  const ptDashDate = y && m && d ? `${d}-${m}-${y}` : targetDateStr;
  // Recuar 2 horas face a 00:00 UTC e avançar 26 horas (até 02:00 do dia seguinte) para cobrir Europe/Lisbon
  const midnightMs = Date.parse(`${targetDateStr}T00:00:00.000Z`);
  const safeStartMs = Number.isFinite(midnightMs)
    ? midnightMs - 2 * 60 * 60 * 1000
    : Date.now() - 26 * 60 * 60 * 1000;
  const safeEndMs = Number.isFinite(midnightMs)
    ? midnightMs + 26 * 60 * 60 * 1000
    : Date.now() + 2 * 60 * 60 * 1000;
  const startDate = new Date(safeStartMs);
  const endDate = new Date(safeEndMs);
  return {
    isoDate: targetDateStr,
    ptDate,
    ptDashDate,
    startWindowIso: startDate.toISOString(),
    endWindowIso: endDate.toISOString(),
    startWindowMs: safeStartMs,
    endWindowMs: safeEndMs,
    startWindowTimestamp: Timestamp.fromDate(startDate),
    endWindowTimestamp: Timestamp.fromDate(endDate),
  };
}

function isNonGestorEventStatisticsDoc(docId: string, data: Record<string, unknown>): boolean {
  const docType = typeof data.docType === 'string' ? data.docType : '';
  if (
    docType === 'SYNC_META' ||
    docType === 'IP_DAY_RECORD' ||
    docType === 'IPA_DAY_SNAPSHOT' ||
    docType === 'IPA_ADJUSTMENT' ||
    docType === 'SALES_ENTRY' ||
    docType === 'SALES_POPUP_ACK' ||
    docType === 'VACATION_PERIOD' ||
    docType === 'VACATION_POPUP_ACK' ||
    docType === 'CHF_VACATION_RECORD'
  ) {
    return true;
  }
  if (
    docId === SYNC_META_DOC_ID ||
    docId.startsWith('stat-') ||
    docId.startsWith('ip-day-') ||
    docId.startsWith('ipa-day-') ||
    docId.startsWith('ipa-adj-') ||
    docId.startsWith('sales-day-') ||
    docId.startsWith('sales-ack-') ||
    docId.startsWith('vac-period-') ||
    docId.startsWith('vac-ack-') ||
    docId.startsWith('chf-vac-')
  ) {
    return true;
  }
  return false;
}

async function queryPendingEventsFromFirestoreInstance(
  firestore: Firestore,
  source: GestorDataREventSource,
  todayStr?: string
): Promise<FirestoreGestorDataREventDoc[]> {
  const foundMap = new Map<string, FirestoreGestorDataREventDoc>();
  const customCollection =
    source === 'external'
      ? cleanEnvValue(process.env.GESTOR_DATA_R_FIREBASE_COLLECTION)
      : '';
  const todayBounds = todayStr ? buildTodayQueryBounds(todayStr) : null;

  const runQuery = async (
    collectionName: string,
    q: ReturnType<typeof query>,
    labelSuffix: string,
    allowAlreadyProcessed = false
  ): Promise<number> => {
    const denyKey = `${source}:${collectionName}`;
    const deniedUntil = deniedCollectionsUntil.get(denyKey) || 0;
    if (Date.now() < deniedUntil) return 0;

    try {
      const snap = await withTimeout(
        getDocs(q),
        FIRESTORE_OP_TIMEOUT_MS,
        `loadPendingGestorDataREvents(${source}:${collectionName}:${labelSuffix})`,
        null
      );
      if (!snap) return 0;
      let added = 0;
      snap.forEach(d => {
        const data = (d.data() || {}) as Record<string, unknown>;
        if (collectionName === 'statistics' && isNonGestorEventStatisticsDoc(d.id, data)) {
          return;
        }
        if (allowAlreadyProcessed || data.processed !== true) {
          const key = `${collectionName}/${d.id}`;
          if (!foundMap.has(key)) {
            foundMap.set(key, { id: d.id, source, collectionName, data });
            added++;
          }
        }
      });
      return added;
    } catch (err) {
      if (isPermissionDeniedError(err)) {
        deniedCollectionsUntil.set(denyKey, Date.now() + 2 * 60 * 60 * 1000);
        console.warn(
          `[Firebase] Coleção "${collectionName}" (${source}) sem permissão de leitura; a ignorar durante 2h.`
        );
      } else {
        noteFirestoreError(`loadPendingGestorDataREvents(${source}:${collectionName}:${labelSuffix})`, err);
      }
      return 0;
    }
  };

  const queryEventCollection = async (collectionName: string) => {
    // Primeiro consultar diretamente o dia de hoje (evita corte por limit(250) quando há muitos eventos antigos
    // num projeto externo só de leitura e apanha documentos sem campo processed: false)
    if (todayBounds) {
      await runQuery(
        collectionName,
        query(collection(firestore, collectionName), where('date', '==', todayBounds.isoDate), limit(200)),
        'date_today'
      );
    }
    await runQuery(
      collectionName,
      query(collection(firestore, collectionName), where('processed', '==', false), limit(250)),
      'processed_false'
    );
  };

  // 1) Coleção dedicada 'gestor_data_r_events'
  await queryEventCollection('gestor_data_r_events');

  // 2) Coleção 'statistics' com docType == 'GESTOR_DATA_R_EVENT'
  await runQuery(
    'statistics',
    query(collection(firestore, 'statistics'), where('docType', '==', 'GESTOR_DATA_R_EVENT'), limit(250)),
    'statistics_doctype'
  );

  // 3) Coleção personalizada opcional (se definida em GESTOR_DATA_R_FIREBASE_COLLECTION)
  if (
    customCollection &&
    customCollection !== 'statistics' &&
    customCollection !== 'gestor_data_r_events' &&
    /^[A-Za-z0-9_-]{1,80}$/.test(customCollection)
  ) {
    await queryEventCollection(customCollection);
  }

  return Array.from(foundMap.values());
}

/**
 * Escuta em tempo real (onSnapshot) novos eventos do Gestor de Data R.
 * Inclui escuta filtrada por data de hoje (date == todayStr) para nunca sofrer cortes por eventos antigos
 * acumulados em projetos externos e consumir apenas 1 leitura por evento novo do dia.
 */
export function subscribePendingGestorDataREvents(
  onEvents: (docs: FirestoreGestorDataREventDoc[]) => void,
  onError?: (source: GestorDataREventSource, collectionName: string, err: unknown) => void,
  activeDates?: string | string[]
): () => void {
  const unsubscribers: Unsubscribe[] = [];
  const dateList = Array.from(
    new Set(
      (Array.isArray(activeDates) ? activeDates : activeDates ? [activeDates] : []).filter(Boolean)
    )
  );

  const attachListener = (
    firestore: Firestore,
    source: GestorDataREventSource,
    collectionName: string,
    queryMode: 'statistics_doctype' | 'processed_false' | 'date_exact',
    exactDate?: string
  ) => {
    const denyKey = `${source}:${collectionName}`;
    const deniedUntil = deniedCollectionsUntil.get(denyKey) || 0;
    if (Date.now() < deniedUntil) return;

    const q =
      queryMode === 'statistics_doctype'
        ? query(
            collection(firestore, collectionName),
            where('docType', '==', 'GESTOR_DATA_R_EVENT'),
            limit(250)
          )
        : queryMode === 'date_exact' && exactDate
        ? query(
            collection(firestore, collectionName),
            where('date', '==', exactDate),
            limit(200)
          )
        : query(
            collection(firestore, collectionName),
            where('processed', '==', false),
            limit(250)
          );

    const unsub = onSnapshot(
      q,
      snap => {
        if (snap.empty) return;
        const docs: FirestoreGestorDataREventDoc[] = [];
        snap.forEach(d => {
          const data = (d.data() || {}) as Record<string, unknown>;
          if (collectionName === 'statistics' && isNonGestorEventStatisticsDoc(d.id, data)) {
            return;
          }
          if (data.processed !== true) {
            docs.push({ id: d.id, source, collectionName, data });
          }
        });
        if (docs.length > 0) {
          onEvents(docs);
        }
      },
      err => {
        if (isPermissionDeniedError(err)) {
          deniedCollectionsUntil.set(denyKey, Date.now() + 2 * 60 * 60 * 1000);
          console.warn(
            `[Firebase] Listener GestorDataR desativado em "${collectionName}" (${source}) por falta de permissão.`
          );
          try {
            unsub();
          } catch {
            // ignore
          }
        } else {
          noteFirestoreError(`onSnapshot(${source}:${collectionName}:${queryMode})`, err);
          if (onError) {
            onError(source, collectionName, err);
          }
        }
      }
    );

    unsubscribers.push(unsub);
  };

  const attachEventCollectionListeners = (
    firestore: Firestore,
    source: GestorDataREventSource,
    collectionName: string
  ) => {
    attachListener(firestore, source, collectionName, 'processed_false');
    for (const dStr of dateList) {
      attachListener(firestore, source, collectionName, 'date_exact', dStr);
    }
  };

  const primaryFirestore = initFirebase();
  if (primaryFirestore) {
    attachEventCollectionListeners(primaryFirestore, 'primary', 'gestor_data_r_events');
    attachListener(primaryFirestore, 'primary', 'statistics', 'statistics_doctype');
  }

  const externalFirestore = initExternalGestorDataRFirebase();
  if (externalFirestore) {
    const customCollection = cleanEnvValue(process.env.GESTOR_DATA_R_FIREBASE_COLLECTION);
    attachEventCollectionListeners(externalFirestore, 'external', 'gestor_data_r_events');
    attachListener(externalFirestore, 'external', 'statistics', 'statistics_doctype');
    if (
      customCollection &&
      customCollection !== 'statistics' &&
      customCollection !== 'gestor_data_r_events' &&
      /^[A-Za-z0-9_-]{1,80}$/.test(customCollection)
    ) {
      attachEventCollectionListeners(externalFirestore, 'external', customCollection);
    }
  }

  return () => {
    for (const unsub of unsubscribers) {
      try {
        unsub();
      } catch {
        // ignore
      }
    }
  };
}

/**
 * Lê eventos pendentes da integração Gestor de Data R no Firestore:
 * - No projeto Firebase principal desta aplicação
 * - E, se configurado (GESTOR_DATA_R_FIREBASE_*), também no projeto Firebase da app Gestor de Data R
 */
export async function loadPendingGestorDataREventsFromFirestore(
  todayStr?: string
): Promise<FirestoreGestorDataREventDoc[]> {
  if (isFirestoreInQuotaBackoff()) return [];

  const results: FirestoreGestorDataREventDoc[] = [];

  const primaryFirestore = initFirebase();
  if (primaryFirestore) {
    const primaryEvents = await queryPendingEventsFromFirestoreInstance(
      primaryFirestore,
      'primary',
      todayStr
    );
    results.push(...primaryEvents);
  }

  const externalFirestore = initExternalGestorDataRFirebase();
  if (externalFirestore) {
    const externalEvents = await queryPendingEventsFromFirestoreInstance(
      externalFirestore,
      'external',
      todayStr
    );
    results.push(...externalEvents);
  }

  return results;
}

/**
 * Marca um documento de evento no Firestore como processado para evitar duplicação e poupar leituras.
 */
export async function markGestorDataREventProcessedInFirestore(
  docId: string,
  summary: {
    status: 'PROCESSED' | 'IGNORED' | 'LOCKED' | 'INVALID';
    updatedCount?: number;
    note?: string;
  },
  collectionName = 'statistics',
  source: GestorDataREventSource = 'primary'
): Promise<boolean> {
  if (isFirestoreInQuotaBackoff()) return false;
  const firestore =
    source === 'external' ? initExternalGestorDataRFirebase() : initFirebase();
  if (!firestore) return false;

  try {
    const updatePayload: Record<string, unknown> = {
      processed: true,
      processedAt: new Date().toISOString(),
      processedStatus: summary.status,
      processedUpdatedCount: summary.updatedCount ?? 0,
      processedNote: summary.note || '',
    };
    if (collectionName === 'statistics') {
      updatePayload.docType = 'GESTOR_DATA_R_EVENT_PROCESSED';
    }

    return await withTimeout(
      setDoc(
        doc(firestore, collectionName, docId),
        updatePayload,
        { merge: true }
      ).then(() => true),
      FIRESTORE_OP_TIMEOUT_MS,
      `markGestorDataREventProcessed(${source}:${collectionName}/${docId})`,
      false
    );
  } catch (err) {
    noteFirestoreError(`markGestorDataREventProcessed(${source}:${collectionName}/${docId})`, err);
    return false;
  }
}

async function queryTodayAllEventsFromFirestoreInstance(
  firestore: Firestore,
  source: GestorDataREventSource,
  todayStr: string
): Promise<FirestoreGestorDataREventDoc[]> {
  const foundMap = new Map<string, FirestoreGestorDataREventDoc>();
  const customCollection =
    source === 'external'
      ? cleanEnvValue(process.env.GESTOR_DATA_R_FIREBASE_COLLECTION)
      : '';
  const bounds = buildTodayQueryBounds(todayStr);

  const runQuery = async (
    collectionName: string,
    q: ReturnType<typeof query>,
    labelSuffix: string
  ): Promise<number> => {
    const denyKey = `${source}:${collectionName}`;
    const deniedUntil = deniedCollectionsUntil.get(denyKey) || 0;
    if (Date.now() < deniedUntil) return 0;

    try {
      const snap = await withTimeout(
        getDocs(q),
        FIRESTORE_OP_TIMEOUT_MS,
        `loadTodayGestorDataREvents(${source}:${collectionName}:${labelSuffix})`,
        null
      );
      if (!snap) return 0;
      let added = 0;
      snap.forEach(d => {
        const data = (d.data() || {}) as Record<string, unknown>;
        if (collectionName === 'statistics' && isNonGestorEventStatisticsDoc(d.id, data)) {
          return;
        }
        const key = `${collectionName}/${d.id}`;
        if (!foundMap.has(key)) {
          foundMap.set(key, { id: d.id, source, collectionName, data });
          added++;
        }
      });
      return added;
    } catch (err) {
      if (isPermissionDeniedError(err)) {
        deniedCollectionsUntil.set(denyKey, Date.now() + 2 * 60 * 60 * 1000);
      } else {
        noteFirestoreError(`loadTodayGestorDataREvents(${source}:${collectionName}:${labelSuffix})`, err);
      }
      return 0;
    }
  };

  const scanEventCollectionForToday = async (collectionName: string) => {
    let count = 0;
    count += await runQuery(
      collectionName,
      query(collection(firestore, collectionName), where('date', '==', bounds.isoDate), limit(250)),
      'date_iso'
    );
    if (count === 0) {
      count += await runQuery(
        collectionName,
        query(collection(firestore, collectionName), where('date', '==', bounds.ptDate), limit(250)),
        'date_pt'
      );
    }
    count += await runQuery(
      collectionName,
      query(
        collection(firestore, collectionName),
        where('createdAt', '>=', bounds.startWindowIso),
        where('createdAt', '<=', bounds.endWindowIso),
        limit(250)
      ),
      'createdAt_iso'
    );
    count += await runQuery(
      collectionName,
      query(
        collection(firestore, collectionName),
        where('createdAt', '>=', bounds.startWindowTimestamp),
        where('createdAt', '<=', bounds.endWindowTimestamp),
        limit(250)
      ),
      'createdAt_ts'
    );
    count += await runQuery(
      collectionName,
      query(
        collection(firestore, collectionName),
        where('processedAt', '>=', bounds.startWindowIso),
        where('processedAt', '<=', bounds.endWindowIso),
        limit(250)
      ),
      'processedAt_iso'
    );
    if (count === 0) {
      await runQuery(
        collectionName,
        query(collection(firestore, collectionName), where('date', '==', bounds.ptDashDate), limit(250)),
        'date_pt_dash'
      );
      await runQuery(
        collectionName,
        query(collection(firestore, collectionName), where('data', '==', bounds.isoDate), limit(250)),
        'data_iso'
      );
      await runQuery(
        collectionName,
        query(
          collection(firestore, collectionName),
          where('timestamp', '>=', bounds.startWindowIso),
          where('timestamp', '<=', bounds.endWindowIso),
          limit(250)
        ),
        'timestamp_iso'
      );
      await runQuery(
        collectionName,
        query(
          collection(firestore, collectionName),
          where('timestamp', '>=', bounds.startWindowTimestamp),
          where('timestamp', '<=', bounds.endWindowTimestamp),
          limit(250)
        ),
        'timestamp_ts'
      );
      await runQuery(
        collectionName,
        query(
          collection(firestore, collectionName),
          where('timestamp', '>=', bounds.startWindowMs),
          where('timestamp', '<=', bounds.endWindowMs),
          limit(250)
        ),
        'timestamp_ms'
      );
    }
  };

  // 1) Coleção dedicada 'gestor_data_r_events' (inclui pendentes, processados, ignorados ou sem campo processed)
  await scanEventCollectionForToday('gestor_data_r_events');

  // 2) Coleção 'statistics' (apenas documentos com docType GESTOR_DATA_R_EVENT ou processedAt/createdAt na janela do dia — 0 leituras de IP/férias/vendas)
  await runQuery(
    'statistics',
    query(collection(firestore, 'statistics'), where('docType', '==', 'GESTOR_DATA_R_EVENT'), limit(250)),
    'statistics_pending'
  );
  await runQuery(
    'statistics',
    query(
      collection(firestore, 'statistics'),
      where('processedAt', '>=', bounds.startWindowIso),
      where('processedAt', '<=', bounds.endWindowIso),
      limit(250)
    ),
    'statistics_processed_day'
  );
  await runQuery(
    'statistics',
    query(
      collection(firestore, 'statistics'),
      where('createdAt', '>=', bounds.startWindowIso),
      where('createdAt', '<=', bounds.endWindowIso),
      limit(250)
    ),
    'statistics_created_day'
  );

  // 3) Coleção personalizada opcional (GESTOR_DATA_R_FIREBASE_COLLECTION)
  if (
    customCollection &&
    customCollection !== 'statistics' &&
    customCollection !== 'gestor_data_r_events' &&
    /^[A-Za-z0-9_-]{1,80}$/.test(customCollection)
  ) {
    await scanEventCollectionForToday(customCollection);
  }

  return Array.from(foundMap.values());
}

/**
 * Lê TODOS os eventos do Gestor de Data R referentes ao dia indicado (incluindo os já marcados
 * como processados/ignorados anteriormente), filtrando diretamente por data/timestamp de hoje
 * para evitar cortes por limit() e poupar unidades de leitura.
 */
export async function loadTodayGestorDataREventsFromFirestore(
  todayStr: string
): Promise<FirestoreGestorDataREventDoc[]> {
  if (isFirestoreInQuotaBackoff() || !todayStr) return [];

  const results: FirestoreGestorDataREventDoc[] = [];

  const primaryFirestore = initFirebase();
  if (primaryFirestore) {
    const primaryEvents = await queryTodayAllEventsFromFirestoreInstance(
      primaryFirestore,
      'primary',
      todayStr
    );
    results.push(...primaryEvents);
  }

  const externalFirestore = initExternalGestorDataRFirebase();
  if (externalFirestore) {
    const externalEvents = await queryTodayAllEventsFromFirestoreInstance(
      externalFirestore,
      'external',
      todayStr
    );
    results.push(...externalEvents);
  }

  return results;
}

/**
 * Lê eventos já processados do Gestor de Data R para o dia indicado (usado na reconciliação/recuperação).
 */
export async function loadProcessedGestorDataREventsFromFirestore(
  todayStr?: string
): Promise<FirestoreGestorDataREventDoc[]> {
  if (todayStr) {
    return loadTodayGestorDataREventsFromFirestore(todayStr);
  }
  const todayUtc = new Date().toISOString().slice(0, 10);
  return loadTodayGestorDataREventsFromFirestore(todayUtc);
}





