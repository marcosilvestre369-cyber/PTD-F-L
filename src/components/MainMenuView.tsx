import React from 'react';
import { Collaborator } from '../types/index.ts';
import {
  ClipboardList,
  CalendarClock,
  Nut,
  ShoppingBasket,
  Apple,
  Palmtree,
  Briefcase,
  BarChart3,
  Settings,
  ChevronRight,
} from 'lucide-react';

export type AppView =
  | 'menu'
  | 'tarefas'
  | 'gestor_r'
  | 'pastas_fs'
  | 'stocks'
  | 'pde'
  | 'ferias'
  | 'ferias_chf'
  | 'relatorio'
  | 'admin';

export type NavSectionView = Exclude<AppView, 'menu'>;

interface MainMenuViewProps {
  currentUser: Collaborator;
  onSelectView: (view: NavSectionView) => void;
}

interface MenuTileItem {
  id: NavSectionView;
  label: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  iconBoxClass: string;
  onClick: () => void;
}

export const MainMenuView: React.FC<MainMenuViewProps> = ({
  currentUser,
  onSelectView,
}) => {
  const isAdmin = currentUser.role === 'ADMIN';
  const isAdmin2 = currentUser.role === 'ADMIN_2';
  const isAnyAdmin = isAdmin || isAdmin2;
  const isGestorStocksPde = currentUser.role === 'GESTOR_STOCKS_PDE';
  const canViewOperations = !isGestorStocksPde;

  const roleLabel =
    currentUser.role === 'ADMIN'
      ? 'Administrador'
      : currentUser.role === 'ADMIN_2'
      ? 'Administrador 2'
      : currentUser.role === 'GESTOR_STOCKS_PDE'
      ? 'Gestor Stocks & PDE'
      : 'Colaborador';

  const sectionTiles: MenuTileItem[] = [
    ...(canViewOperations
      ? [
          {
            id: 'tarefas' as const,
            label: 'Tarefas',
            subtitle: 'Plano diário e turnos',
            icon: ClipboardList,
            iconBoxClass:
              'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 group-hover:bg-emerald-500/18',
            onClick: () => onSelectView('tarefas'),
          },
          {
            id: 'gestor_r' as const,
            label: 'Validades',
            subtitle: "Registo e tratamento R's",
            icon: CalendarClock,
            iconBoxClass:
              'bg-teal-500/12 text-teal-600 dark:text-teal-400 border-teal-500/20 group-hover:bg-teal-500/18',
            onClick: () => onSelectView('gestor_r'),
          },
          {
            id: 'pastas_fs' as const,
            label: 'Pastas Frutos Secos',
            subtitle: 'Produção e depreciação',
            icon: Nut,
            iconBoxClass:
              'bg-amber-500/12 text-amber-600 dark:text-amber-400 border-amber-500/20 group-hover:bg-amber-500/18',
            onClick: () => onSelectView('pastas_fs'),
          },
        ]
      : []),
    {
      id: 'stocks',
      label: 'Stocks',
      subtitle: 'Excessos e reforços',
      icon: ShoppingBasket,
      iconBoxClass:
        'bg-sky-500/12 text-sky-600 dark:text-sky-400 border-sky-500/20 group-hover:bg-sky-500/18',
      onClick: () => onSelectView('stocks'),
    },
    {
      id: 'pde',
      label: 'PDE',
      subtitle: 'Processo de divergência na entrega',
      icon: Apple,
      iconBoxClass:
        'bg-rose-500/12 text-rose-600 dark:text-rose-400 border-rose-500/20 group-hover:bg-rose-500/18',
      onClick: () => onSelectView('pde'),
    },
    ...(canViewOperations
      ? [
          {
            id: 'ferias' as const,
            label: 'Férias',
            subtitle: 'Mapa anual da equipa',
            icon: Palmtree,
            iconBoxClass:
              'bg-cyan-500/12 text-cyan-600 dark:text-cyan-400 border-cyan-500/20 group-hover:bg-cyan-500/18',
            onClick: () => onSelectView('ferias'),
          },
        ]
      : []),
    ...(isAdmin2
      ? [
          {
            id: 'ferias_chf' as const,
            label: 'Férias CHF',
            subtitle: 'Escala de chefias',
            icon: Briefcase,
            iconBoxClass:
              'bg-violet-500/12 text-violet-600 dark:text-violet-400 border-violet-500/20 group-hover:bg-violet-500/18',
            onClick: () => onSelectView('ferias_chf'),
          },
        ]
      : []),
    ...(isAnyAdmin
      ? [
          {
            id: 'relatorio' as const,
            label: 'Relatórios',
            subtitle: 'Consolidado e análises',
            icon: BarChart3,
            iconBoxClass:
              'bg-indigo-500/12 text-indigo-600 dark:text-indigo-400 border-indigo-500/20 group-hover:bg-indigo-500/18',
            onClick: () => onSelectView('relatorio'),
          },
        ]
      : []),
    ...(isAdmin
      ? [
          {
            id: 'admin' as const,
            label: 'Definições',
            subtitle: 'Equipa, catálogo e dados',
            icon: Settings,
            iconBoxClass:
              'bg-slate-500/12 text-slate-600 dark:text-slate-300 border-slate-500/20 group-hover:bg-slate-500/18',
            onClick: () => onSelectView('admin'),
          },
        ]
      : []),
  ];

  const todayFormatted = new Intl.DateTimeFormat('pt-PT', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(new Date());

  const gridColsClass =
    sectionTiles.length <= 2
      ? 'grid-cols-1 sm:grid-cols-2 max-w-2xl'
      : sectionTiles.length <= 4
      ? 'grid-cols-2 lg:grid-cols-4 max-w-5xl'
      : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 max-w-5xl';

  return (
    <section
      aria-label="Menu principal"
      className="w-full min-h-[calc(100vh-8.5rem)] bg-surface py-7 sm:py-12 px-4 sm:px-6 lg:px-8"
    >
      <div className="max-w-5xl mx-auto">
        {/* Cabeçalho moderno de boas-vindas */}
        <div className="mb-7 sm:mb-10 flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-5 border-b border-line">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-primary capitalize">
              {todayFormatted}
            </p>
            <h1 className="mt-1 text-2xl sm:text-3xl font-extrabold text-on-surface tracking-tight truncate">
              {currentUser.name}
            </h1>
          </div>
          <div className="flex items-center gap-2 text-xs text-on-surface-muted shrink-0">
            <span className="font-semibold text-on-surface">{roleLabel}</span>
            <span aria-hidden="true" className="text-on-surface-subtle">
              ·
            </span>
            <span className="font-mono tabular-nums text-on-surface-subtle">
              Nº {currentUser.mecanographicNumber}
            </span>
          </div>
        </div>

        {/* Grelha de Mosaicos do Menu */}
        <div className={`grid ${gridColsClass} mx-auto gap-3 sm:gap-4`}>
          {sectionTiles.map(tile => {
            const Icon = tile.icon;

            return (
              <button
                key={tile.id}
                type="button"
                onClick={tile.onClick}
                aria-label={tile.label}
                className="group relative flex flex-col items-start justify-between gap-4 min-h-[132px] sm:min-h-[154px] p-4 sm:p-5 rounded-2xl bg-surface-card border border-line shadow-xs hover:shadow-md hover:border-primary/40 hover:-translate-y-0.5 active:scale-[0.985] transition-all duration-150 cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
              >
                <div className="w-full flex items-start justify-between gap-2">
                  <div
                    className={`w-11 h-11 sm:w-12 sm:h-12 rounded-xl border flex items-center justify-center shrink-0 transition-all duration-150 group-hover:scale-105 ${tile.iconBoxClass}`}
                  >
                    <Icon className="w-5 h-5 sm:w-6 sm:h-6" strokeWidth={1.85} />
                  </div>
                  <ChevronRight className="w-4 h-4 text-on-surface-subtle opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 group-hover:text-primary transition-all duration-150 shrink-0 mt-1 hidden sm:block" />
                </div>

                <div className="space-y-0.5 min-w-0 w-full">
                  <span className="block text-sm sm:text-[15px] font-bold leading-snug tracking-tight text-on-surface truncate">
                    {tile.label}
                  </span>
                  <span className="block text-[11px] sm:text-xs text-on-surface-muted leading-snug truncate">
                    {tile.subtitle}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
};
