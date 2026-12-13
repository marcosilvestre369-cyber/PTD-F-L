import crypto from 'crypto';

export type GestorDataREventType = 'ADD_DATE' | 'TREAT_R';
export type GestorDataRScope = 'AUTO' | 'COLLABORATOR' | 'ALL';

export interface ParsedGestorDataREvent {
  event: GestorDataREventType;
  date?: string;
  mecanographicNumber?: string;
  collaboratorName?: string;
  article?: string;
  sku?: string;
  details?: string;
  scope: GestorDataRScope;
}

const ADD_DATE_ALIASES = new Set([
  'ADD_DATE',
  'ADICIONAR_DATA',
  'DATA_ADICIONADA',
  'NOVA_DATA',
  'DATE_ADDED',
  'VALIDADE_ADICIONADA',
  'ADD_VALIDITY',
  'ADD_EXPIRY',
  'VERIFICAR_RS',
  'VERIFICAR_VALIDADES',
]);

const TREAT_R_ALIASES = new Set([
  'TREAT_R',
  'TREAT_RS',
  'TRATAR_R',
  'TRATAR_RS',
  'R_TRATADO',
  'RS_TRATADO',
  'DEPRECIADO',
  'DEPRECIADOS',
  'TREAT_EXPIRY',
]);

export function normalizeIntegrationText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function sanitizeOptionalString(raw: unknown, maxLength: number): { valid: boolean; value?: string } {
  if (raw === undefined || raw === null || raw === '') {
    return { valid: true, value: undefined };
  }
  if (typeof raw !== 'string' && typeof raw !== 'number') {
    return { valid: false };
  }
  const cleaned = String(raw)
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) {
    return { valid: true, value: undefined };
  }
  if (cleaned.length > maxLength) {
    return { valid: false };
  }
  return { valid: true, value: cleaned };
}

function isValidIsoDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function normalizeGestorDataREventType(raw: unknown): GestorDataREventType | null {
  if (typeof raw !== 'string') return null;
  const norm = normalizeIntegrationText(raw)
    .replace(/['’`]/g, '')
    .replace(/[\s-]+/g, '_');
  if (ADD_DATE_ALIASES.has(norm)) return 'ADD_DATE';
  if (TREAT_R_ALIASES.has(norm)) return 'TREAT_R';
  return null;
}

export function parseGestorDataREventPayload(
  body: unknown
): { ok: true; data: ParsedGestorDataREvent } | { ok: false; error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Payload inválido. Envie um objeto JSON.' };
  }

  const record = body as Record<string, unknown>;
  const rawEvent = record.event ?? record.type ?? record.action;
  const event = normalizeGestorDataREventType(rawEvent);
  if (!event) {
    return {
      ok: false,
      error: 'Evento inválido. Use "ADD_DATE" (adicionar data) ou "TREAT_R" (tratar R\'s).',
    };
  }

  const dateRes = sanitizeOptionalString(record.date ?? record.data, 16);
  if (!dateRes.valid) {
    return { ok: false, error: 'Campo "date" inválido.' };
  }
  if (dateRes.value && !isValidIsoDate(dateRes.value)) {
    return { ok: false, error: 'Formato de data inválido. Use AAAA-MM-DD.' };
  }

  const mecRes = sanitizeOptionalString(
    record.mecanographicNumber ?? record.mecanografico ?? record.employeeNumber ?? record.userId,
    32
  );
  if (!mecRes.valid) {
    return { ok: false, error: 'Campo "mecanographicNumber" inválido.' };
  }

  const nameRes = sanitizeOptionalString(
    record.collaboratorName ?? record.colaborador ?? record.userName ?? record.name ?? record.author,
    120
  );
  if (!nameRes.valid) {
    return { ok: false, error: 'Campo "collaboratorName" inválido.' };
  }

  const articleRes = sanitizeOptionalString(record.article ?? record.artigo ?? record.product, 160);
  if (!articleRes.valid) {
    return { ok: false, error: 'Campo "article" inválido.' };
  }

  const skuRes = sanitizeOptionalString(record.sku, 32);
  if (!skuRes.valid) {
    return { ok: false, error: 'Campo "sku" inválido.' };
  }

  const detailsRes = sanitizeOptionalString(record.details ?? record.note ?? record.observacao, 200);
  if (!detailsRes.valid) {
    return { ok: false, error: 'Campo "details" inválido.' };
  }

  const scopeRes = sanitizeOptionalString(record.scope, 24);
  if (!scopeRes.valid) {
    return { ok: false, error: 'Campo "scope" inválido.' };
  }
  let scope: GestorDataRScope = 'AUTO';
  if (scopeRes.value) {
    const normScope = normalizeIntegrationText(scopeRes.value);
    if (normScope === 'AUTO' || normScope === 'COLLABORATOR' || normScope === 'ALL') {
      scope = normScope;
    } else {
      return { ok: false, error: 'Campo "scope" inválido. Use "AUTO", "COLLABORATOR" ou "ALL".' };
    }
  }

  return {
    ok: true,
    data: {
      event,
      date: dateRes.value,
      mecanographicNumber: mecRes.value,
      collaboratorName: nameRes.value,
      article: articleRes.value,
      sku: skuRes.value,
      details: detailsRes.value,
      scope,
    },
  };
}

/**
 * Verifica se uma descrição de tarefa corresponde às tarefas alvo do evento Gestor de Data R:
 * - ADD_DATE -> "VERIFICAR R's e VALIDADES"
 * - TREAT_R  -> "DEPRECIADOS (APP R's)" e "DEPRECIADOS (PML)" (incluindo "DEPRECIADOS")
 */
export function matchesGestorDataRTargetTask(description: string, event: GestorDataREventType): boolean {
  const norm = normalizeIntegrationText(description).replace(/[’`]/g, "'");
  if (event === 'ADD_DATE') {
    return (
      norm.includes("VERIFICAR R'S") ||
      norm.includes('VERIFICAR RS') ||
      (norm.includes('VERIFICAR') && norm.includes('VALIDAD'))
    );
  }
  // TREAT_R marca DEPRECIADOS (APP R's) e DEPRECIADOS (PML)
  return norm.includes('DEPRECIAD');
}

/**
 * Indica se a tarefa é gerida automaticamente pela app Gestor de Data R
 * (não pode ser marcada manualmente por colaboradores).
 */
export function isAutoManagedGestorDataRTask(description: string): boolean {
  return (
    matchesGestorDataRTargetTask(description, 'ADD_DATE') ||
    matchesGestorDataRTargetTask(description, 'TREAT_R')
  );
}

/**
 * Comparação em tempo constante do segredo partilhado do webhook.
 */
export function verifyTimingSafeSecret(expectedSecret: string, providedSecret: string): boolean {
  if (!expectedSecret || !providedSecret) return false;
  const expectedHash = crypto.createHash('sha256').update(expectedSecret, 'utf8').digest();
  const providedHash = crypto.createHash('sha256').update(providedSecret, 'utf8').digest();
  return crypto.timingSafeEqual(expectedHash, providedHash);
}
