import React, { useMemo, useState, useRef } from 'react';
import type { RItem } from '../../types/index.ts';
import {
  formatDatePt,
  formatDateShort,
  formatTimePt,
  getLisbonDateFromIso,
  getRCategoryBadgeClasses,
  getRCategoryLabel,
  hapticTap,
  isPastaRItem,
  isVisibleInTreatR,
  shiftIsoDate,
  stripAccentsLower,
} from '../../utils/rItemsUtils.ts';
import {
  AlertTriangle,
  CalendarClock,
  Check,
  CheckCheck,
  CheckCircle2,
  ClipboardCheck,
  Layers,
  Minus,
  Plus,
  RotateCcw,
  Search,
  Store,
  Trash2,
  Warehouse,
  X,
  XCircle,
} from 'lucide-react';

interface TreatRTabProps {
  todayLisbon: string;
  items: RItem[];
  onTreatItem: (
    id: string,
    payload: { status: 'tratado' | 'nao_encontrado'; depreciatedQuantity?: number }
  ) => Promise<void>;
  onBatchTreat: (payload: {
    ids: string[];
    status: 'tratado' | 'nao_encontrado';
    depreciatedMode?: 'full' | 'zero';
  }) => Promise<void>;
  onRestoreItem: (id: string) => Promise<void>;
  onDeleteItem: (id: string) => Promise<void>;
}

type DateFilterKey = 'all' | 'anteriores' | 'hoje' | 'amanha';
type LocationFilterKey = 'all' | 'loja' | 'armazem';

export const TreatRTab: React.FC<TreatRTabProps> = ({
  todayLisbon,
  items,
  onTreatItem,
  onBatchTreat,
  onRestoreItem,
  onDeleteItem,
}) => {
  const tomorrowLisbon = useMemo(() => shiftIsoDate(todayLisbon, 1), [todayLisbon]);

  const [dateFilter, setDateFilter] = useState<DateFilterKey>('all');
  const [locationFilter, setLocationFilter] = useState<LocationFilterKey>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Modal de depreciação (ao marcar como Tratado)
  const [depreciateTarget, setDepreciateTarget] = useState<RItem | null>(null);
  const [depreciateQty, setDepreciateQty] = useState<number>(0);

  // Modal de confirmação de eliminação
  const [deleteTarget, setDeleteTarget] = useState<RItem | null>(null);

  // Modal Artigos Tratados Hoje
  const [isTreatedTodayOpen, setIsTreatedTodayOpen] = useState(false);

  // Modo Tratamento em Lote
  const [batchMode, setBatchMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isBatchTreatModalOpen, setIsBatchTreatModalOpen] = useState(false);

  // Toast de Desfazer (6 segundos)
  const [undoToast, setUndoToast] = useState<{ itemId: string; label: string } | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Todos os pendentes visíveis em Tratar R's (exclui Pastas FS futuras rDate > hoje)
  const visiblePending = useMemo(() => {
    return items
      .filter(i => isVisibleInTreatR(i, todayLisbon))
      .sort((a, b) => a.rDate.localeCompare(b.rDate) || a.productName.localeCompare(b.productName, 'pt'));
  }, [items, todayLisbon]);

  const counts = useMemo(() => {
    let anteriores = 0;
    let hoje = 0;
    let amanha = 0;
    for (const item of visiblePending) {
      if (item.rDate < todayLisbon) anteriores++;
      else if (item.rDate === todayLisbon) hoje++;
      else if (item.rDate === tomorrowLisbon) amanha++;
    }
    return {
      all: visiblePending.length,
      anteriores,
      hoje,
      amanha,
    };
  }, [visiblePending, todayLisbon, tomorrowLisbon]);

  // Filtragem por data primeiro (para contadores de localização)
  const dateFiltered = useMemo(() => {
    return visiblePending.filter(item => {
      if (dateFilter === 'anteriores') return item.rDate < todayLisbon;
      if (dateFilter === 'hoje') return item.rDate === todayLisbon;
      if (dateFilter === 'amanha') return item.rDate === tomorrowLisbon;
      return true;
    });
  }, [visiblePending, dateFilter, todayLisbon, tomorrowLisbon]);

  const locationCounts = useMemo(() => {
    let loja = 0;
    let armazem = 0;
    for (const item of dateFiltered) {
      if (item.location === 'armazem') armazem++;
      else loja++;
    }
    return { all: dateFiltered.length, loja, armazem };
  }, [dateFiltered]);

  const filteredList = useMemo(() => {
    const q = stripAccentsLower(searchQuery);
    return dateFiltered.filter(item => {
      if (locationFilter !== 'all' && item.location !== locationFilter) return false;
      if (!q) return true;
      return (
        stripAccentsLower(item.productName).includes(q) ||
        stripAccentsLower(item.productCode || '').includes(q) ||
        stripAccentsLower(item.subLocation || '').includes(q) ||
        stripAccentsLower(item.addedByName || '').includes(q)
      );
    });
  }, [dateFiltered, locationFilter, searchQuery]);

  // Itens elegíveis para tratamento em lote (rDate <= todayLisbon)
  const treatableFiltered = useMemo(
    () => filteredList.filter(i => i.rDate <= todayLisbon),
    [filteredList, todayLisbon]
  );

  // Artigos tratados hoje (hora de Lisboa)
  const treatedTodayItems = useMemo(() => {
    return items
      .filter(
        i =>
          (i.status === 'tratado' || i.status === 'nao_encontrado') &&
          getLisbonDateFromIso(i.treatedAt) === todayLisbon
      )
      .sort((a, b) => (b.treatedAt || '').localeCompare(a.treatedAt || ''));
  }, [items, todayLisbon]);

  const triggerUndoToast = (itemId: string, label: string) => {
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
    }
    setUndoToast({ itemId, label });
    undoTimerRef.current = window.setTimeout(() => {
      setUndoToast(null);
      undoTimerRef.current = null;
    }, 6000);
  };

  const openDepreciateModal = (item: RItem) => {
    hapticTap();
    setActionError(null);
    setDepreciateTarget(item);
    setDepreciateQty(item.quantity);
  };

  const handleConfirmTreat = async () => {
    if (!depreciateTarget) return;
    setBusyId(depreciateTarget.id);
    setActionError(null);
    hapticTap(16);
    try {
      const qty = Math.max(0, Math.floor(Number(depreciateQty) || 0));
      await onTreatItem(depreciateTarget.id, {
        status: 'tratado',
        depreciatedQuantity: qty,
      });
      triggerUndoToast(
        depreciateTarget.id,
        `${depreciateTarget.productName} tratado (${qty} un depreciadas)`
      );
      setDepreciateTarget(null);
    } catch (err: any) {
      setActionError(err?.message || 'Erro ao tratar artigo.');
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkNotFound = async (item: RItem) => {
    setBusyId(item.id);
    setActionError(null);
    hapticTap(16);
    try {
      await onTreatItem(item.id, { status: 'nao_encontrado', depreciatedQuantity: 0 });
      triggerUndoToast(item.id, `${item.productName} marcado como Não Encontrado`);
    } catch (err: any) {
      setActionError(err?.message || 'Erro ao marcar como não encontrado.');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setBusyId(deleteTarget.id);
    setActionError(null);
    hapticTap(16);
    try {
      await onDeleteItem(deleteTarget.id);
      setSelectedIds(prev => {
        const next = new Set(prev);
        next.delete(deleteTarget.id);
        return next;
      });
      setDeleteTarget(null);
    } catch (err: any) {
      setActionError(err?.message || 'Erro ao apagar registo.');
    } finally {
      setBusyId(null);
    }
  };

  const handleUndo = async () => {
    if (!undoToast) return;
    const idToRestore = undoToast.itemId;
    setUndoToast(null);
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    hapticTap();
    try {
      await onRestoreItem(idToRestore);
    } catch (err: any) {
      setActionError(err?.message || 'Erro ao desfazer tratamento.');
    }
  };

  const toggleSelectId = (id: string) => {
    hapticTap();
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectAllTreatable = () => {
    hapticTap();
    const treatableIds = treatableFiltered.map(i => i.id);
    const allSelected =
      treatableIds.length > 0 && treatableIds.every(id => selectedIds.has(id));
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(treatableIds));
    }
  };

  const handleExecuteBatchTreat = async (
    status: 'tratado' | 'nao_encontrado',
    depreciatedMode?: 'full' | 'zero'
  ) => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setBusyId('batch');
    setActionError(null);
    hapticTap(20);
    try {
      await onBatchTreat({ ids, status, depreciatedMode });
      setSelectedIds(new Set());
      setIsBatchTreatModalOpen(false);
      setBatchMode(false);
    } catch (err: any) {
      setActionError(err?.message || 'Erro ao tratar em lote.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="max-w-xl mx-auto px-3 sm:px-4 pt-4 pb-10 space-y-4">
      {/* Cabeçalho + Ações rápidas */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-on-surface tracking-tight">
            Tratar R's
          </h1>
          <p className="text-xs text-slate-500 dark:text-on-surface-muted">
            {counts.all} artigo(s) pendente(s) por tratar
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              hapticTap();
              setIsTreatedTodayOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-white dark:bg-surface-card border border-slate-200 dark:border-line text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 active:scale-95 transition-all cursor-pointer shadow-2xs"
          >
            <CheckCheck className="w-4 h-4" />
            <span>Tratados Hoje</span>
            <span className="px-1.5 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/60 font-mono text-[11px]">
              {treatedTodayItems.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              hapticTap();
              setBatchMode(prev => {
                if (prev) setSelectedIds(new Set());
                return !prev;
              });
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border active:scale-95 transition-all cursor-pointer ${
              batchMode
                ? 'bg-slate-900 text-white border-slate-900 dark:bg-emerald-600 dark:border-emerald-600'
                : 'bg-white dark:bg-surface-card text-slate-700 dark:text-on-surface border-slate-200 dark:border-line hover:bg-slate-50'
            }`}
          >
            <Layers className="w-4 h-4" />
            <span>{batchMode ? 'Sair Lote' : 'Lote'}</span>
          </button>
        </div>
      </div>

      {/* 4 Cartões de Filtro de Data */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <button
          type="button"
          onClick={() => {
            hapticTap();
            setDateFilter('all');
          }}
          className={`p-3 rounded-2xl border text-left transition-all active:scale-95 cursor-pointer ${
            dateFilter === 'all'
              ? 'bg-slate-900 text-white border-slate-900 dark:bg-emerald-600 dark:border-emerald-600 shadow-sm'
              : 'bg-white dark:bg-surface-card border-slate-200 dark:border-line text-slate-800 dark:text-on-surface'
          }`}
        >
          <div className="text-[11px] font-semibold opacity-80 leading-tight">
            Todos (Por Tratar)
          </div>
          <div className="text-xl font-extrabold font-mono tabular-nums mt-1">{counts.all}</div>
        </button>

        <button
          type="button"
          onClick={() => {
            hapticTap();
            setDateFilter('anteriores');
          }}
          className={`p-3 rounded-2xl border text-left transition-all active:scale-95 cursor-pointer ${
            dateFilter === 'anteriores'
              ? 'bg-amber-600 text-white border-amber-600 shadow-sm'
              : 'bg-white dark:bg-surface-card border-amber-200 dark:border-amber-800/60 text-amber-800 dark:text-amber-300'
          }`}
        >
          <div className="text-[11px] font-semibold opacity-85 leading-tight">
            Anteriores (Antes de hoje)
          </div>
          <div className="text-xl font-extrabold font-mono tabular-nums mt-1">
            {counts.anteriores}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            hapticTap();
            setDateFilter('hoje');
          }}
          className={`p-3 rounded-2xl border text-left transition-all active:scale-95 cursor-pointer ${
            dateFilter === 'hoje'
              ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
              : 'bg-white dark:bg-surface-card border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-300'
          }`}
        >
          <div className="text-[11px] font-semibold opacity-85 leading-tight">
            Hoje ({formatDateShort(todayLisbon)})
          </div>
          <div className="text-xl font-extrabold font-mono tabular-nums mt-1">{counts.hoje}</div>
        </button>

        <button
          type="button"
          onClick={() => {
            hapticTap();
            setDateFilter('amanha');
          }}
          className={`p-3 rounded-2xl border text-left transition-all active:scale-95 cursor-pointer ${
            dateFilter === 'amanha'
              ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
              : 'bg-white dark:bg-surface-card border-blue-200 dark:border-blue-800/60 text-blue-800 dark:text-blue-300'
          }`}
        >
          <div className="text-[11px] font-semibold opacity-85 leading-tight">
            Amanhã ({formatDateShort(tomorrowLisbon)})
          </div>
          <div className="text-xl font-extrabold font-mono tabular-nums mt-1">{counts.amanha}</div>
        </button>
      </div>

      {/* Banner de aviso quando existem datas anteriores por tratar noutros filtros */}
      {counts.anteriores > 0 && dateFilter !== 'anteriores' && (
        <div className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200">
          <div className="flex items-start gap-2.5 text-xs sm:text-sm font-medium">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span>
              Existem <strong>{counts.anteriores}</strong> artigo(s) com data anterior a hoje por
              tratar.
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              hapticTap();
              setDateFilter('anteriores');
            }}
            className="px-3 py-1.5 rounded-xl bg-amber-600 text-white text-xs font-bold whitespace-nowrap active:scale-95 cursor-pointer shrink-0"
          >
            Ver Anteriores
          </button>
        </div>
      )}

      {/* Filtros de Localização + Pesquisa */}
      <div className="bg-white dark:bg-surface-card rounded-2xl border border-slate-200 dark:border-line p-3.5 shadow-xs space-y-2.5">
        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={() => {
              hapticTap();
              setLocationFilter('all');
            }}
            className={`py-2 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
              locationFilter === 'all'
                ? 'bg-slate-900 text-white border-slate-900 dark:bg-emerald-600 dark:border-emerald-600'
                : 'bg-slate-50 dark:bg-surface-container text-slate-700 dark:text-on-surface-muted border-slate-200 dark:border-line'
            }`}
          >
            Todos ({locationCounts.all})
          </button>
          <button
            type="button"
            onClick={() => {
              hapticTap();
              setLocationFilter('loja');
            }}
            className={`py-2 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-1 ${
              locationFilter === 'loja'
                ? 'bg-emerald-600 text-white border-emerald-600'
                : 'bg-emerald-50/70 dark:bg-emerald-950/20 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/50'
            }`}
          >
            <Store className="w-3.5 h-3.5" />
            Loja ({locationCounts.loja})
          </button>
          <button
            type="button"
            onClick={() => {
              hapticTap();
              setLocationFilter('armazem');
            }}
            className={`py-2 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-1 ${
              locationFilter === 'armazem'
                ? 'bg-amber-600 text-white border-amber-600'
                : 'bg-amber-50/70 dark:bg-amber-950/20 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/50'
            }`}
          >
            <Warehouse className="w-3.5 h-3.5" />
            Armazém ({locationCounts.armazem})
          </button>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Filtrar por artigo, SKU, sub-localização..."
            className="w-full pl-9 pr-9 py-2.5 rounded-xl border border-slate-200 dark:border-line bg-slate-50 dark:bg-surface-container text-sm text-slate-900 dark:text-on-surface focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {actionError && (
        <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-200 text-xs sm:text-sm font-semibold">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          <span>{actionError}</span>
        </div>
      )}

      {/* Lista de Artigos Pendentes */}
      {filteredList.length === 0 ? (
        <div className="bg-white dark:bg-surface-card rounded-2xl border border-slate-200 dark:border-line p-8 text-center space-y-2 shadow-xs">
          <ClipboardCheck className="w-10 h-10 text-emerald-500 mx-auto" />
          <h3 className="text-base font-bold text-slate-800 dark:text-on-surface">
            Sem artigos pendentes
          </h3>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-on-surface-muted">
            Não existem datas R por tratar para os filtros selecionados.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredList.map(item => {
            const isPast = item.rDate < todayLisbon;
            const isTomorrow = item.rDate > todayLisbon;
            const isPasta = isPastaRItem(item);
            const isSelected = selectedIds.has(item.id);
            const isBusy = busyId === item.id;

            const dateBadgeClass = isPast
              ? 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800'
              : isTomorrow
              ? 'bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800'
              : 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800';

            return (
              <article
                key={item.id}
                className={`bg-white dark:bg-surface-card rounded-2xl border p-4 shadow-xs transition-all space-y-3 ${
                  isSelected
                    ? 'border-emerald-600 ring-2 ring-emerald-500/20'
                    : isPast
                    ? 'border-amber-300 dark:border-amber-800/70'
                    : 'border-slate-200 dark:border-line'
                }`}
              >
                <div className="flex items-start gap-3">
                  {batchMode && !isTomorrow && (
                    <button
                      type="button"
                      onClick={() => toggleSelectId(item.id)}
                      aria-label={`Selecionar ${item.productName}`}
                      className={`mt-0.5 w-6 h-6 rounded-lg border-2 flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : 'border-slate-300 dark:border-line bg-slate-50 dark:bg-surface-container'
                      }`}
                    >
                      {isSelected && <Check className="w-4 h-4" />}
                    </button>
                  )}

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-on-surface leading-snug">
                          {item.productName}
                        </h3>
                        {isPasta && item.productionDate && item.expiryDate && (
                          <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300 mt-0.5">
                            Pastas Frutos Secos · Prod.: {formatDatePt(item.productionDate)} · Validade:{' '}
                            {formatDatePt(item.expiryDate)}
                          </p>
                        )}
                      </div>

                      <span className="px-2.5 py-1 rounded-xl bg-slate-900 dark:bg-surface-container text-white dark:text-on-surface text-xs font-extrabold font-mono tabular-nums shrink-0">
                        {item.quantity} un
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
                      <span className={`px-2 py-0.5 rounded-md font-bold border font-mono ${dateBadgeClass}`}>
                        {isPast ? 'Anterior · ' : isTomorrow ? 'Amanhã · ' : 'Hoje · '}
                        {formatDatePt(item.rDate)}
                      </span>

                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-bold border ${
                          item.location === 'armazem'
                            ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
                            : 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                        }`}
                      >
                        {item.location === 'armazem' ? (
                          <Warehouse className="w-3 h-3" />
                        ) : (
                          <Store className="w-3 h-3" />
                        )}
                        {item.location === 'armazem' ? 'Armazém' : 'Loja'}
                      </span>

                      <span
                        className={`px-2 py-0.5 rounded-md font-semibold border ${getRCategoryBadgeClasses(
                          item.category
                        )}`}
                      >
                        {getRCategoryLabel(item.category)}
                      </span>

                      {item.productCode && (
                        <span className="font-mono text-slate-500 dark:text-on-surface-muted">
                          SKU {item.productCode}
                        </span>
                      )}
                    </div>

                    {(item.subLocation || item.notes) && (
                      <div className="text-xs text-slate-600 dark:text-on-surface-muted bg-slate-50 dark:bg-surface-container rounded-xl px-3 py-2 space-y-0.5">
                        {item.subLocation && (
                          <div>
                            <span className="font-semibold">Local:</span> {item.subLocation}
                          </div>
                        )}
                        {item.notes && (
                          <div>
                            <span className="font-semibold">Obs.:</span> {item.notes}
                          </div>
                        )}
                      </div>
                    )}

                    <div className="text-[11px] text-slate-500 dark:text-on-surface-subtle">
                      Adicionado por <strong className="text-slate-700 dark:text-on-surface-muted">{item.addedByName}</strong>{' '}
                      <span className="font-mono">({item.addedByNumber})</span> ·{' '}
                      {formatTimePt(item.addedAt)}
                    </div>
                  </div>
                </div>

                {/* Ações do Cartão */}
                {!batchMode && (
                  <div className="pt-2 border-t border-slate-100 dark:border-line-subtle flex items-center gap-2 flex-wrap">
                    {isTomorrow ? (
                      <>
                        <div className="flex-1 inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/35 px-3 py-2 rounded-xl border border-blue-200 dark:border-blue-800/60">
                          <CalendarClock className="w-4 h-4 shrink-0" />
                          <span>Disponível para tratamento amanhã</span>
                        </div>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            hapticTap();
                            setDeleteTarget(item);
                          }}
                          className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-bold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 hover:bg-rose-100 active:scale-95 transition-all cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Apagar</span>
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => openDepreciateModal(item)}
                          className="flex-1 min-w-[140px] inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white active:scale-95 transition-all cursor-pointer disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Marcar como Tratado</span>
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleMarkNotFound(item)}
                          className="inline-flex items-center justify-center gap-1 px-3 py-2.5 rounded-xl text-xs font-bold bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700 hover:bg-amber-100 active:scale-95 transition-all cursor-pointer disabled:opacity-50"
                        >
                          <XCircle className="w-4 h-4" />
                          <span>Não Encontrado</span>
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            hapticTap();
                            setDeleteTarget(item);
                          }}
                          aria-label="Apagar registo"
                          className="p-2.5 rounded-xl text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 hover:bg-rose-100 active:scale-95 transition-all cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Barra Fixa Escura do Modo Lote */}
      {batchMode && (
        <div className="fixed bottom-16 left-2 right-2 sm:left-1/2 sm:-translate-x-1/2 sm:max-w-xl z-40 bg-slate-900 text-white rounded-2xl shadow-2xl border border-slate-700 p-3 flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <button
              type="button"
              onClick={handleSelectAllTreatable}
              className="font-bold text-emerald-400 hover:underline cursor-pointer"
            >
              {treatableFiltered.length > 0 &&
              treatableFiltered.every(i => selectedIds.has(i.id))
                ? 'Desmarcar Todos'
                : `Selecionar Todos (${treatableFiltered.length})`}
            </button>
            <span className="font-mono font-bold">
              {selectedIds.size} selecionado(s)
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={selectedIds.size === 0 || busyId === 'batch'}
              onClick={() => {
                hapticTap();
                setIsBatchTreatModalOpen(true);
              }}
              className="py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-bold active:scale-95 transition-all cursor-pointer"
            >
              Tratar Selecionados
            </button>
            <button
              type="button"
              disabled={selectedIds.size === 0 || busyId === 'batch'}
              onClick={() => handleExecuteBatchTreat('nao_encontrado')}
              className="py-2.5 px-3 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-40 text-white text-xs font-bold active:scale-95 transition-all cursor-pointer"
            >
              Marcar Não Encontrados
            </button>
          </div>
        </div>
      )}

      {/* Toast Desfazer (6 segundos) */}
      {undoToast && (
        <div className="fixed bottom-20 left-3 right-3 sm:left-1/2 sm:-translate-x-1/2 sm:max-w-md z-50 bg-slate-900 text-white rounded-2xl shadow-xl border border-slate-700 px-4 py-3 flex items-center justify-between gap-3">
          <span className="text-xs sm:text-sm font-medium truncate">{undoToast.label}</span>
          <button
            type="button"
            onClick={handleUndo}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shrink-0 active:scale-95 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Desfazer
          </button>
        </div>
      )}

      {/* Modal: Quantas unidades foram depreciadas? */}
      {depreciateTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setDepreciateTarget(null)}
        >
          <div
            className="bg-white dark:bg-surface-card w-full max-w-sm rounded-2xl border border-slate-200 dark:border-line shadow-2xl p-5 space-y-4"
            onClick={e => e.stopPropagation()}
          >
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-on-surface">
                Quantas unidades foram depreciadas?
              </h3>
              <p className="text-xs text-slate-500 dark:text-on-surface-muted mt-1">
                {depreciateTarget.productName} · Registado: {depreciateTarget.quantity} un
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  hapticTap();
                  setDepreciateQty(q => Math.max(0, q - 1));
                }}
                className="w-11 h-11 rounded-xl border border-slate-300 dark:border-line bg-slate-50 dark:bg-surface-container flex items-center justify-center active:scale-95 cursor-pointer"
              >
                <Minus className="w-4 h-4" />
              </button>
              <input
                type="number"
                min={0}
                step={1}
                inputMode="numeric"
                value={depreciateQty}
                onChange={e => {
                  const val = parseInt(e.target.value, 10);
                  setDepreciateQty(Number.isFinite(val) && val >= 0 ? val : 0);
                }}
                className="flex-1 h-11 text-center text-lg font-extrabold font-mono rounded-xl border border-slate-300 dark:border-line bg-white dark:bg-surface-container text-slate-900 dark:text-on-surface"
              />
              <button
                type="button"
                onClick={() => {
                  hapticTap();
                  setDepreciateQty(q => q + 1);
                }}
                className="w-11 h-11 rounded-xl border border-slate-300 dark:border-line bg-slate-50 dark:bg-surface-container flex items-center justify-center active:scale-95 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  hapticTap();
                  setDepreciateQty(depreciateTarget.quantity);
                }}
                className={`py-2 px-3 rounded-xl text-xs font-bold border transition-all active:scale-95 cursor-pointer ${
                  depreciateQty === depreciateTarget.quantity
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-indigo-50 dark:bg-indigo-950/35 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800'
                }`}
              >
                Todas ({depreciateTarget.quantity} un)
              </button>
              <button
                type="button"
                onClick={() => {
                  hapticTap();
                  setDepreciateQty(0);
                }}
                className={`py-2 px-3 rounded-xl text-xs font-bold border transition-all active:scale-95 cursor-pointer ${
                  depreciateQty === 0
                    ? 'bg-slate-900 text-white border-slate-900 dark:bg-emerald-600 dark:border-emerald-600'
                    : 'bg-slate-50 dark:bg-surface-container text-slate-700 dark:text-on-surface-muted border-slate-200 dark:border-line'
                }`}
              >
                0 (Nenhuma)
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDepreciateTarget(null)}
                className="py-2.5 rounded-xl text-xs font-bold border border-slate-200 dark:border-line text-slate-700 dark:text-on-surface hover:bg-slate-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={busyId === depreciateTarget.id}
                onClick={handleConfirmTreat}
                className="py-2.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white active:scale-95 cursor-pointer disabled:opacity-50"
              >
                {busyId === depreciateTarget.id ? 'A gravar...' : 'Confirmar Tratamento'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Confirmação de Tratamento em Lote */}
      {isBatchTreatModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setIsBatchTreatModalOpen(false)}
        >
          <div
            className="bg-white dark:bg-surface-card w-full max-w-sm rounded-2xl border border-slate-200 dark:border-line shadow-2xl p-5 space-y-4"
            onClick={e => e.stopPropagation()}
          >
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-on-surface">
                Tratar {selectedIds.size} artigo(s) em lote
              </h3>
              <p className="text-xs text-slate-500 dark:text-on-surface-muted mt-1">
                Escolha como registar as unidades depreciadas para os artigos selecionados:
              </p>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                disabled={busyId === 'batch'}
                onClick={() => handleExecuteBatchTreat('tratado', 'full')}
                className="w-full py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold active:scale-95 cursor-pointer"
              >
                Depreciar Todas as Unidades Registadas
              </button>
              <button
                type="button"
                disabled={busyId === 'batch'}
                onClick={() => handleExecuteBatchTreat('tratado', 'zero')}
                className="w-full py-3 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-bold active:scale-95 cursor-pointer"
              >
                Marcar Tratados com 0 Unidades Depreciadas
              </button>
              <button
                type="button"
                onClick={() => setIsBatchTreatModalOpen(false)}
                className="w-full py-2.5 px-4 rounded-xl border border-slate-200 dark:border-line text-slate-700 dark:text-on-surface text-xs font-bold cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Confirmação de Apagar */}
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
                  Apagar registo?
                </h3>
                <p className="text-xs text-slate-600 dark:text-on-surface-muted mt-1">
                  Vai eliminar permanentemente <strong>{deleteTarget.productName}</strong> (Data R{' '}
                  {formatDatePt(deleteTarget.rDate)}). Esta ação não pode ser desfeita.
                </p>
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
                disabled={busyId === deleteTarget.id}
                onClick={handleConfirmDelete}
                className="py-2.5 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white active:scale-95 cursor-pointer disabled:opacity-50"
              >
                {busyId === deleteTarget.id ? 'A apagar...' : 'Sim, Apagar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Artigos Tratados Hoje */}
      {isTreatedTodayOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setIsTreatedTodayOpen(false)}
        >
          <div
            className="bg-white dark:bg-surface-card w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-line shadow-2xl flex flex-col max-h-[82vh] overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-line flex items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-on-surface">
                  Artigos Tratados Hoje
                </h3>
                <p className="text-xs text-slate-500 dark:text-on-surface-muted">
                  {formatDatePt(todayLisbon)} · {treatedTodayItems.length} registo(s)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsTreatedTodayOpen(false)}
                className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-surface-container cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-line-subtle">
              {treatedTodayItems.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500 dark:text-on-surface-muted">
                  Ainda não foram tratados artigos hoje.
                </div>
              ) : (
                treatedTodayItems.map(item => (
                  <div key={item.id} className="p-4 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-slate-900 dark:text-on-surface truncate">
                        {item.productName}
                      </div>
                      <div className="flex items-center gap-2 mt-1 flex-wrap text-[11px]">
                        <span
                          className={`px-2 py-0.5 rounded-md font-bold ${
                            item.status === 'nao_encontrado'
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                              : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                          }`}
                        >
                          {item.status === 'nao_encontrado'
                            ? 'Não Encontrado'
                            : `Tratado · ${item.depreciatedQuantity ?? 0} un deprec.`}
                        </span>
                        <span className="text-slate-500 dark:text-on-surface-muted">
                          {item.treatedByName || '-'} · {formatTimePt(item.treatedAt)}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        hapticTap();
                        await onRestoreItem(item.id);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 active:scale-95 cursor-pointer shrink-0"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Restaurar
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
