import type {
  Article,
  RItem,
  RItemLocation,
  RItemStatus,
  RItemTreatmentType,
} from '../src/types/index.ts';

export const PROTECTED_PASTAS_UPDATED_AT = '2026-12-15T00:00:00.000Z';

export const PROTECTED_PASTAS_ARTICLES: ReadonlyArray<Article> = [
  {
    id: 'art-7833378',
    sku: '7833378',
    description: 'Pasta Pistachio Cnt 300g',
    unit: 'EA',
    category: 'Pastas',
    active: true,
    createdAt: PROTECTED_PASTAS_UPDATED_AT,
    updatedAt: PROTECTED_PASTAS_UPDATED_AT,
  },
  {
    id: 'art-7833380',
    sku: '7833380',
    description: 'Pasta Avelã Cnt 300g',
    unit: 'EA',
    category: 'Pastas',
    active: true,
    createdAt: PROTECTED_PASTAS_UPDATED_AT,
    updatedAt: PROTECTED_PASTAS_UPDATED_AT,
  },
  {
    id: 'art-7833377',
    sku: '7833377',
    description: 'Pasta Caju Cnt 300g',
    unit: 'EA',
    category: 'Pastas',
    active: true,
    createdAt: PROTECTED_PASTAS_UPDATED_AT,
    updatedAt: PROTECTED_PASTAS_UPDATED_AT,
  },
  {
    id: 'art-7833329',
    sku: '7833329',
    description: 'Pasta Amêndoa Cnt 300g',
    unit: 'EA',
    category: 'Pastas',
    active: true,
    createdAt: PROTECTED_PASTAS_UPDATED_AT,
    updatedAt: PROTECTED_PASTAS_UPDATED_AT,
  },
  {
    id: 'art-7833375',
    sku: '7833375',
    description: 'Pasta Amendoim Cnt 300g',
    unit: 'EA',
    category: 'Pastas',
    active: true,
    createdAt: PROTECTED_PASTAS_UPDATED_AT,
    updatedAt: PROTECTED_PASTAS_UPDATED_AT,
  },
];

export const PROTECTED_PASTAS_SKUS = new Set(PROTECTED_PASTAS_ARTICLES.map(a => a.sku));
export const PROTECTED_PASTAS_IDS = new Set(PROTECTED_PASTAS_ARTICLES.map(a => a.id));

export function stripAccentsLower(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function normalizeRCategorySlug(raw: string | undefined | null): string {
  const clean = stripAccentsLower(String(raw || ''));
  if (!clean) return 'frutas';
  if (clean === 'pastas' || clean === 'pastas fs' || clean === 'pastas_fs') return 'pastas';
  if (clean === 'frutas bio' || clean === 'frutas_bio' || clean === 'frutas-bio') return 'frutas_bio';
  if (clean === 'legumes bio' || clean === 'legumes_bio' || clean === 'legumes-bio') return 'legumes_bio';
  if (
    clean === 'especialidades bio' ||
    clean === 'especialidades_bio' ||
    clean === 'especialidades-bio'
  ) {
    return 'especialidades_bio';
  }
  if (clean === 'frutas' || clean === 'fruta') return 'frutas';
  if (clean === 'legumes' || clean === 'legume') return 'legumes';
  if (clean === 'especialidades' || clean === 'especialidade') return 'especialidades';
  return clean.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'frutas';
}

export function isPastaCategoryOrSku(category?: string | null, sku?: string | null): boolean {
  const slug = normalizeRCategorySlug(category);
  if (slug === 'pastas') return true;
  const cleanSku = String(sku || '').trim();
  if (cleanSku && PROTECTED_PASTAS_SKUS.has(cleanSku)) return true;
  return false;
}

export function isValidIsoDate(dateStr: string): boolean {
  if (typeof dateStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return false;
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return false;
  if (y < 2020 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function shiftIsoDate(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const shifted = new Date(Date.UTC(y, m - 1, d) + deltaDays * 86_400_000);
  return shifted.toISOString().slice(0, 10);
}

export function computePastaDates(productionDate: string): {
  productionDate: string;
  rDate: string;
  expiryDate: string;
} {
  const expiryDate = shiftIsoDate(productionDate, 30);
  const rDate = shiftIsoDate(expiryDate, -7); // productionDate + 23 dias
  return {
    productionDate,
    rDate,
    expiryDate,
  };
}

export function normalizeRItemLocation(raw: unknown): RItemLocation {
  const clean = stripAccentsLower(String(raw || ''));
  if (clean === 'armazem' || clean === 'camara' || clean === 'reserva') {
    return 'armazem';
  }
  return 'loja';
}

export function normalizeRItemStatus(raw: unknown): RItemStatus {
  const clean = stripAccentsLower(String(raw || ''));
  if (clean === 'tratado') return 'tratado';
  if (clean === 'nao_encontrado' || clean === 'nao encontrado') return 'nao_encontrado';
  return 'pendente';
}

export function normalizeRItemTreatmentType(
  raw: unknown,
  status: RItemStatus
): RItemTreatmentType | undefined {
  if (status === 'pendente') return undefined;
  const clean = stripAccentsLower(String(raw || ''));
  if (clean === 'nao_encontrado' || status === 'nao_encontrado') {
    return 'nao_encontrado';
  }
  return 'normal';
}

export function sanitizeShortText(value: unknown, maxLen: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim().slice(0, maxLen);
  return trimmed.length > 0 ? trimmed : undefined;
}

export function normalizeRItemRecord(raw: any): RItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || '').trim();
  const rDate = String(raw.rDate || '').trim();
  const productName = String(raw.productName || '').trim();
  if (!id || !isValidIsoDate(rDate) || !productName) return null;

  const productCode = sanitizeShortText(raw.productCode, 40);
  const category = isPastaCategoryOrSku(raw.category, productCode)
    ? 'pastas'
    : normalizeRCategorySlug(raw.category);
  const quantityNum = Math.floor(Number(raw.quantity));
  const quantity = Number.isFinite(quantityNum) && quantityNum >= 1 ? quantityNum : 1;
  const status = normalizeRItemStatus(raw.status);
  const treatmentType = normalizeRItemTreatmentType(raw.treatmentType, status);
  const location = normalizeRItemLocation(raw.location);
  const addedAt =
    typeof raw.addedAt === 'string' && raw.addedAt.trim()
      ? raw.addedAt.trim()
      : new Date().toISOString();
  const updatedAt =
    typeof raw.updatedAt === 'string' && raw.updatedAt.trim()
      ? raw.updatedAt.trim()
      : typeof raw.treatedAt === 'string' && raw.treatedAt.trim()
      ? raw.treatedAt.trim()
      : addedAt;

  const item: RItem = {
    id,
    rDate,
    productName,
    ...(productCode ? { productCode } : {}),
    category,
    quantity,
    unit: 'un',
    location,
    ...(sanitizeShortText(raw.subLocation, 120)
      ? { subLocation: sanitizeShortText(raw.subLocation, 120) }
      : {}),
    ...(sanitizeShortText(raw.notes, 500) ? { notes: sanitizeShortText(raw.notes, 500) } : {}),
    addedByNumber: String(raw.addedByNumber || '').trim() || '00000',
    addedByName: String(raw.addedByName || '').trim() || 'Colaborador',
    addedAt,
    status,
    updatedAt,
  };

  if (typeof raw.productionDate === 'string' && isValidIsoDate(raw.productionDate)) {
    item.productionDate = raw.productionDate;
  }
  if (typeof raw.expiryDate === 'string' && isValidIsoDate(raw.expiryDate)) {
    item.expiryDate = raw.expiryDate;
  }

  if (status !== 'pendente') {
    item.treatmentType = treatmentType;
    if (typeof raw.treatedAt === 'string' && raw.treatedAt.trim()) {
      item.treatedAt = raw.treatedAt.trim();
    }
    if (typeof raw.treatedByNumber === 'string' && raw.treatedByNumber.trim()) {
      item.treatedByNumber = raw.treatedByNumber.trim();
    }
    if (typeof raw.treatedByName === 'string' && raw.treatedByName.trim()) {
      item.treatedByName = raw.treatedByName.trim();
    }
    if (raw.depreciatedQuantity !== undefined && raw.depreciatedQuantity !== null) {
      const dep = Math.floor(Number(raw.depreciatedQuantity));
      if (Number.isFinite(dep) && dep >= 0) {
        item.depreciatedQuantity = dep;
      }
    } else if (status === 'nao_encontrado') {
      item.depreciatedQuantity = 0;
    }
  }

  return item;
}
