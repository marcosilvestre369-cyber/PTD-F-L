import crypto from 'crypto';

export type GestorDataREventType = 'ADD_DATE' | 'TREAT_R';
export type GestorDataRScope = 'AUTO' | 'COLLABORATOR' | 'ALL';

export interface ParsedGestorDataREvent {
  event: GestorDataREventType;
  date?: string;
  actionDate?: string;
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
  'ADD_R',
  'ADD_RS',
  'ADICIONAR_R',
  'ADICIONAR_RS',
  'NOVO_R',
  'NOVOS_RS',
  'R_ADICIONADO',
  'RS_ADICIONADO',
  'REGISTAR_R',
  'REGISTAR_RS',
  'REGISTRAR_R',
  'REGISTRAR_RS',
  'CREATE_R',
  'CREATE_DATE',
  'ADD_ARTICLE',
  'ADICIONAR_ARTIGO',
  'NOVO_ARTIGO',
  'ARTIGO_ADICIONADO',
  'ADD_ITEM',
  'ADICIONAR_ITEM',
  'VALIDADE',
  'DATA',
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
  'TRATADO',
  'TRATAR',
  'RESOLVER_R',
  'RESOLVER_RS',
  'R_RESOLVIDO',
  'CONCLUIR_R',
  'CONCLUIR_RS',
  'DEPRECIAR',
  'MARK_TREATED',
  'TREAT_ARTICLE',
  'TRATAR_ARTIGO',
]);

export function normalizeIntegrationText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function sanitizeOptionalString(
  raw: unknown,
  maxLength: number,
  options?: { truncate?: boolean }
): { valid: boolean; value?: string } {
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
    if (options?.truncate) {
      return { valid: true, value: cleaned.slice(0, maxLength).trim() };
    }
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

function formatDateToLisbonYmd(date: Date): string | null {
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Lisbon',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const year = parts.find(p => p.type === 'year')?.value;
  const month = parts.find(p => p.type === 'month')?.value;
  const day = parts.find(p => p.type === 'day')?.value;
  if (!year || !month || !day) return null;
  const formatted = `${year}-${month}-${day}`;
  return isValidIsoDate(formatted) ? formatted : null;
}

function parseFlexibleDate(raw: unknown): { valid: boolean; value?: string } {
  if (raw === undefined || raw === null || raw === '') {
    return { valid: true, value: undefined };
  }

  if (raw instanceof Date) {
    const formatted = formatDateToLisbonYmd(raw);
    return formatted ? { valid: true, value: formatted } : { valid: false };
  }

  // Suporta objetos Timestamp do Firestore ({ toDate() } ou { seconds / _seconds })
  if (typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if (typeof obj.toDate === 'function') {
      try {
        const dt = (obj.toDate as () => Date)();
        const formatted = dt instanceof Date ? formatDateToLisbonYmd(dt) : null;
        return formatted ? { valid: true, value: formatted } : { valid: false };
      } catch {
        return { valid: false };
      }
    }
    const seconds =
      typeof obj.seconds === 'number'
        ? obj.seconds
        : typeof obj._seconds === 'number'
        ? obj._seconds
        : null;
    if (seconds !== null && Number.isFinite(seconds)) {
      const formatted = formatDateToLisbonYmd(new Date(seconds * 1000));
      return formatted ? { valid: true, value: formatted } : { valid: false };
    }
    return { valid: false };
  }

  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const ms = raw > 1e12 ? raw : raw > 1e9 ? raw * 1000 : null;
    if (ms !== null) {
      const formatted = formatDateToLisbonYmd(new Date(ms));
      return formatted ? { valid: true, value: formatted } : { valid: false };
    }
    return { valid: false };
  }

  if (typeof raw !== 'string') {
    return { valid: false };
  }

  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return { valid: true, value: undefined };
  if (cleaned.length > 40) return { valid: false };

  // 1) Formato exato AAAA-MM-DD ou AAAA/MM/DD
  const isoSlashMatch = cleaned.match(/^(\d{4})[/-](\d{2})[/-](\d{2})$/);
  if (isoSlashMatch) {
    const iso = `${isoSlashMatch[1]}-${isoSlashMatch[2]}-${isoSlashMatch[3]}`;
    return isValidIsoDate(iso) ? { valid: true, value: iso } : { valid: false };
  }

  // 2) Formato português DD/MM/AAAA ou DD-MM-AAAA
  const ptMatch = cleaned.match(/^(\d{2})[/-](\d{2})[/-](\d{4})$/);
  if (ptMatch) {
    const iso = `${ptMatch[3]}-${ptMatch[2]}-${ptMatch[1]}`;
    return isValidIsoDate(iso) ? { valid: true, value: iso } : { valid: false };
  }

  // 3) Timestamp ISO completo (ex: 2026-12-13T10:30:00.000Z ou 2026-12-13 10:30:00)
  if (/^\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}/.test(cleaned)) {
    const parsedDt = new Date(cleaned);
    const formatted = formatDateToLisbonYmd(parsedDt);
    return formatted ? { valid: true, value: formatted } : { valid: false };
  }

  return { valid: false };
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
  const rawEvent =
    record.event ??
    record.evento ??
    record.type ??
    record.tipo ??
    record.action ??
    record.acao;
  const event = normalizeGestorDataREventType(rawEvent);
  if (!event) {
    return {
      ok: false,
      error: 'Evento inválido. Use "ADD_DATE" (adicionar data) ou "TREAT_R" (tratar R\'s).',
    };
  }

  const rawActionTimestamp =
    record.createdAt ?? record.timestamp ?? record.processedAt ?? record.updatedAt;
  let actionDate: string | undefined;
  if (rawActionTimestamp !== undefined && rawActionTimestamp !== null && rawActionTimestamp !== '') {
    const tsRes = parseFlexibleDate(rawActionTimestamp);
    if (tsRes.valid && tsRes.value) {
      actionDate = tsRes.value;
    }
  }

  const explicitRawDate = record.date ?? record.data ?? record.eventDate;
  let parsedDate: string | undefined;
  if (explicitRawDate !== undefined && explicitRawDate !== null && explicitRawDate !== '') {
    const dateRes = parseFlexibleDate(explicitRawDate);
    if (!dateRes.valid) {
      if (actionDate) {
        parsedDate = actionDate;
      } else {
        return { ok: false, error: 'Formato de data inválido. Use AAAA-MM-DD ou DD/MM/AAAA.' };
      }
    } else {
      parsedDate = dateRes.value;
    }
  } else if (actionDate) {
    parsedDate = actionDate;
  }

  const nestedUser =
    record.user && typeof record.user === 'object' && !Array.isArray(record.user)
      ? (record.user as Record<string, unknown>)
      : null;

  const rawMec =
    record.mecanographicNumber ??
    record.mecanografico ??
    record.numeroMecanografico ??
    record.numMecanografico ??
    record.employeeNumber ??
    record.employeeId ??
    record.mec ??
    record.numero ??
    record.colabNumber ??
    record.staffNumber ??
    record.operatorId ??
    record.collaboratorNumber ??
    record.collaboratorId ??
    record.userId ??
    nestedUser?.mecanographicNumber ??
    nestedUser?.mecanografico ??
    nestedUser?.employeeNumber ??
    nestedUser?.employeeId ??
    nestedUser?.numero ??
    nestedUser?.id;

  const mecRes = sanitizeOptionalString(rawMec, 32);
  if (!mecRes.valid) {
    return { ok: false, error: 'Campo "mecanographicNumber" inválido.' };
  }

  const rawName =
    record.collaboratorName ??
    record.colaboradorNome ??
    record.colaborador ??
    record.nomeColaborador ??
    record.nome ??
    record.displayName ??
    record.userDisplayName ??
    record.userName ??
    record.username ??
    record.name ??
    record.operator ??
    record.operador ??
    record.funcionario ??
    record.responsavel ??
    record.utilizador ??
    record.actor ??
    record.author ??
    record.addedBy ??
    record.createdBy ??
    record.treatedBy ??
    record.updatedBy ??
    record.completedBy ??
    record.tratadoPor ??
    record.adicionadoPor ??
    (typeof record.user === 'string' ? record.user : undefined) ??
    nestedUser?.collaboratorName ??
    nestedUser?.displayName ??
    nestedUser?.fullName ??
    nestedUser?.name ??
    nestedUser?.nome;

  const nameRes = sanitizeOptionalString(rawName, 120, { truncate: true });
  if (!nameRes.valid) {
    return { ok: false, error: 'Campo "collaboratorName" inválido.' };
  }

  let finalMec = mecRes.value;
  let finalName = nameRes.value;
  if (!finalMec && !finalName) {
    const rawEmail = record.email ?? record.userEmail ?? nestedUser?.email;
    if (typeof rawEmail === 'string' && rawEmail.includes('@')) {
      const localPart = rawEmail.split('@')[0].trim();
      const digitsMatch = localPart.match(/\b(\d{4,10})\b/);
      if (digitsMatch) {
        finalMec = digitsMatch[1];
      } else {
        const nameCandidate = localPart.replace(/[._-]+/g, ' ').replace(/\s+/g, ' ').trim();
        if (nameCandidate.length >= 2) {
          finalName = nameCandidate.slice(0, 120);
        }
      }
    }
  }

  const articleRes = sanitizeOptionalString(
    record.article ?? record.artigo ?? record.product ?? record.produto,
    160,
    { truncate: true }
  );
  if (!articleRes.valid) {
    return { ok: false, error: 'Campo "article" inválido.' };
  }

  const skuRes = sanitizeOptionalString(record.sku, 32);
  if (!skuRes.valid) {
    return { ok: false, error: 'Campo "sku" inválido.' };
  }

  const detailsRes = sanitizeOptionalString(
    record.details ?? record.note ?? record.observacao,
    200,
    { truncate: true }
  );
  if (!detailsRes.valid) {
    return { ok: false, error: 'Campo "details" inválido.' };
  }

  const scopeRes = sanitizeOptionalString(record.scope, 24);
  if (!scopeRes.valid) {
    return { ok: false, error: 'Campo "scope" inválido.' };
  }
  let scope: GestorDataRScope = 'COLLABORATOR';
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
      date: parsedDate,
      ...(actionDate ? { actionDate } : {}),
      mecanographicNumber: finalMec,
      collaboratorName: finalName,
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
