import React, { useMemo, useState, useRef } from 'react';
import type { Article, Collaborator, RItem, RItemLocation } from '../../types/index.ts';
import {
  formatDateShort,
  getRCategoryBadgeClasses,
  getRCategoryLabel,
  hapticTap,
  isPastaArticle,
  normalizeRCategorySlug,
  shiftIsoDate,
  stripAccentsLower,
} from '../../utils/rItemsUtils.ts';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  List,
  Lock,
  Minus,
  Package,
  Plus,
  Search,
  Store,
  Warehouse,
  X,
  Zap,
} from 'lucide-react';

interface AddRTabProps {
  currentUser: Collaborator;
  todayLisbon: string;
  articles: Article[];
  items: RItem[];
  onCreateItem: (payload: {
    mode: 'standard';
    articleId: string;
    productCode: string;
    productName: string;
    rDate: string;
    quantity: number;
    location: RItemLocation;
    subLocation?: string;
    notes?: string;
  }) => Promise<void>;
}

const QUICK_QUANTITIES = [1, 2, 5, 10, 20] as const;

export const AddRTab: React.FC<AddRTabProps> = ({
  currentUser,
  todayLisbon,
  articles,
  items,
  onCreateItem,
}) => {
  const [rDate, setRDate] = useState<string>(todayLisbon);
  const [location, setLocation] = useState<RItemLocation>('loja');
  const [articleQuery, setArticleQuery] = useState<string>('');
  const [selectedArticle, setSelectedArticle] = useState<Article | null>(null);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [isCatalogOpen, setIsCatalogOpen] = useState(false);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogCategory, setCatalogCategory] = useState<string>('all');

  const [quantity, setQuantity] = useState<number>(1);
  const [subLocation, setSubLocation] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [quickScanMode, setQuickScanMode] = useState<boolean>(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pastaBlockedWarning, setPastaBlockedWarning] = useState<string | null>(null);
  const [successToast, setSuccessToast] = useState<string | null>(null);

  const articleInputRef = useRef<HTMLInputElement>(null);

  const activeArticles = useMemo(() => articles.filter(a => a.active), [articles]);

  const dateOptions = useMemo(() => {
    return [
      {
        label: '-2 Dias',
        iso: shiftIsoDate(todayLisbon, -2),
        tone: 'amber' as const,
      },
      {
        label: '-1 Dia',
        iso: shiftIsoDate(todayLisbon, -1),
        tone: 'amber' as const,
      },
      {
        label: 'Hoje',
        iso: todayLisbon,
        tone: 'emerald' as const,
      },
      {
        label: 'Amanhã',
        iso: shiftIsoDate(todayLisbon, 1),
        tone: 'blue' as const,
      },
    ];
  }, [todayLisbon]);

  // Sugestões de autocomplete (até 8)
  const suggestions = useMemo(() => {
    const q = stripAccentsLower(articleQuery);
    if (!q) return [];
    const exactSku: Article[] = [];
    const startsWith: Article[] = [];
    const contains: Article[] = [];
    for (const art of activeArticles) {
      const skuLower = stripAccentsLower(art.sku);
      const descLower = stripAccentsLower(art.description);
      if (skuLower === q) {
        exactSku.push(art);
      } else if (skuLower.startsWith(q) || descLower.startsWith(q)) {
        startsWith.push(art);
      } else if (skuLower.includes(q) || descLower.includes(q)) {
        contains.push(art);
      }
      if (exactSku.length + startsWith.length + contains.length >= 24) break;
    }
    return [...exactSku, ...startsWith, ...contains].slice(0, 8);
  }, [activeArticles, articleQuery]);

  // Categorias com contadores para o modal LISTA DE ARTIGOS
  const catalogCategories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const art of activeArticles) {
      const slug = normalizeRCategorySlug(art.category);
      counts.set(slug, (counts.get(slug) || 0) + 1);
    }
    const order = [
      'frutas',
      'legumes',
      'especialidades',
      'frutas_bio',
      'legumes_bio',
      'especialidades_bio',
      'pastas',
    ];
    const ordered: Array<{ slug: string; label: string; count: number }> = [];
    for (const slug of order) {
      const cnt = counts.get(slug);
      if (cnt && cnt > 0) {
        ordered.push({ slug, label: getRCategoryLabel(slug), count: cnt });
        counts.delete(slug);
      }
    }
    for (const [slug, cnt] of counts.entries()) {
      ordered.push({ slug, label: getRCategoryLabel(slug), count: cnt });
    }
    return ordered;
  }, [activeArticles]);

  const filteredCatalogArticles = useMemo(() => {
    const q = stripAccentsLower(catalogSearch);
    return activeArticles.filter(art => {
      if (catalogCategory !== 'all' && normalizeRCategorySlug(art.category) !== catalogCategory) {
        return false;
      }
      if (!q) return true;
      return (
        stripAccentsLower(art.description).includes(q) ||
        stripAccentsLower(art.sku).includes(q)
      );
    });
  }, [activeArticles, catalogCategory, catalogSearch]);

  // Verificar se já existe registo pendente igual (artigo + rDate + localização)
  const isDuplicatePending = useMemo(() => {
    if (!selectedArticle) return false;
    return items.some(
      existing =>
        existing.status === 'pendente' &&
        existing.rDate === rDate &&
        existing.location === location &&
        ((existing.productCode && existing.productCode === selectedArticle.sku) ||
          stripAccentsLower(existing.productName) === stripAccentsLower(selectedArticle.description))
    );
  }, [items, selectedArticle, rDate, location]);

  const handleSelectArticle = (article: Article) => {
    hapticTap();
    setErrorMsg(null);
    if (isPastaArticle(article)) {
      setSelectedArticle(null);
      setPastaBlockedWarning(
        'Os artigos da categoria Pastas só podem ser selecionados e registados em Pastas Frutos Secos.'
      );
      setShowSuggestions(false);
      return;
    }
    setPastaBlockedWarning(null);
    setSelectedArticle(article);
    setArticleQuery(`${article.description} (${article.sku})`);
    setShowSuggestions(false);
    setIsCatalogOpen(false);
  };

  const handleQueryChange = (val: string) => {
    setArticleQuery(val);
    setErrorMsg(null);
    setPastaBlockedWarning(null);
    setShowSuggestions(true);

    const trimmed = val.trim();
    if (!trimmed) {
      setSelectedArticle(null);
      return;
    }

    // Correspondência automática por SKU exato ou descrição exata
    const qLower = stripAccentsLower(trimmed);
    const exactMatch = activeArticles.find(
      a => stripAccentsLower(a.sku) === qLower || stripAccentsLower(a.description) === qLower
    );

    if (exactMatch) {
      if (isPastaArticle(exactMatch)) {
        setSelectedArticle(null);
        setPastaBlockedWarning(
          'Os artigos da categoria Pastas só podem ser selecionados e registados em Pastas Frutos Secos.'
        );
      } else {
        setSelectedArticle(exactMatch);
      }
    } else if (
      selectedArticle &&
      trimmed !== `${selectedArticle.description} (${selectedArticle.sku})`
    ) {
      setSelectedArticle(null);
    }
  };

  const handleClearArticle = () => {
    hapticTap();
    setArticleQuery('');
    setSelectedArticle(null);
    setPastaBlockedWarning(null);
    setErrorMsg(null);
    articleInputRef.current?.focus();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (pastaBlockedWarning) {
      return;
    }

    // Tentar correspondência se o utilizador escreveu exatamente nome/SKU sem clicar
    let articleToUse = selectedArticle;
    if (!articleToUse && articleQuery.trim()) {
      const qLower = stripAccentsLower(articleQuery);
      const match = activeArticles.find(
        a => stripAccentsLower(a.sku) === qLower || stripAccentsLower(a.description) === qLower
      );
      if (match) {
        if (isPastaArticle(match)) {
          setPastaBlockedWarning(
            'Os artigos da categoria Pastas só podem ser selecionados e registados em Pastas Frutos Secos.'
          );
          return;
        }
        articleToUse = match;
        setSelectedArticle(match);
      }
    }

    if (!articleToUse) {
      setErrorMsg('Selecione um artigo existente da lista oficial de artigos.');
      return;
    }

    if (isPastaArticle(articleToUse)) {
      setPastaBlockedWarning(
        'Os artigos da categoria Pastas só podem ser selecionados e registados em Pastas Frutos Secos.'
      );
      return;
    }

    if (isDuplicatePending) {
      setErrorMsg('"R " já adicionado.');
      return;
    }

    const intQty = Math.floor(Number(quantity));
    if (!Number.isFinite(intQty) || intQty < 1) {
      setErrorMsg('A quantidade deve ser um número inteiro igual ou superior a 1.');
      return;
    }

    setIsSubmitting(true);
    hapticTap(16);
    try {
      await onCreateItem({
        mode: 'standard',
        articleId: articleToUse.id,
        productCode: articleToUse.sku,
        productName: articleToUse.description,
        rDate,
        quantity: intQty,
        location,
        subLocation: subLocation.trim() || undefined,
        notes: notes.trim() || undefined,
      });

      setSuccessToast(`Data R adicionada: ${articleToUse.description} (${intQty} un)`);
      window.setTimeout(() => setSuccessToast(null), 3500);

      // Limpar após gravar
      setSelectedArticle(null);
      setArticleQuery('');
      setQuantity(1);
      setNotes('');
      if (!quickScanMode) {
        setSubLocation('');
        setRDate(todayLisbon);
        setLocation('loja');
      } else {
        window.setTimeout(() => articleInputRef.current?.focus(), 60);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Erro ao registar Data R.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="max-w-xl mx-auto px-3 sm:px-4 pt-4 pb-6 space-y-4">
      {/* Cabeçalho */}
      <div className="bg-white dark:bg-surface-card rounded-2xl border border-slate-200 dark:border-line p-4 sm:p-5 shadow-xs">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-on-surface tracking-tight">
              Nova Data R
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-on-surface-muted mt-0.5">
              Registe validades e datas de retirada para artigos em Loja ou Armazém
            </p>
          </div>
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-mono font-semibold bg-slate-100 dark:bg-surface-container text-slate-700 dark:text-on-surface-muted border border-slate-200 dark:border-line shrink-0">
            <Calendar className="w-3.5 h-3.5 text-emerald-600" />
            {rDate}
          </span>
        </div>
      </div>

      {/* Feedback de sucesso */}
      {successToast && (
        <div className="flex items-center gap-2.5 px-4 py-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-sm font-medium shadow-xs">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
          <span className="flex-1">{successToast}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        {/* 1. Data R / Validade */}
        <section className="bg-white dark:bg-surface-card rounded-2xl border border-slate-200 dark:border-line p-4 sm:p-5 shadow-xs space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-800 dark:text-on-surface flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-emerald-600 text-white text-xs font-bold inline-flex items-center justify-center">
                1
              </span>
              Data R / Validade
            </h2>
            <span className="text-xs font-mono font-semibold px-2 py-0.5 rounded-md bg-slate-100 dark:bg-surface-container text-slate-700 dark:text-on-surface-muted border border-slate-200 dark:border-line">
              {rDate}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {dateOptions.map(opt => {
              const active = rDate === opt.iso;
              const activeClasses =
                opt.tone === 'amber'
                  ? 'bg-amber-600 text-white border-amber-600 shadow-sm'
                  : opt.tone === 'blue'
                  ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                  : 'bg-emerald-600 text-white border-emerald-600 shadow-sm';
              const idleClasses =
                opt.tone === 'amber'
                  ? 'bg-amber-50/70 dark:bg-amber-950/25 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/60 hover:bg-amber-100/70'
                  : opt.tone === 'blue'
                  ? 'bg-blue-50/70 dark:bg-blue-950/25 text-blue-800 dark:text-blue-300 border-blue-200 dark:border-blue-800/60 hover:bg-blue-100/70'
                  : 'bg-emerald-50/70 dark:bg-emerald-950/25 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60 hover:bg-emerald-100/70';

              return (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => {
                    hapticTap();
                    setRDate(opt.iso);
                    setErrorMsg(null);
                  }}
                  className={`flex flex-col items-center justify-center py-2.5 px-2 rounded-xl border font-semibold transition-all active:scale-95 cursor-pointer ${
                    active ? activeClasses : idleClasses
                  }`}
                >
                  <span className="text-xs sm:text-sm font-bold leading-tight">{opt.label}</span>
                  <span
                    className={`text-[11px] font-mono mt-0.5 ${
                      active ? 'text-white/90' : 'opacity-80'
                    }`}
                  >
                    {formatDateShort(opt.iso)}
                  </span>
                </button>
              );
            })}
          </div>

          <p className="text-[11px] sm:text-xs text-slate-500 dark:text-on-surface-muted">
            A data R pode ser depreciada no dia e nos dois seguintes.
          </p>
        </section>

        {/* 2. Localização do Artigo */}
        <section className="bg-white dark:bg-surface-card rounded-2xl border border-slate-200 dark:border-line p-4 sm:p-5 shadow-xs space-y-3">
          <h2 className="text-sm font-bold text-slate-800 dark:text-on-surface flex items-center gap-2">
            <span className="w-5 h-5 rounded-full bg-emerald-600 text-white text-xs font-bold inline-flex items-center justify-center">
              2
            </span>
            Localização do Artigo
          </h2>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => {
                hapticTap();
                setLocation('loja');
                setErrorMsg(null);
              }}
              className={`flex flex-col items-center justify-center gap-1.5 p-3.5 rounded-xl border-2 transition-all active:scale-95 cursor-pointer ${
                location === 'loja'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-600 text-emerald-800 dark:text-emerald-200 shadow-xs'
                  : 'bg-slate-50 dark:bg-surface-container border-slate-200 dark:border-line text-slate-600 dark:text-on-surface-muted hover:border-emerald-300'
              }`}
            >
              <Store
                className={`w-6 h-6 ${
                  location === 'loja' ? 'text-emerald-600' : 'text-slate-400'
                }`}
              />
              <span className="text-xs sm:text-sm font-bold tracking-tight">LOJA</span>
              <span className="text-[11px] opacity-80">(Banca / Venda)</span>
            </button>

            <button
              type="button"
              onClick={() => {
                hapticTap();
                setLocation('armazem');
                setErrorMsg(null);
              }}
              className={`flex flex-col items-center justify-center gap-1.5 p-3.5 rounded-xl border-2 transition-all active:scale-95 cursor-pointer ${
                location === 'armazem'
                  ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-600 text-amber-800 dark:text-amber-200 shadow-xs'
                  : 'bg-slate-50 dark:bg-surface-container border-slate-200 dark:border-line text-slate-600 dark:text-on-surface-muted hover:border-amber-300'
              }`}
            >
              <Warehouse
                className={`w-6 h-6 ${
                  location === 'armazem' ? 'text-amber-600' : 'text-slate-400'
                }`}
              />
              <span className="text-xs sm:text-sm font-bold tracking-tight">ARMAZÉM</span>
              <span className="text-[11px] opacity-80">(Câmara / Reserva)</span>
            </button>
          </div>
        </section>

        {/* 3. Artigo */}
        <section className="bg-white dark:bg-surface-card rounded-2xl border border-slate-200 dark:border-line p-4 sm:p-5 shadow-xs space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-800 dark:text-on-surface flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-emerald-600 text-white text-xs font-bold inline-flex items-center justify-center">
                3
              </span>
              Artigo
            </h2>

            <button
              type="button"
              onClick={() => {
                hapticTap();
                setCatalogSearch('');
                setCatalogCategory('all');
                setIsCatalogOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-900 dark:bg-emerald-600 text-white hover:bg-slate-800 dark:hover:bg-emerald-700 active:scale-95 transition-all cursor-pointer"
            >
              <List className="w-3.5 h-3.5" />
              LISTA DE ARTIGOS
            </button>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={articleInputRef}
              type="text"
              value={articleQuery}
              onChange={e => handleQueryChange(e.target.value)}
              onFocus={() => setShowSuggestions(true)}
              placeholder="Pesquisar por nome do artigo ou código SKU..."
              autoComplete="off"
              className="w-full pl-10 pr-10 py-3 rounded-xl border border-slate-300 dark:border-line bg-slate-50 dark:bg-surface-container text-sm text-slate-900 dark:text-on-surface placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
            />
            {articleQuery && (
              <button
                type="button"
                onClick={handleClearArticle}
                aria-label="Limpar artigo"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-on-surface hover:bg-slate-200/70 dark:hover:bg-surface-hover cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}

            {/* Autocomplete flutuante (até 8 sugestões) */}
            {showSuggestions && suggestions.length > 0 && !selectedArticle && (
              <div className="absolute left-0 right-0 mt-1.5 bg-white dark:bg-surface-card border border-slate-200 dark:border-line rounded-xl shadow-lg z-30 max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-line-subtle">
                {suggestions.map(art => {
                  const pasta = isPastaArticle(art);
                  return (
                    <button
                      key={art.id}
                      type="button"
                      onClick={() => handleSelectArticle(art)}
                      className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-2 transition-colors ${
                        pasta
                          ? 'bg-amber-50/50 dark:bg-amber-950/20 text-slate-400 cursor-not-allowed'
                          : 'hover:bg-emerald-50 dark:hover:bg-surface-container cursor-pointer'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-semibold text-slate-800 dark:text-on-surface truncate">
                          {art.description}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-on-surface-muted">
                          SKU: {art.sku} · {getRCategoryLabel(art.category)}
                        </div>
                      </div>
                      {pasta ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 shrink-0">
                          <Lock className="w-3 h-3" />
                          Apenas em Pastas Frutos Secos
                        </span>
                      ) : (
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border shrink-0 ${getRCategoryBadgeClasses(
                            art.category
                          )}`}
                        >
                          {getRCategoryLabel(art.category)}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Cartão verde de confirmação quando corresponde a um artigo do catálogo */}
          {selectedArticle && !pastaBlockedWarning && (
            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800/70">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1">
                <div className="text-xs sm:text-sm font-bold text-emerald-900 dark:text-emerald-200 truncate">
                  {selectedArticle.description}
                </div>
                <div className="flex items-center gap-2 mt-0.5 flex-wrap text-[11px] text-emerald-700 dark:text-emerald-300 font-mono">
                  <span>SKU {selectedArticle.sku}</span>
                  <span>·</span>
                  <span className="font-sans font-semibold">
                    {getRCategoryLabel(selectedArticle.category)}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Aviso âmbar para Pastas FS */}
          {pastaBlockedWarning && (
            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 text-xs sm:text-sm font-medium">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>{pastaBlockedWarning}</span>
            </div>
          )}

          {/* Aviso vermelho de duplicado */}
          {isDuplicatePending && (
            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-200 text-xs sm:text-sm font-bold">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>"R " já adicionado.</span>
            </div>
          )}
        </section>

        {/* 4. Quantidade (Unidades) */}
        <section className="bg-white dark:bg-surface-card rounded-2xl border border-slate-200 dark:border-line p-4 sm:p-5 shadow-xs space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-800 dark:text-on-surface flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-emerald-600 text-white text-xs font-bold inline-flex items-center justify-center">
                4
              </span>
              Quantidade (Unidades)
            </h2>
            <span className="px-2.5 py-0.5 rounded-md text-[11px] font-bold bg-slate-100 dark:bg-surface-container text-slate-700 dark:text-on-surface-muted border border-slate-200 dark:border-line">
              UN (Unidades)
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
              className="w-12 h-12 rounded-xl border border-slate-300 dark:border-line bg-slate-50 dark:bg-surface-container hover:bg-slate-100 flex items-center justify-center text-slate-700 dark:text-on-surface active:scale-95 transition-all cursor-pointer shrink-0"
            >
              <Minus className="w-5 h-5" />
            </button>

            <input
              type="number"
              min={1}
              step={1}
              inputMode="numeric"
              value={quantity}
              onChange={e => {
                const parsed = parseInt(e.target.value, 10);
                setQuantity(Number.isFinite(parsed) && parsed >= 1 ? parsed : 1);
              }}
              className="flex-1 h-12 text-center text-lg font-bold font-mono tabular-nums rounded-xl border border-slate-300 dark:border-line bg-white dark:bg-surface-container text-slate-900 dark:text-on-surface focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />

            <button
              type="button"
              onClick={() => {
                hapticTap();
                setQuantity(q => q + 1);
              }}
              aria-label="Aumentar quantidade"
              className="w-12 h-12 rounded-xl border border-slate-300 dark:border-line bg-slate-50 dark:bg-surface-container hover:bg-slate-100 flex items-center justify-center text-slate-700 dark:text-on-surface active:scale-95 transition-all cursor-pointer shrink-0"
            >
              <Plus className="w-5 h-5" />
            </button>
          </div>

          <div className="grid grid-cols-5 gap-1.5">
            {QUICK_QUANTITIES.map(val => (
              <button
                key={val}
                type="button"
                onClick={() => {
                  hapticTap();
                  setQuantity(val);
                }}
                className={`py-2 rounded-xl text-xs font-bold font-mono border transition-all active:scale-95 cursor-pointer ${
                  quantity === val
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-slate-50 dark:bg-surface-container text-slate-700 dark:text-on-surface-muted border-slate-200 dark:border-line hover:bg-slate-100'
                }`}
              >
                {val} un
              </button>
            ))}
          </div>
        </section>

        {/* 5. Detalhes Opcionais */}
        <section className="bg-white dark:bg-surface-card rounded-2xl border border-slate-200 dark:border-line p-4 sm:p-5 shadow-xs space-y-3">
          <h2 className="text-sm font-bold text-slate-800 dark:text-on-surface flex items-center gap-2">
            <span className="w-5 h-5 rounded-full bg-slate-500 text-white text-xs font-bold inline-flex items-center justify-center">
              5
            </span>
            Detalhes Opcionais
          </h2>

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-on-surface-muted mb-1">
                Sub-localização
              </label>
              <input
                type="text"
                maxLength={120}
                value={subLocation}
                onChange={e => setSubLocation(e.target.value)}
                placeholder={
                  location === 'armazem'
                    ? 'Ex: Câmara Fria 1, Palete 2, Prateleira Superior...'
                    : 'Ex: Banca Central, Mural Frio, Topo de Ilha...'
                }
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-line bg-slate-50 dark:bg-surface-container text-sm text-slate-900 dark:text-on-surface placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-on-surface-muted mb-1">
                Observações
              </label>
              <textarea
                rows={2}
                maxLength={500}
                value={notes}
                onChange={e => setNotes(e.target.value)}
                placeholder="Notas adicionais (lote, estado da embalagem, alerta para a equipa)..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-line bg-slate-50 dark:bg-surface-container text-sm text-slate-900 dark:text-on-surface placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 resize-none"
              />
            </div>
          </div>
        </section>

        {/* Erro de submissão */}
        {errorMsg && (
          <div className="flex items-start gap-2.5 p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-200 text-sm font-semibold">
            <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Rodapé do Formulário */}
        <section className="bg-white dark:bg-surface-card rounded-2xl border border-slate-200 dark:border-line p-4 sm:p-5 shadow-xs space-y-3.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-600 dark:text-on-surface-muted">
            <span>
              A registar como:{' '}
              <strong className="text-slate-900 dark:text-on-surface">{currentUser.name}</strong>{' '}
              <span className="font-mono">(Nº {currentUser.mecanographicNumber})</span>
            </span>

            <label className="inline-flex items-center gap-2 cursor-pointer select-none font-semibold text-slate-700 dark:text-on-surface">
              <input
                type="checkbox"
                checked={quickScanMode}
                onChange={e => {
                  hapticTap();
                  setQuickScanMode(e.target.checked);
                }}
                className="w-4 h-4 rounded accent-emerald-600 cursor-pointer"
              />
              <Zap className="w-3.5 h-3.5 text-amber-500" />
              <span>Modo varredura rápida</span>
            </label>
          </div>

          <button
            type="submit"
            disabled={isSubmitting || !selectedArticle || isDuplicatePending || Boolean(pastaBlockedWarning)}
            className="w-full py-3.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 dark:disabled:bg-slate-700 disabled:text-slate-500 text-white font-bold text-sm sm:text-base shadow-sm active:scale-95 transition-all cursor-pointer disabled:cursor-not-allowed flex items-center justify-center gap-2"
          >
            <Package className="w-5 h-5" />
            <span>{isSubmitting ? 'A registar Data R...' : 'Registar Data R'}</span>
          </button>
        </section>
      </form>

      {/* Modal LISTA DE ARTIGOS */}
      {isCatalogOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setIsCatalogOpen(false)}
        >
          <div
            className="bg-white dark:bg-surface-card w-full sm:max-w-2xl rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-line shadow-2xl flex flex-col max-h-[88vh] overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-line flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-on-surface">
                  Lista Oficial de Artigos
                </h3>
                <p className="text-xs text-slate-500 dark:text-on-surface-muted">
                  {filteredCatalogArticles.length} artigo(s) encontrado(s)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsCatalogOpen(false)}
                className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-surface-container cursor-pointer"
                aria-label="Fechar lista"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 border-b border-slate-200 dark:border-line space-y-3 bg-slate-50 dark:bg-surface-container/50">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={catalogSearch}
                  onChange={e => setCatalogSearch(e.target.value)}
                  placeholder="Pesquisar por descrição ou código SKU..."
                  autoFocus
                  className="w-full pl-10 pr-9 py-2.5 rounded-xl border border-slate-300 dark:border-line bg-white dark:bg-surface-card text-sm text-slate-900 dark:text-on-surface focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                {catalogSearch && (
                  <button
                    type="button"
                    onClick={() => setCatalogSearch('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => setCatalogCategory('all')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap border transition-colors cursor-pointer ${
                    catalogCategory === 'all'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-white dark:bg-surface-card text-slate-700 dark:text-on-surface-muted border-slate-200 dark:border-line'
                  }`}
                >
                  Todos ({activeArticles.length})
                </button>
                {catalogCategories.map(cat => (
                  <button
                    key={cat.slug}
                    type="button"
                    onClick={() => setCatalogCategory(cat.slug)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap border transition-colors cursor-pointer ${
                      catalogCategory === cat.slug
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-white dark:bg-surface-card text-slate-700 dark:text-on-surface-muted border-slate-200 dark:border-line'
                    }`}
                  >
                    {cat.label} ({cat.count})
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-line-subtle">
              {filteredCatalogArticles.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500 dark:text-on-surface-muted">
                  Nenhum artigo encontrado com os filtros aplicados.
                </div>
              ) : (
                filteredCatalogArticles.map(art => {
                  const pasta = isPastaArticle(art);
                  return (
                    <button
                      key={art.id}
                      type="button"
                      disabled={pasta}
                      onClick={() => !pasta && handleSelectArticle(art)}
                      className={`w-full text-left px-4 py-3 flex items-center justify-between gap-3 transition-colors ${
                        pasta
                          ? 'bg-amber-50/40 dark:bg-amber-950/15 opacity-70 cursor-not-allowed'
                          : 'hover:bg-emerald-50/80 dark:hover:bg-surface-container cursor-pointer'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900 dark:text-on-surface truncate">
                          {art.description}
                        </div>
                        <div className="text-xs font-mono text-slate-500 dark:text-on-surface-muted mt-0.5">
                          SKU {art.sku}
                        </div>
                      </div>

                      {pasta ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 shrink-0">
                          <Lock className="w-3 h-3" />
                          Apenas em Pastas Frutos Secos
                        </span>
                      ) : (
                        <span
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border shrink-0 ${getRCategoryBadgeClasses(
                            art.category
                          )}`}
                        >
                          {getRCategoryLabel(art.category)}
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
