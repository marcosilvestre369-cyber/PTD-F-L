import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { initializeApp } from 'firebase/app';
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
  writeBatch,
  Firestore,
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
  IpDayRecord,
  VacationPeriod,
  VacationPopupAck,
  ChfVacationRecord,
  RItem,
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
let consecutiveQuotaHits = 0;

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
    consecutiveQuotaHits = Math.min(consecutiveQuotaHits + 1, 5);
    const backoffMs = Math.min(60_000 * consecutiveQuotaHits, 300_000);
    quotaBackoffUntil = Date.now() + backoffMs;
    console.warn(
      `[Firebase] Limite de quota atingido em ${label}. Pausa de proteção de ${Math.round(backoffMs / 1000)}s ativada.`
    );
  } else {
    console.warn(`[Firebase] Erro em ${label}:`, err);
  }
}

function noteFirestoreSuccess() {
  if (consecutiveQuotaHits > 0) {
    consecutiveQuotaHits = 0;
  }
}

export function isFirestoreInQuotaBackoff(): boolean {
  return Date.now() < quotaBackoffUntil;
}

/**
 * Garante que um documento nunca excede o limite de 1 MiB do Firestore
 * (ex: pedidos PDE com várias fotografias em base64) e assegura updatedAt para consultas delta.
 */
function prepareDocumentForFirestore(collectionName: string, docData: any): any {
  const clean = sanitizeForFirestore(docData);
  if (
    clean &&
    typeof clean === 'object' &&
    !Array.isArray(clean) &&
    DELTA_SUPPORTED_COLLECTIONS.has(collectionName as SyncCollectionName) &&
    typeof clean.updatedAt !== 'string'
  ) {
    clean.updatedAt = new Date().toISOString();
  }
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
    noteFirestoreSuccess();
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
    noteFirestoreSuccess();
    return true;
  } catch (err) {
    noteFirestoreError(`deleteDocumentsBatch(${collectionName})`, err);
    return false;
  }
}

/**
 * Remove todos os documentos de uma coleção no Firestore cujo campo iguale o valor indicado.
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
    ipDayRecords?: IpDayRecord[];
    vacationPeriods?: VacationPeriod[];
    vacationPopupAcks?: VacationPopupAck[];
    chfVacationRecords?: ChfVacationRecord[];
    rItems?: RItem[];
  },
  options?: { includeArticles?: boolean }
): Promise<boolean> {
  const firestore = initFirebase();
  if (!firestore) return false;

  try {
    const statisticsDocs: Array<{ id: string } & Record<string, any>> = [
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
      ['items', data.rItems || []],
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
    const ok = await withTimeout(
      setDoc(doc(firestore, collectionName, id), cleanData).then(() => true),
      FIRESTORE_OP_TIMEOUT_MS,
      `syncDocument(${collectionName}/${id})`,
      false
    );
    if (ok) noteFirestoreSuccess();
    return ok;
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
    const ok = await withTimeout(
      deleteDoc(doc(firestore, collectionName, id)).then(() => true),
      FIRESTORE_OP_TIMEOUT_MS,
      `deleteDocument(${collectionName}/${id})`,
      false
    );
    if (ok) noteFirestoreSuccess();
    return ok;
  } catch (err) {
    noteFirestoreError(`deleteDocument(${collectionName}/${id})`, err);
    return false;
  }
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
  'items',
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
    noteFirestoreSuccess();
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
    const ok = await withTimeout(
      setDoc(doc(firestore, 'statistics', SYNC_META_DOC_ID), payload, { merge: true }).then(
        () => true
      ),
      FIRESTORE_OP_TIMEOUT_MS,
      'updateFirestoreSyncMeta',
      false
    );
    if (ok) noteFirestoreSuccess();
    return ok;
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
  ipDayRecords?: IpDayRecord[];
  legacyIpaStatisticIds?: string[];
  legacySalesStatisticIds?: string[];
  legacyGestorEventIds?: string[];
  vacationPeriods?: VacationPeriod[];
  vacationPopupAcks?: VacationPopupAck[];
  chfVacationRecords?: ChfVacationRecord[];
  rItems?: RItem[];
}

export const DELTA_SUPPORTED_COLLECTIONS: ReadonlySet<SyncCollectionName> = new Set([
  'tasks',
  'stocks',
  'pdes',
  'collaborators',
  'articles',
  'items',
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

    noteFirestoreSuccess();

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

    const itemsSnap = snapMap.get('items');
    if (itemsSnap) {
      const rItems: RItem[] = [];
      itemsSnap.forEach(d => {
        const data = d.data() as RItem;
        if (data && (data.id || d.id)) {
          rItems.push({ ...data, id: data.id || d.id });
        }
      });
      out.rItems = rItems;
    }

    const statisticsSnap = snapMap.get('statistics');
    if (statisticsSnap) {
      const ipDayRecords: IpDayRecord[] = [];
      const legacyIpaStatisticIds: string[] = [];
      const legacySalesStatisticIds: string[] = [];
      const legacyGestorEventIds: string[] = [];
      const vacationPeriods: VacationPeriod[] = [];
      const vacationPopupAcks: VacationPopupAck[] = [];
      const chfVacationRecords: ChfVacationRecord[] = [];

      statisticsSnap.forEach(d => {
        const data = d.data() as any;
        if (!data) return;
        const docId = String(data.id || d.id || '');
        if (!docId || docId === SYNC_META_DOC_ID || data.docType === 'SYNC_META') return;

        if (
          data.docType === 'GESTOR_DATA_R_EVENT' ||
          data.docType === 'GESTOR_DATA_R_EVENT_PROCESSED'
        ) {
          legacyGestorEventIds.push(d.id);
        } else if (
          data.docType === 'SALES_ENTRY' ||
          docId.startsWith('sales-day-') ||
          data.docType === 'SALES_POPUP_ACK' ||
          docId.startsWith('sales-ack-')
        ) {
          legacySalesStatisticIds.push(d.id);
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

      out.ipDayRecords = ipDayRecords;
      out.legacyIpaStatisticIds = legacyIpaStatisticIds;
      out.legacySalesStatisticIds = legacySalesStatisticIds;
      out.legacyGestorEventIds = legacyGestorEventIds;
      out.vacationPeriods = vacationPeriods;
      out.vacationPopupAcks = vacationPopupAcks;
      out.chfVacationRecords = chfVacationRecords;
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
 * Carrega os registos da coleção 'audits' no Firestore sob demanda (apenas na recuperação inicial de histórico IP).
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
    console.log(`[Firebase] Carregados ${audits.length} registos de auditoria do Firestore para recuperação IP.`);
    return audits;
  } catch (err) {
    noteFirestoreError('loadAuditsFromFirestore', err);
    return [];
  }
}
