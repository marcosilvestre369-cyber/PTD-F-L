import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { Article, RItem } from '../types/index.ts';

export const PROTECTED_PASTAS_SKUS = new Set([
  '7833378',
  '7833380',
  '7833377',
  '7833329',
  '7833375',
]);

export const PROTECTED_PASTAS_LIST = [
  { id: 'art-7833378', sku: '7833378', description: 'Pasta Pistachio Cnt 300g', category: 'Pastas' },
  { id: 'art-7833380', sku: '7833380', description: 'Pasta Avelã Cnt 300g', category: 'Pastas' },
  { id: 'art-7833377', sku: '7833377', description: 'Pasta Caju Cnt 300g', category: 'Pastas' },
  { id: 'art-7833329', sku: '7833329', description: 'Pasta Amêndoa Cnt 300g', category: 'Pastas' },
  { id: 'art-7833375', sku: '7833375', description: 'Pasta Amendoim Cnt 300g', category: 'Pastas' },
] as const;

export function stripAccentsLower(value: string): string {
  return String(value || '')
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

export function isPastaArticle(article: Pick<Article, 'category' | 'sku'>): boolean {
  return (
    normalizeRCategorySlug(article.category) === 'pastas' ||
    PROTECTED_PASTAS_SKUS.has(String(article.sku || '').trim())
  );
}

export function isPastaRItem(item: Pick<RItem, 'category' | 'productCode'>): boolean {
  return (
    normalizeRCategorySlug(item.category) === 'pastas' ||
    PROTECTED_PASTAS_SKUS.has(String(item.productCode || '').trim())
  );
}

export const CATEGORY_LABELS: Record<string, string> = {
  frutas: 'Frutas',
  legumes: 'Legumes',
  especialidades: 'Especialidades',
  frutas_bio: 'Frutas Bio',
  legumes_bio: 'Legumes Bio',
  especialidades_bio: 'Especialidades Bio',
  pastas: 'Pastas',
};

export function getRCategoryLabel(category: string): string {
  const slug = normalizeRCategorySlug(category);
  if (CATEGORY_LABELS[slug]) return CATEGORY_LABELS[slug];
  return category
    .replace(/_/g, ' ')
    .replace(/\b\w/g, ch => ch.toUpperCase());
}

export function getRCategoryBadgeClasses(category: string): string {
  const slug = normalizeRCategorySlug(category);
  switch (slug) {
    case 'frutas':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60';
    case 'legumes':
      return 'bg-lime-50 text-lime-700 border-lime-200 dark:bg-lime-950/40 dark:text-lime-300 dark:border-lime-800/60';
    case 'especialidades':
      return 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800/60';
    case 'frutas_bio':
      return 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-800/60';
    case 'legumes_bio':
      return 'bg-green-50 text-green-700 border-green-200 dark:bg-green-950/40 dark:text-green-300 dark:border-green-800/60';
    case 'especialidades_bio':
      return 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800/60';
    case 'pastas':
      return 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
  }
}

export function getRCategoryBarColor(category: string): string {
  const slug = normalizeRCategorySlug(category);
  switch (slug) {
    case 'frutas':
      return 'bg-emerald-500';
    case 'legumes':
      return 'bg-lime-500';
    case 'especialidades':
      return 'bg-sky-500';
    case 'frutas_bio':
      return 'bg-teal-500';
    case 'legumes_bio':
      return 'bg-green-600';
    case 'especialidades_bio':
      return 'bg-indigo-500';
    case 'pastas':
      return 'bg-amber-500';
    default:
      return 'bg-slate-500';
  }
}

// ---------------- DATAS (Europe/Lisbon) ----------------

export function getLisbonTodayIso(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Lisbon',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  return `${map.year}-${map.month}-${map.day}`;
}

export function getLisbonDateFromIso(isoTimestamp?: string): string {
  if (!isoTimestamp) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoTimestamp)) return isoTimestamp;
  const d = new Date(isoTimestamp);
  if (Number.isNaN(d.getTime())) return isoTimestamp.slice(0, 10);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Lisbon',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  return `${map.year}-${map.month}-${map.day}`;
}

export function shiftIsoDate(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d) + deltaDays * 86_400_000);
  return dt.toISOString().slice(0, 10);
}

export function diffDaysIso(fromIso: string, toIso: string): number {
  const [fy, fm, fd] = fromIso.split('-').map(Number);
  const [ty, tm, td] = toIso.split('-').map(Number);
  const fromMs = Date.UTC(fy, fm - 1, fd);
  const toMs = Date.UTC(ty, tm - 1, td);
  return Math.round((toMs - fromMs) / 86_400_000);
}

export function formatDatePt(iso?: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || '-';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

export function formatDateShort(iso?: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || '-';
  const [, m, d] = iso.split('-');
  return `${d}/${m}`;
}

export function formatDateTimePt(isoTimestamp?: string): string {
  if (!isoTimestamp) return '-';
  const d = new Date(isoTimestamp);
  if (Number.isNaN(d.getTime())) return isoTimestamp;
  return new Intl.DateTimeFormat('pt-PT', {
    timeZone: 'Europe/Lisbon',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(d);
}

export function formatTimePt(isoTimestamp?: string): string {
  if (!isoTimestamp) return '-';
  const d = new Date(isoTimestamp);
  if (Number.isNaN(d.getTime())) return '-';
  return new Intl.DateTimeFormat('pt-PT', {
    timeZone: 'Europe/Lisbon',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(d);
}

export function getMondayOfWeek(dateIso: string): string {
  const [y, m, d] = dateIso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay();
  const isoDay = day === 0 ? 7 : day;
  return shiftIsoDate(dateIso, -(isoDay - 1));
}

export function getWeekRange(mondayIso: string): { start: string; end: string; label: string } {
  const start = getMondayOfWeek(mondayIso);
  const end = shiftIsoDate(start, 6);
  return {
    start,
    end,
    label: `${formatDatePt(start)} a ${formatDatePt(end)}`,
  };
}

export function getMonthLabelPt(yearMonth: string): string {
  const [y, m] = yearMonth.split('-').map(Number);
  const months = [
    'Janeiro',
    'Fevereiro',
    'Março',
    'Abril',
    'Maio',
    'Junho',
    'Julho',
    'Agosto',
    'Setembro',
    'Outubro',
    'Novembro',
    'Dezembro',
  ];
  return `${months[(m || 1) - 1] || m} ${y}`;
}

export function hapticTap(ms = 12): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(ms);
    }
  } catch {
    // Ignorar quando vibração não é suportada
  }
}

/**
 * Um artigo pendente conta como "ativo em Tratar R's" quando:
 * - Não é Pasta FS (inclui Anteriores, Hoje e Amanhã), OU
 * - É Pasta FS já em depreciação (rDate <= todayLisbon).
 * Pastas FS com rDate > todayLisbon vivem exclusivamente no módulo Pastas FS.
 */
export function isVisibleInTreatR(item: RItem, todayLisbon: string): boolean {
  if (item.status !== 'pendente') return false;
  if (isPastaRItem(item) && item.rDate > todayLisbon) return false;
  return true;
}

/**
 * Conta Pastas FS pendentes que já entraram em depreciação (rDate <= todayLisbon).
 */
export function countPastasDue(items: RItem[], todayLisbon: string): number {
  return items.filter(
    i => i.status === 'pendente' && isPastaRItem(i) && i.rDate <= todayLisbon
  ).length;
}

// ---------------- EXPORTAÇÃO CSV & PDF ----------------

export function sanitizeCsvCell(value: unknown): string {
  let str = value === null || value === undefined ? '' : String(value);
  str = str.replace(/\r?\n/g, ' ').trim();
  // Neutralizar injeção de fórmulas em Excel/Sheets
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (str.includes(';') || str.includes('"') || str.includes(',')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function triggerCsvDownload(csvContent: string, filename: string): void {
  const bom = '\uFEFF';
  const blob = new Blob([bom + csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function downloadHistoryCsv(
  items: RItem[],
  periodLabel: string,
  fileSlug: string
): void {
  const headers = [
    'Data R',
    'SKU',
    'Artigo',
    'Categoria',
    'Localização',
    'Sub-localização',
    'Qtd Registada (un)',
    'Estado',
    'Depreciado (un)',
    'Adicionado Por',
    'Adicionado Em',
    'Tratado Por',
    'Tratado Em',
    'Produção (Pastas Frutos Secos)',
    'Validade (Pastas Frutos Secos)',
    'Observações',
  ];

  const rows = items.map(item => [
    formatDatePt(item.rDate),
    item.productCode || '',
    item.productName,
    getRCategoryLabel(item.category),
    item.location === 'armazem' ? 'Armazém' : 'Loja',
    item.subLocation || '',
    item.quantity,
    item.status === 'nao_encontrado' ? 'Não Encontrado' : 'Tratado',
    item.depreciatedQuantity ?? 0,
    `${item.addedByName} (${item.addedByNumber})`,
    formatDateTimePt(item.addedAt),
    item.treatedByName ? `${item.treatedByName} (${item.treatedByNumber || ''})` : '-',
    item.treatedAt ? formatDateTimePt(item.treatedAt) : '-',
    item.productionDate ? formatDatePt(item.productionDate) : '',
    item.expiryDate ? formatDatePt(item.expiryDate) : '',
    item.notes || '',
  ]);

  const lines = [
    `# Histórico de Validades — ${sanitizeCsvCell(periodLabel)}`,
    headers.map(sanitizeCsvCell).join(';'),
    ...rows.map(r => r.map(sanitizeCsvCell).join(';')),
  ];

  triggerCsvDownload(lines.join('\r\n'), `historico_validades_${fileSlug}.csv`);
}

export function exportHistoryPdf(
  items: RItem[],
  periodLabel: string,
  fileSlug: string,
  kpis: { treatedCount: number; depreciatedUnits: number; notFoundCount: number }
): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const generatedAt = formatDateTimePt(new Date().toISOString());

  // Cabeçalho
  doc.setFillColor(79, 70, 229); // indigo-600
  doc.rect(0, 0, 297, 22, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.text('Validades — Histórico de Tratamentos', 14, 10.5);
  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'normal');
  doc.text(`Período: ${periodLabel}   |   Gerado em: ${generatedAt}`, 14, 17);

  // KPIs resumo
  doc.setTextColor(30, 41, 59);
  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'bold');
  doc.text(
    `Tratados: ${kpis.treatedCount}   |   Unidades Depreciadas: ${kpis.depreciatedUnits} un   |   Não Encontrados: ${kpis.notFoundCount}   |   Total Listado: ${items.length}`,
    14,
    30
  );

  autoTable(doc, {
    startY: 34,
    head: [
      [
        'Data R',
        'SKU',
        'Artigo',
        'Categoria',
        'Local',
        'Qtd',
        'Estado',
        'Deprec.',
        'Tratado Por',
        'Tratado Em',
      ],
    ],
    body: items.map(item => [
      formatDatePt(item.rDate),
      item.productCode || '-',
      item.productName +
        (isPastaRItem(item) && item.productionDate && item.expiryDate
          ? `\n(Prod.: ${formatDatePt(item.productionDate)} · Val.: ${formatDatePt(item.expiryDate)})`
          : ''),
      getRCategoryLabel(item.category),
      item.location === 'armazem' ? 'Armazém' : 'Loja',
      `${item.quantity} un`,
      item.status === 'nao_encontrado' ? 'Não Encontrado' : 'Tratado',
      `${item.depreciatedQuantity ?? 0} un`,
      item.treatedByName || '-',
      item.treatedAt ? formatDateTimePt(item.treatedAt) : '-',
    ]),
    styles: { fontSize: 8, cellPadding: 2.2, textColor: [30, 41, 59] },
    headStyles: { fillColor: [79, 70, 229], textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    margin: { left: 14, right: 14 },
  });

  doc.save(`historico_validades_${fileSlug}.pdf`);
}

export interface RStatsExportPayload {
  periodLabel: string;
  fileSlug: string;
  kpis: {
    totalRegistered: number;
    pendingTotal: number;
    pendingLoja: number;
    pendingArmazem: number;
    treatedCount: number;
    depreciatedUnits: number;
    notFoundCount: number;
  };
  collaboratorsAdditions: Array<{ name: string; number: string; count: number }>;
  collaboratorsTreatments: Array<{ name: string; number: string; count: number }>;
  topTreatedByTimes: Array<{ name: string; sku: string; times: number; depreciatedUnits: number }>;
  topTreatedByUnits: Array<{ name: string; sku: string; times: number; depreciatedUnits: number }>;
  categories: Array<{ label: string; count: number; pct: number }>;
  addedLocations: { loja: number; armazem: number };
  treatedLocations: { loja: number; armazem: number };
}

export function downloadStatsCsv(payload: RStatsExportPayload): void {
  const lines: string[] = [];
  const pushRow = (cols: Array<string | number>) => {
    lines.push(cols.map(sanitizeCsvCell).join(';'));
  };

  pushRow(['Análise de Validades', payload.periodLabel]);
  pushRow(['Gerado em', formatDateTimePt(new Date().toISOString())]);
  pushRow([]);

  pushRow(['INDICADORES GLOBAIS', 'Valor']);
  pushRow(['Total Registado', payload.kpis.totalRegistered]);
  pushRow(['Por Tratar (Ativos)', payload.kpis.pendingTotal]);
  pushRow(['Por Tratar — Loja', payload.kpis.pendingLoja]);
  pushRow(['Por Tratar — Armazém', payload.kpis.pendingArmazem]);
  pushRow(['Tratados', payload.kpis.treatedCount]);
  pushRow(['Unidades Depreciadas', payload.kpis.depreciatedUnits]);
  pushRow(['Não Encontrado', payload.kpis.notFoundCount]);
  pushRow([]);

  pushRow(['COLABORADORES MAIS ATIVOS (ADIÇÕES)', 'Nº Mecanográfico', 'Adições']);
  for (const c of payload.collaboratorsAdditions) {
    pushRow([c.name, c.number, c.count]);
  }
  pushRow([]);

  pushRow(['COLABORADORES MAIS ATIVOS (TRATAMENTOS)', 'Nº Mecanográfico', 'Tratamentos']);
  for (const c of payload.collaboratorsTreatments) {
    pushRow([c.name, c.number, c.count]);
  }
  pushRow([]);

  pushRow(['TOP 5 TRATADOS (POR VEZES)', 'SKU', 'Vezes', 'Total Depreciado (un)']);
  for (const t of payload.topTreatedByTimes) {
    pushRow([t.name, t.sku, t.times, t.depreciatedUnits]);
  }
  pushRow([]);

  pushRow(['TOP 5 TRATADOS (POR UNIDADES DEPRECIADAS)', 'SKU', 'Total Depreciado (un)', 'Vezes']);
  for (const t of payload.topTreatedByUnits) {
    pushRow([t.name, t.sku, t.depreciatedUnits, t.times]);
  }
  pushRow([]);

  pushRow(['DISTRIBUIÇÃO POR CATEGORIA', 'Registos', 'Percentagem (%)']);
  for (const cat of payload.categories) {
    pushRow([cat.label, cat.count, `${cat.pct}%`]);
  }
  pushRow([]);

  pushRow(['LOCALIZAÇÃO', 'Loja', 'Armazém']);
  pushRow(['Artigos Adicionados', payload.addedLocations.loja, payload.addedLocations.armazem]);
  pushRow(['Artigos Tratados', payload.treatedLocations.loja, payload.treatedLocations.armazem]);

  triggerCsvDownload(lines.join('\r\n'), `analise_validades_${payload.fileSlug}.csv`);
}

export function exportStatsPdf(payload: RStatsExportPayload): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const generatedAt = formatDateTimePt(new Date().toISOString());

  // Cabeçalho
  doc.setFillColor(5, 150, 105); // emerald-600
  doc.rect(0, 0, 210, 24, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.text('Validades — Relatório de Análise e Depreciações', 14, 11);
  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'normal');
  doc.text(`Período: ${payload.periodLabel}   |   Gerado em: ${generatedAt}`, 14, 18);

  // 3 Cartões KPI
  const cards = [
    {
      title: 'TOTAL REGISTADO',
      value: `${payload.kpis.totalRegistered}`,
      sub: `Ativos: ${payload.kpis.pendingTotal} (Loja ${payload.kpis.pendingLoja} · Arm. ${payload.kpis.pendingArmazem})`,
      color: [15, 23, 42] as [number, number, number],
    },
    {
      title: 'TRATADOS / DEPRECIADOS',
      value: `${payload.kpis.treatedCount}`,
      sub: `${payload.kpis.depreciatedUnits} un depreciadas`,
      color: [5, 150, 105] as [number, number, number],
    },
    {
      title: 'NÃO ENCONTRADO',
      value: `${payload.kpis.notFoundCount}`,
      sub: `No período selecionado`,
      color: [217, 119, 6] as [number, number, number],
    },
  ];

  cards.forEach((card, idx) => {
    const x = 14 + idx * 62;
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, 30, 58, 22, 3, 3, 'FD');
    doc.setFontSize(7.5);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(100, 116, 139);
    doc.text(card.title, x + 4, 36);
    doc.setFontSize(14);
    doc.setTextColor(card.color[0], card.color[1], card.color[2]);
    doc.text(card.value, x + 4, 44);
    doc.setFontSize(7.5);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(71, 85, 105);
    doc.text(card.sub, x + 4, 49.5);
  });

  let nextY = 58;

  // Secção 1: Colaboradores Mais Ativos
  doc.setFontSize(10.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text('1. Colaboradores Mais Ativos', 14, nextY);

  const mergedColabs = new Map<
    string,
    { name: string; number: string; additions: number; treatments: number }
  >();
  for (const c of payload.collaboratorsAdditions) {
    const key = c.number || c.name;
    mergedColabs.set(key, {
      name: c.name,
      number: c.number,
      additions: c.count,
      treatments: 0,
    });
  }
  for (const c of payload.collaboratorsTreatments) {
    const key = c.number || c.name;
    const prev = mergedColabs.get(key) || {
      name: c.name,
      number: c.number,
      additions: 0,
      treatments: 0,
    };
    prev.treatments = c.count;
    mergedColabs.set(key, prev);
  }
  const colabRows = Array.from(mergedColabs.values())
    .sort((a, b) => b.additions + b.treatments - (a.additions + a.treatments))
    .slice(0, 12);

  autoTable(doc, {
    startY: nextY + 3,
    head: [['Colaborador', 'Nº', 'Adições', 'Tratamentos', 'Total']],
    body:
      colabRows.length > 0
        ? colabRows.map(c => [
            c.name,
            c.number,
            String(c.additions),
            String(c.treatments),
            String(c.additions + c.treatments),
          ])
        : [['Sem atividade neste período', '-', '0', '0', '0']],
    styles: { fontSize: 8.5, cellPadding: 2 },
    headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255] },
    margin: { left: 14, right: 14 },
  });

  nextY = ((doc as any).lastAutoTable?.finalY || nextY + 20) + 8;

  // Secção 2: Top 5 Artigos Tratados (Depreciados)
  doc.setFontSize(10.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text('2. Top 5 Artigos Tratados (Depreciados)', 14, nextY);

  autoTable(doc, {
    startY: nextY + 3,
    head: [['#', 'SKU', 'Artigo', 'Vezes Tratado', 'Unidades Depreciadas']],
    body:
      payload.topTreatedByUnits.length > 0
        ? payload.topTreatedByUnits.map((t, i) => [
            `${i + 1}º`,
            t.sku || '-',
            t.name,
            String(t.times),
            `${t.depreciatedUnits} un`,
          ])
        : [['-', '-', 'Sem artigos tratados neste período', '0', '0 un']],
    styles: { fontSize: 8.5, cellPadding: 2 },
    headStyles: { fillColor: [79, 70, 229], textColor: [255, 255, 255] },
    margin: { left: 14, right: 14 },
  });

  nextY = ((doc as any).lastAutoTable?.finalY || nextY + 20) + 8;

  // Secção 3: Distribuição por Categoria
  doc.setFontSize(10.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text('3. Distribuição por Categoria', 14, nextY);

  autoTable(doc, {
    startY: nextY + 3,
    head: [['Categoria', 'Registos', 'Peso (%)']],
    body:
      payload.categories.length > 0
        ? payload.categories.map(c => [c.label, String(c.count), `${c.pct}%`])
        : [['Sem dados', '0', '0%']],
    styles: { fontSize: 8.5, cellPadding: 2 },
    headStyles: { fillColor: [5, 150, 105], textColor: [255, 255, 255] },
    margin: { left: 14, right: 14 },
  });

  nextY = ((doc as any).lastAutoTable?.finalY || nextY + 20) + 8;

  // Secção 4: Localização (Adicionados vs Tratados)
  doc.setFontSize(10.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text('4. Distribuição por Localização (Loja vs Armazém)', 14, nextY);

  const addedTotal = payload.addedLocations.loja + payload.addedLocations.armazem;
  const treatedTotal = payload.treatedLocations.loja + payload.treatedLocations.armazem;

  autoTable(doc, {
    startY: nextY + 3,
    head: [['Movimento', 'Loja', 'Armazém', 'Total']],
    body: [
      [
        'Artigos Adicionados',
        `${payload.addedLocations.loja} (${addedTotal > 0 ? Math.round((payload.addedLocations.loja / addedTotal) * 100) : 0}%)`,
        `${payload.addedLocations.armazem} (${addedTotal > 0 ? Math.round((payload.addedLocations.armazem / addedTotal) * 100) : 0}%)`,
        String(addedTotal),
      ],
      [
        'Artigos Tratados',
        `${payload.treatedLocations.loja} (${treatedTotal > 0 ? Math.round((payload.treatedLocations.loja / treatedTotal) * 100) : 0}%)`,
        `${payload.treatedLocations.armazem} (${treatedTotal > 0 ? Math.round((payload.treatedLocations.armazem / treatedTotal) * 100) : 0}%)`,
        String(treatedTotal),
      ],
    ],
    styles: { fontSize: 8.5, cellPadding: 2 },
    headStyles: { fillColor: [217, 119, 6], textColor: [255, 255, 255] },
    margin: { left: 14, right: 14 },
  });

  doc.save(`analise_validades_${payload.fileSlug}.pdf`);
}
