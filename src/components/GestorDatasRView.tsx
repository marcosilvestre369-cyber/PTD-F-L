import React, { useState, useEffect, useCallback, useMemo } from 'react';
import type { Article, Collaborator, RItem, RItemLocation } from '../types/index.ts';
import { api } from '../services/api.ts';
import {
  getLisbonTodayIso,
  hapticTap,
  isVisibleInTreatR,
} from '../utils/rItemsUtils.ts';
import { AddRTab } from './gestorR/AddRTab.tsx';
import { TreatRTab } from './gestorR/TreatRTab.tsx';
import { HistoryRTab } from './gestorR/HistoryRTab.tsx';
import {
  ClipboardCheck,
  History,
  PlusCircle,
  RefreshCw,
} from 'lucide-react';

export type GestorRSubTab = 'adicionar' | 'tratar' | 'historico';

interface GestorDatasRViewProps {
  currentUser: Collaborator;
  initialTab?: GestorRSubTab;
}

export const GestorDatasRView: React.FC<GestorDatasRViewProps> = ({
  currentUser,
  initialTab = 'adicionar',
}) => {
  const [activeSubTab, setActiveSubTab] = useState<GestorRSubTab>(initialTab);
  const [items, setItems] = useState<RItem[]>([]);
  const [todayLisbon, setTodayLisbon] = useState<string>(getLisbonTodayIso());
  const [articles, setArticles] = useState<Article[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    setActiveSubTab(initialTab);
  }, [initialTab]);

  const loadData = useCallback(async (silent = false, signal?: AbortSignal) => {
    if (!silent) setIsLoading(true);
    setLoadError(null);
    try {
      if (silent) {
        const rRes = await api.getRItems(signal);
        setItems(rRes.items || []);
        setTodayLisbon(rRes.todayLisbon || getLisbonTodayIso());
      } else {
        const [rRes, artList] = await Promise.all([
          api.getRItems(signal),
          api.getArticles(false, signal),
        ]);
        setItems(rRes.items || []);
        setTodayLisbon(rRes.todayLisbon || getLisbonTodayIso());
        setArticles(artList || []);
      }
    } catch (err: any) {
      if (!api.isAbortError(err)) {
        setLoadError(err?.message || 'Erro ao carregar dados de Validades.');
      }
    } finally {
      if (!silent) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadData(false, controller.signal);

    const interval = window.setInterval(() => {
      if (!document.hidden) {
        void loadData(true);
      }
    }, 90_000);

    const onVisibility = () => {
      if (!document.hidden) {
        void loadData(true);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      controller.abort();
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [loadData]);

  // Badge vermelho em Tratar R's: total de pendentes por tratar (incluindo Pastas FS com rDate <= hoje)
  const pendingTreatCount = useMemo(
    () => items.filter(i => isVisibleInTreatR(i, todayLisbon)).length,
    [items, todayLisbon]
  );

  const handleCreateItem = async (payload: {
    mode: 'standard';
    articleId: string;
    productCode: string;
    productName: string;
    rDate: string;
    quantity: number;
    location: RItemLocation;
    subLocation?: string;
    notes?: string;
  }) => {
    const res = await api.createRItem(payload);
    if (res.item) {
      setItems(prev => [res.item, ...prev.filter(i => i.id !== res.item.id)]);
    }
  };

  const handleTreatItem = async (
    id: string,
    payload: { status: 'tratado' | 'nao_encontrado'; depreciatedQuantity?: number }
  ) => {
    const res = await api.treatRItem(id, payload);
    if (res.item) {
      setItems(prev => prev.map(i => (i.id === res.item.id ? res.item : i)));
    }
  };

  const handleBatchTreat = async (payload: {
    ids: string[];
    status: 'tratado' | 'nao_encontrado';
    depreciatedMode?: 'full' | 'zero';
  }) => {
    const res = await api.batchTreatRItems(payload);
    if (Array.isArray(res.items) && res.items.length > 0) {
      const updatedMap = new Map(res.items.map(i => [i.id, i]));
      setItems(prev => prev.map(i => updatedMap.get(i.id) || i));
    }
  };

  const handleRestoreItem = async (id: string) => {
    const res = await api.restoreRItem(id);
    if (res.item) {
      setItems(prev => prev.map(i => (i.id === res.item.id ? res.item : i)));
    }
  };

  const handleDeleteItem = async (id: string) => {
    await api.deleteRItem(id);
    setItems(prev => prev.filter(i => i.id !== id));
  };

  const navTabs: Array<{
    id: GestorRSubTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    { id: 'adicionar', label: 'Adicionar R', icon: PlusCircle },
    {
      id: 'tratar',
      label: "Tratar R's",
      icon: ClipboardCheck,
      badge: pendingTreatCount,
    },
    { id: 'historico', label: 'Histórico', icon: History },
  ];

  return (
    <div className="min-h-[calc(100vh-8rem)] bg-surface pb-24">
      {isLoading ? (
        <div className="max-w-xl mx-auto px-4 py-16 flex flex-col items-center justify-center gap-3 text-on-surface-muted">
          <div className="w-6 h-6 rounded-full border-2 border-line border-t-primary animate-spin" />
          <span className="text-sm font-medium">A carregar Validades...</span>
        </div>
      ) : loadError ? (
        <div className="max-w-xl mx-auto px-4 py-10">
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
        </div>
      ) : (
        <>
          {activeSubTab === 'adicionar' && (
            <AddRTab
              currentUser={currentUser}
              todayLisbon={todayLisbon}
              articles={articles}
              items={items}
              onCreateItem={handleCreateItem}
            />
          )}

          {activeSubTab === 'tratar' && (
            <TreatRTab
              todayLisbon={todayLisbon}
              items={items}
              onTreatItem={handleTreatItem}
              onBatchTreat={handleBatchTreat}
              onRestoreItem={handleRestoreItem}
              onDeleteItem={handleDeleteItem}
            />
          )}

          {activeSubTab === 'historico' && (
            <HistoryRTab
              todayLisbon={todayLisbon}
              items={items}
              onRestoreItem={handleRestoreItem}
            />
          )}
        </>
      )}

      {/* Barra de Navegação Inferior Fixa (3 Abas) */}
      <nav
        aria-label="Navegação Validades"
        className="fixed bottom-0 left-0 right-0 z-30 bg-surface-card/95 backdrop-blur-md border-t border-line shadow-lg"
      >
        <div className="max-w-xl mx-auto grid grid-cols-3 px-2 py-1.5 gap-1.5">
          {navTabs.map(tab => {
            const Icon = tab.icon;
            const active = activeSubTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  hapticTap();
                  setActiveSubTab(tab.id);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className={`relative flex flex-col items-center justify-center gap-0.5 py-2 px-1 rounded-xl text-[11px] font-bold transition-all active:scale-95 cursor-pointer ${
                  active
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                    : 'text-slate-500 dark:text-on-surface-muted hover:text-slate-800 dark:hover:text-on-surface'
                }`}
              >
                <div className="relative">
                  <Icon className="w-5 h-5" />
                  {typeof tab.badge === 'number' && tab.badge > 0 && (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-extrabold font-mono flex items-center justify-center border-2 border-white dark:border-surface-card">
                      {tab.badge > 99 ? '99+' : tab.badge}
                    </span>
                  )}
                </div>
                <span className="truncate max-w-full leading-tight">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
};
