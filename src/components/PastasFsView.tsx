import React, { useState, useEffect, useCallback, useMemo } from 'react';
import type { Article, Collaborator, RItem } from '../types/index.ts';
import { api } from '../services/api.ts';
import {
  PROTECTED_PASTAS_LIST,
  PROTECTED_PASTAS_SKUS,
  countPastasDue,
  diffDaysIso,
  formatDatePt,
  getLisbonTodayIso,
  hapticTap,
  isPastaRItem,
  shiftIsoDate,
  stripAccentsLower,
} from '../utils/rItemsUtils.ts';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  ChevronDown,
  Clock,
  Minus,
  Nut,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';

interface PastasFsViewProps {
  currentUser: Collaborator;
  onNavigateToTreatR: () => void;
}

interface PastaOption {
  id: string;
  sku: string;
  description: string;
}

export const PastasFsView: React.FC<PastasFsViewProps> = ({
  currentUser,
  onNavigateToTreatR,
}) => {
  const [items, setItems] = useState<RItem[]>([]);
  const [todayLisbon, setTodayLisbon] = useState<string>(getLisbonTodayIso());
  const [catalogArticles, setCatalogArticles] = useState<Article[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Formulário: seletor de pasta começa VAZIO
  const [selectedPasta, setSelectedPasta] = useState<PastaOption | null>(null);
  const [isPastaModalOpen, setIsPastaModalOpen] = useState<boolean>(false);
  const [productionDate, setProductionDate] = useState<string>(getLisbonTodayIso());
  const [quantity, setQuantity] = useState<number>(1);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Filtro da lista direita
  const [filterPastaSku, setFilterPastaSku] = useState<string>('all');

  // Modal de confirmação "Data inexistente"
  const [deleteTarget, setDeleteTarget] = useState<RItem | null>(null);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);

  const loadData = useCallback(async (silent = false, signal?: AbortSignal) => {
    if (!silent) setIsLoading(true);
    setLoadError(null);
    try {
      if (silent) {
        const rRes = await api.getRItems(signal);
        const srvToday = rRes.todayLisbon || getLisbonTodayIso();
        setItems(rRes.items || []);
        setTodayLisbon(srvToday);
      } else {
        const [rRes, artList] = await Promise.all([
          api.getRItems(signal),
          api.getArticles(false, signal),
        ]);
        const srvToday = rRes.todayLisbon || getLisbonTodayIso();
        setItems(rRes.items || []);
        setTodayLisbon(srvToday);
        setCatalogArticles(artList || []);
      }
    } catch (err: any) {
      if (!api.isAbortError(err)) {
        setLoadError(err?.message || 'Erro ao carregar dados de Pastas Frutos Secos.');
      }
    } finally {
      if (!silent) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadData(false, controller.signal);

    const interval = window.setInterval(() => {
      if (!document.hidden) void loadData(true);
    }, 90_000);

    const onVis = () => {
      if (!document.hidden) void loadData(true);
    };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      controller.abort();
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [loadData]);

  // Garantir sempre as 5 pastas oficiais (reutilizando do catálogo oficial da app)
  const pastaOptions: PastaOption[] = useMemo(() => {
    const fromCatalog = catalogArticles
      .filter(a => a.active && PROTECTED_PASTAS_SKUS.has(String(a.sku).trim()))
      .map(a => ({ id: a.id, sku: a.sku, description: a.description }));

    if (fromCatalog.length === PROTECTED_PASTAS_LIST.length) {
      return PROTECTED_PASTAS_LIST.map(
        p => fromCatalog.find(c => c.sku === p.sku) || { id: p.id, sku: p.sku, description: p.description }
      );
    }
    return PROTECTED_PASTAS_LIST.map(p => ({
      id: p.id,
      sku: p.sku,
      description: p.description,
    }));
  }, [catalogArticles]);

  // Datas automáticas: Validade = +30 dias, Depreciação (rDate) = Validade - 7 dias (+23 dias)
  const computedDates = useMemo(() => {
    if (!productionDate || !/^\d{4}-\d{2}-\d{2}$/.test(productionDate)) {
      return null;
    }
    const expiryDate = shiftIsoDate(productionDate, 30);
    const rDate = shiftIsoDate(expiryDate, -7);
    return { productionDate, rDate, expiryDate };
  }, [productionDate]);

  const goesDirectlyToTreatR = Boolean(
    computedDates && computedDates.rDate <= todayLisbon
  );

  // Pastas FS em depreciação (rDate <= hoje) — mostradas no banner âmbar do topo
  const pastasDueCount = useMemo(
    () => countPastasDue(items, todayLisbon),
    [items, todayLisbon]
  );

  // Lista ativa de Pastas FS: apenas pendentes da categoria pastas com rDate > hoje, ordenadas pela depreciação mais próxima
  const activePastasList = useMemo(() => {
    return items
      .filter(
        i => i.status === 'pendente' && isPastaRItem(i) && i.rDate > todayLisbon
      )
      .sort((a, b) => a.rDate.localeCompare(b.rDate) || a.productName.localeCompare(b.productName, 'pt'));
  }, [items, todayLisbon]);

  // Pastas que têm registos ativos (para os botões de filtro rápido)
  const activeFilterOptions = useMemo(() => {
    const map = new Map<string, { sku: string; label: string; count: number }>();
    for (const item of activePastasList) {
      const sku = item.productCode || item.productName;
      const shortName = item.productName
        .replace(/^Pasta\s+/i, '')
        .replace(/\s+Cnt\s+300g$/i, '');
      const prev = map.get(sku) || { sku, label: shortName, count: 0 };
      prev.count++;
      map.set(sku, prev);
    }
    return Array.from(map.values());
  }, [activePastasList]);

  // Repor filtro para 'all' caso a pasta filtrada fique sem registos
  useEffect(() => {
    if (
      filterPastaSku !== 'all' &&
      !activeFilterOptions.some(opt => opt.sku === filterPastaSku)
    ) {
      setFilterPastaSku('all');
    }
  }, [activeFilterOptions, filterPastaSku]);

  const filteredPastasList = useMemo(() => {
    if (filterPastaSku === 'all') return activePastasList;
    return activePastasList.filter(
      item => (item.productCode || item.productName) === filterPastaSku
    );
  }, [activePastasList, filterPastaSku]);

  // Verificar duplicado pendente (mesma pasta + mesma data de produção/depreciação)
  const isDuplicatePasta = useMemo(() => {
    if (!selectedPasta || !computedDates) return false;
    return items.some(
      existing =>
        existing.status === 'pendente' &&
        isPastaRItem(existing) &&
        (existing.productCode === selectedPasta.sku ||
          stripAccentsLower(existing.productName) ===
            stripAccentsLower(selectedPasta.description)) &&
        (existing.productionDate === computedDates.productionDate ||
          existing.rDate === computedDates.rDate)
    );
  }, [items, selectedPasta, computedDates]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSuccessMsg(null);

    if (!selectedPasta) {
      setFormError('Selecione uma pasta de frutos secos antes de registar.');
      return;
    }
    if (!computedDates) {
      setFormError('Indique uma data de produção válida.');
      return;
    }
    if (isDuplicatePasta) {
      setFormError(
        'Já existe um registo ativo desta pasta para esta data de produção/depreciação.'
      );
      return;
    }

    const intQty = Math.floor(Number(quantity));
    if (!Number.isFinite(intQty) || intQty < 1) {
      setFormError('A quantidade deve ser um número inteiro igual ou superior a 1.');
      return;
    }

    setIsSubmitting(true);
    hapticTap(16);
    try {
      const res = await api.createRItem({
        mode: 'pastas_fs',
        articleId: selectedPasta.id,
        productCode: selectedPasta.sku,
        productName: selectedPasta.description,
        productionDate: computedDates.productionDate,
        quantity: intQty,
        location: 'loja',
      });

      if (res.item) {
        setItems(prev => [res.item, ...prev.filter(i => i.id !== res.item.id)]);
      }

      const wentDirect = computedDates.rDate <= todayLisbon;
      setSuccessMsg(
        wentDirect
          ? `${selectedPasta.description} (${intQty} un) registada e enviada diretamente para Tratar R's.`
          : `${selectedPasta.description} (${intQty} un) registada em Pastas Frutos Secos.`
      );
      window.setTimeout(() => setSuccessMsg(null), 4500);

      // Repor formulário: seletor volta a ficar VAZIO
      setSelectedPasta(null);
      setQuantity(1);
      setProductionDate(todayLisbon);
    } catch (err: any) {
      setFormError(err?.message || 'Erro ao registar produção de Pasta de Frutos Secos.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmDataInexistente = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    hapticTap(16);
    try {
      await api.deleteRItem(deleteTarget.id);
      setItems(prev => prev.filter(i => i.id !== deleteTarget.id));
      setDeleteTarget(null);
    } catch (err: any) {
      setFormError(err?.message || 'Erro ao remover data.');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="min-h-[calc(100vh-8rem)] bg-surface py-4 sm:py-6 px-3 sm:px-6 lg:px-8">
      <div className="max-w-6xl mx-auto space-y-4">
        {/* Banner âmbar no topo quando existem Pastas Frutos Secos em depreciação (rDate <= hoje) */}
        {pastasDueCount > 0 && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/45 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-100 shadow-xs">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-900/60 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm font-bold">
                  {pastasDueCount === 1
                    ? '1 lote de Pastas Frutos Secos em depreciação'
                    : `${pastasDueCount} lotes de Pastas Frutos Secos em depreciação`}
                </h2>
                <p className="text-xs text-amber-800 dark:text-amber-200/90 mt-0.5">
                  Os lotes com data de depreciação atingida passaram automaticamente para Tratar R's em Validades.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                hapticTap();
                onNavigateToTreatR();
              }}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs sm:text-sm font-bold shadow-xs active:scale-95 transition-all cursor-pointer shrink-0"
            >
              <span>Ir para Tratar R's</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        )}

        {isLoading ? (
          <div className="py-16 flex flex-col items-center justify-center gap-3 text-on-surface-muted">
            <div className="w-6 h-6 rounded-full border-2 border-line border-t-primary animate-spin" />
            <span className="text-sm font-medium">A carregar Pastas Frutos Secos...</span>
          </div>
        ) : loadError ? (
          <div className="bg-white dark:bg-surface-card rounded-2xl border border-rose-200 dark:border-rose-800 p-6 text-center space-y-3">
            <p className="text-sm font-semibold text-rose-700 dark:text-rose-300">{loadError}</p>
            <button
              type="button"
              onClick={() => void loadData(false)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold active:scale-95 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Tentar novamente
            </button>
          </div>
        ) : (
          /* Grelha de 2 colunas em desktop (lg:grid-cols-12) */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-start">
            {/* Esquerda: Registar Nova Produção */}
            <section className="lg:col-span-5 bg-white dark:bg-surface-card rounded-2xl border border-slate-200 dark:border-line p-4 sm:p-5 shadow-xs space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h1 className="text-base sm:text-lg font-bold text-slate-900 dark:text-on-surface tracking-tight flex items-center gap-2">
                    <Nut className="w-5 h-5 text-amber-600" />
                    Registar Nova Produção
                  </h1>
                  <p className="text-xs text-slate-500 dark:text-on-surface-muted mt-0.5">
                    Pastas de Frutos Secos · Validade +30 dias · Depreciação -7 dias
                  </p>
                </div>
              </div>

              {successMsg && (
                <div className="flex items-start gap-2 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs sm:text-sm font-medium">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>{successMsg}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                {/* 1. Seleção de Pasta (começa VAZIO) */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-on-surface mb-1.5">
                    Pasta de Frutos Secos
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      hapticTap();
                      setIsPastaModalOpen(true);
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-3.5 py-3 rounded-xl border text-left transition-all active:scale-[0.99] cursor-pointer ${
                      selectedPasta
                        ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-400 dark:border-emerald-700 text-slate-900 dark:text-on-surface'
                        : 'bg-slate-50 dark:bg-surface-container border-slate-300 dark:border-line text-slate-500 dark:text-on-surface-muted hover:border-amber-400'
                    }`}
                  >
                    <div className="min-w-0">
                      {selectedPasta ? (
                        <>
                          <div className="text-sm font-bold text-slate-900 dark:text-on-surface truncate">
                            {selectedPasta.description}
                          </div>
                          <div className="text-[11px] font-mono text-emerald-700 dark:text-emerald-300">
                            SKU {selectedPasta.sku}
                          </div>
                        </>
                      ) : (
                        <span className="text-sm">Selecionar pasta de frutos secos...</span>
                      )}
                    </div>
                    <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                  </button>
                </div>

                {/* 2. Data de Produção (nativo <input type="date">, sem botões rápidos) */}
                <div>
                  <label
                    htmlFor="pasta-production-date"
                    className="block text-xs font-bold text-slate-700 dark:text-on-surface mb-1.5"
                  >
                    Data de Produção
                  </label>
                  <div className="relative">
                    <Calendar className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="pasta-production-date"
                      type="date"
                      value={productionDate}
                      onChange={e => {
                        setProductionDate(e.target.value);
                        setFormError(null);
                      }}
                      required
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-line bg-slate-50 dark:bg-surface-container text-sm font-mono font-semibold text-slate-900 dark:text-on-surface focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                </div>

                {/* Cálculo automático: Depreciação (-7 dias) e Validade (+30 dias) */}
                {computedDates && (
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800/70">
                      <div className="text-[11px] font-bold text-amber-800 dark:text-amber-300">
                        Depreciação (-7 dias)
                      </div>
                      <div className="text-base font-extrabold font-mono text-amber-900 dark:text-amber-200 mt-0.5">
                        {formatDatePt(computedDates.rDate)}
                      </div>
                    </div>

                    <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800/70">
                      <div className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
                        Validade (+30 dias)
                      </div>
                      <div className="text-base font-extrabold font-mono text-emerald-900 dark:text-emerald-200 mt-0.5">
                        {formatDatePt(computedDates.expiryDate)}
                      </div>
                    </div>
                  </div>
                )}

                {/* Aviso caso rDate <= hoje */}
                {goesDirectlyToTreatR && (
                  <div className="flex items-start gap-2 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 text-xs font-medium">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <span>
                      A data de depreciação ({formatDatePt(computedDates?.rDate)}) já foi atingida.
                      Ao registar, este lote irá diretamente para <strong>Tratar R's</strong>.
                    </span>
                  </div>
                )}

                {/* 3. Quantidade (Unidades) */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-bold text-slate-700 dark:text-on-surface">
                      Quantidade
                    </label>
                    <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-slate-100 dark:bg-surface-container text-slate-700 dark:text-on-surface-muted border border-slate-200 dark:border-line">
                      UN
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        hapticTap();
                        setQuantity(q => Math.max(1, q - 1));
                      }}
                      aria-label="Diminuir quantidade"
                      className="w-11 h-11 rounded-xl border border-slate-300 dark:border-line bg-slate-50 dark:bg-surface-container flex items-center justify-center active:scale-95 cursor-pointer shrink-0"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <input
                      type="number"
                      min={1}
                      step={1}
                      inputMode="numeric"
                      value={quantity}
                      onChange={e => {
                        const val = parseInt(e.target.value, 10);
                        setQuantity(Number.isFinite(val) && val >= 1 ? val : 1);
                      }}
                      className="flex-1 h-11 text-center text-lg font-extrabold font-mono rounded-xl border border-slate-300 dark:border-line bg-white dark:bg-surface-container text-slate-900 dark:text-on-surface"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        hapticTap();
                        setQuantity(q => q + 1);
                      }}
                      aria-label="Aumentar quantidade"
                      className="w-11 h-11 rounded-xl border border-slate-300 dark:border-line bg-slate-50 dark:bg-surface-container flex items-center justify-center active:scale-95 cursor-pointer shrink-0"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Aviso de duplicado */}
                {isDuplicatePasta && (
                  <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-200 text-xs font-bold">
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span>
                      Já existe um registo ativo desta pasta para esta data de produção/depreciação.
                    </span>
                  </div>
                )}

                {formError && (
                  <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-200 text-xs font-semibold">
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span>{formError}</span>
                  </div>
                )}

                <div className="pt-1 space-y-2.5">
                  <p className="text-[11px] text-slate-500 dark:text-on-surface-muted">
                    A registar como:{' '}
                    <strong className="text-slate-800 dark:text-on-surface">{currentUser.name}</strong>{' '}
                    <span className="font-mono">(Nº {currentUser.mecanographicNumber})</span>
                  </p>

                  <button
                    type="submit"
                    disabled={isSubmitting || !selectedPasta || !computedDates || isDuplicatePasta}
                    className="w-full py-3.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 dark:disabled:bg-slate-700 disabled:text-slate-500 text-white font-bold text-sm shadow-sm active:scale-95 transition-all cursor-pointer disabled:cursor-not-allowed"
                  >
                    {isSubmitting ? 'A registar produção...' : 'Registar Produção'}
                  </button>
                </div>
              </form>
            </section>

            {/* Direita: Datas Lançadas (apenas pendentes pastas com rDate > hoje) */}
            <section className="lg:col-span-7 space-y-3">
              <div className="bg-white dark:bg-surface-card rounded-2xl border border-slate-200 dark:border-line p-4 shadow-xs space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-on-surface tracking-tight">
                      Datas Lançadas
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-on-surface-muted">
                      {activePastasList.length} lote(s) ativo(s) a aguardar data de depreciação
                    </p>
                  </div>
                  <span className="px-2.5 py-1 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-extrabold font-mono">
                    {activePastasList.length} ativo(s)
                  </span>
                </div>

                {/* Filtros rápidos: Todas + apenas pastas com registos ativos */}
                {activeFilterOptions.length > 0 && (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => {
                        hapticTap();
                        setFilterPastaSku('all');
                      }}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all active:scale-95 cursor-pointer ${
                        filterPastaSku === 'all'
                          ? 'bg-slate-900 text-white border-slate-900 dark:bg-emerald-600 dark:border-emerald-600'
                          : 'bg-slate-50 dark:bg-surface-container text-slate-700 dark:text-on-surface-muted border-slate-200 dark:border-line'
                      }`}
                    >
                      Todas ({activePastasList.length})
                    </button>

                    {activeFilterOptions.map(opt => (
                      <button
                        key={opt.sku}
                        type="button"
                        onClick={() => {
                          hapticTap();
                          setFilterPastaSku(opt.sku);
                        }}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all active:scale-95 cursor-pointer ${
                          filterPastaSku === opt.sku
                            ? 'bg-amber-600 text-white border-amber-600'
                            : 'bg-amber-50/70 dark:bg-amber-950/25 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/60'
                        }`}
                      >
                        {opt.label} ({opt.count})
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {filteredPastasList.length === 0 ? (
                <div className="bg-white dark:bg-surface-card rounded-2xl border border-slate-200 dark:border-line p-8 text-center space-y-2 shadow-xs">
                  <Nut className="w-10 h-10 text-amber-400 mx-auto" />
                  <h3 className="text-base font-bold text-on-surface">
                    Sem datas ativas de Pastas Frutos Secos
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-500 dark:text-on-surface-muted">
                    Registe uma nova produção no formulário ao lado para acompanhar automaticamente a data de depreciação e validade.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredPastasList.map(item => {
                    const daysLeft = diffDaysIso(todayLisbon, item.rDate);
                    const isTomorrow = daysLeft === 1;
                    const prodDate = item.productionDate || shiftIsoDate(item.rDate, -23);
                    const expDate = item.expiryDate || shiftIsoDate(item.rDate, 7);

                    return (
                      <article
                        key={item.id}
                        className="bg-white dark:bg-surface-card rounded-2xl border border-slate-200 dark:border-line p-4 shadow-xs space-y-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-on-surface">
                              {item.productName}
                            </h3>
                            <div className="flex items-center gap-2 mt-0.5 flex-wrap text-xs">
                              {item.productCode && (
                                <span className="font-mono text-slate-500 dark:text-on-surface-muted">
                                  SKU {item.productCode}
                                </span>
                              )}
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold border ${
                                  isTomorrow
                                    ? 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800'
                                    : 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800'
                                }`}
                              >
                                <Clock className="w-3 h-3" />
                                {isTomorrow
                                  ? 'Deprecia amanhã'
                                  : `Faltam ${daysLeft} dias para Tratar R's`}
                              </span>
                            </div>
                          </div>

                          <span className="px-2.5 py-1 rounded-xl bg-slate-900 dark:bg-surface-container text-white dark:text-on-surface text-xs font-extrabold font-mono shrink-0">
                            {item.quantity} un
                          </span>
                        </div>

                        {/* Grelha de 3 Datas */}
                        <div className="grid grid-cols-3 gap-2">
                          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-surface-container border border-slate-200 dark:border-line">
                            <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-on-surface-muted">
                              Produção
                            </div>
                            <div className="text-xs sm:text-sm font-bold font-mono text-slate-800 dark:text-on-surface mt-0.5">
                              {formatDatePt(prodDate)}
                            </div>
                          </div>

                          <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800/70">
                            <div className="text-[10px] font-bold uppercase tracking-wide text-amber-700 dark:text-amber-300">
                              Depreciação
                            </div>
                            <div className="text-xs sm:text-sm font-extrabold font-mono text-amber-900 dark:text-amber-200 mt-0.5">
                              {formatDatePt(item.rDate)}
                            </div>
                          </div>

                          <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800/70">
                            <div className="text-[10px] font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
                              Validade
                            </div>
                            <div className="text-xs sm:text-sm font-bold font-mono text-emerald-900 dark:text-emerald-200 mt-0.5">
                              {formatDatePt(expDate)}
                            </div>
                          </div>
                        </div>

                        <div className="pt-2 border-t border-slate-100 dark:border-line-subtle flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-on-surface-muted">
                          <span className="truncate">
                            Registado por{' '}
                            <strong className="text-slate-700 dark:text-on-surface">
                              {item.addedByName}
                            </strong>{' '}
                            <span className="font-mono">({item.addedByNumber})</span>
                          </span>

                          <button
                            type="button"
                            onClick={() => {
                              hapticTap();
                              setDeleteTarget(item);
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 hover:bg-rose-100 active:scale-95 transition-all cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Data inexistente</span>
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}
      </div>

      {/* Modal Compacto: Selecionar Pasta de Frutos Secos */}
      {isPastaModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setIsPastaModalOpen(false)}
        >
          <div
            className="bg-white dark:bg-surface-card w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-line shadow-2xl overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-line flex items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-on-surface">
                  Selecionar Pasta de Frutos Secos
                </h3>
                <p className="text-xs text-on-surface-muted">
                  Escolha um dos 5 artigos oficiais de Pastas Frutos Secos
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsPastaModalOpen(false)}
                className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-surface-container cursor-pointer"
                aria-label="Fechar"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-line-subtle p-2">
              {pastaOptions.map(pasta => {
                const isSelected = selectedPasta?.sku === pasta.sku;
                return (
                  <button
                    key={pasta.sku}
                    type="button"
                    onClick={() => {
                      hapticTap();
                      setSelectedPasta(pasta);
                      setFormError(null);
                      setIsPastaModalOpen(false);
                    }}
                    className={`w-full text-left px-3.5 py-3 rounded-xl flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
                        : 'hover:bg-slate-50 dark:hover:bg-surface-container text-slate-900 dark:text-on-surface'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-bold truncate">{pasta.description}</div>
                      <div className="text-xs font-mono text-slate-500 dark:text-on-surface-muted mt-0.5">
                        SKU {pasta.sku}
                      </div>
                    </div>
                    {isSelected && <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Modal de Confirmação: Data inexistente */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setDeleteTarget(null)}
        >
          <div
            className="bg-white dark:bg-surface-card w-full max-w-sm rounded-2xl border border-slate-200 dark:border-line shadow-2xl p-5 space-y-4"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-on-surface">
                  Data inexistente
                </h3>
                <p className="text-xs text-slate-600 dark:text-on-surface-muted mt-1 leading-relaxed">
                  Todas as unidades desta data já foram vendidas? Ao confirmar, esta data
                  desaparecerá da lista de Pastas Frutos Secos e não será enviada para depreciação.
                </p>
                <div className="mt-2 p-2.5 rounded-xl bg-slate-50 dark:bg-surface-container text-xs font-semibold text-slate-800 dark:text-on-surface">
                  {deleteTarget.productName} · Deprec.: {formatDatePt(deleteTarget.rDate)} (
                  {deleteTarget.quantity} un)
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="py-2.5 rounded-xl text-xs font-bold border border-slate-200 dark:border-line text-slate-700 dark:text-on-surface cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleConfirmDataInexistente}
                className="py-2.5 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white active:scale-95 cursor-pointer disabled:opacity-50"
              >
                {isDeleting ? 'A remover...' : 'Confirmar Remoção'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
