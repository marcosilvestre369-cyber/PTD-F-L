import React from 'react';
import { Collaborator } from '../types/index.ts';
import {
  ShoppingBasket,
  Apple,
  BarChart3,
  TrendingUp,
  Palmtree,
  Briefcase,
  Settings,
} from 'lucide-react';

export const PtdBoardIcon: React.FC<{ className?: string; strokeWidth?: number }> = ({
  className = 'w-6 h-6',
  strokeWidth = 1.75,
}) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={strokeWidth}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <rect x="2.5" y="4" width="19" height="13.5" rx="2.5" />
    <text
      x="12"
      y="13.2"
      textAnchor="middle"
      fill="currentColor"
      stroke="none"
      fontSize="7"
      fontWeight="700"
      letterSpacing="0.3"
      fontFamily="system-ui, -apple-system, sans-serif"
    >
      PTD
    </text>
    <path d="M12 17.5V20.5" />
    <path d="M8.5 20.5H15.5" />
  </svg>
);

export type AppView =
  | 'menu'
  | 'tarefas'
  | 'stocks'
  | 'pde'
  | 'relatorio'
  | 'vendas'
  | 'ferias'
  | 'ferias_chf'
  | 'admin';

export type NavSectionView = Exclude<AppView, 'menu'>;

interface MainMenuViewProps {
  currentUser: Collaborator;
  onSelectView: (view: NavSectionView) => void;
}

interface MenuTileItem {
  id: NavSectionView;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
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
  const canViewTasks = !isGestorStocksPde;

  const roleLabel =
    currentUser.role === 'ADMIN'
      ? 'Administrador'
      : currentUser.role === 'ADMIN_2'
      ? 'Administrador 2'
      : currentUser.role === 'GESTOR_STOCKS_PDE'
      ? 'Gestor Stocks & PDE'
      : 'Colaborador';

  const sectionTiles: MenuTileItem[] = [
    ...(canViewTasks
      ? [
          {
            id: 'tarefas' as const,
            label: 'Tarefas',
            icon: PtdBoardIcon,
            onClick: () => onSelectView('tarefas'),
          },
        ]
      : []),
    {
      id: 'stocks',
      label: 'Stocks',
      icon: ShoppingBasket,
      onClick: () => onSelectView('stocks'),
    },
    {
      id: 'pde',
      label: 'PDE',
      icon: Apple,
      onClick: () => onSelectView('pde'),
    },
    ...(isAnyAdmin
      ? [
          {
            id: 'relatorio' as const,
            label: 'Relatórios',
            icon: BarChart3,
            onClick: () => onSelectView('relatorio'),
          },
        ]
      : []),
    ...(!isGestorStocksPde
      ? [
          {
            id: 'vendas' as const,
            label: 'Vendas',
            icon: TrendingUp,
            onClick: () => onSelectView('vendas'),
          },
          {
            id: 'ferias' as const,
            label: 'Férias',
            icon: Palmtree,
            onClick: () => onSelectView('ferias'),
          },
        ]
      : []),
    ...(isAdmin2
      ? [
          {
            id: 'ferias_chf' as const,
            label: 'Férias CHF',
            icon: Briefcase,
            onClick: () => onSelectView('ferias_chf'),
          },
        ]
      : []),
    ...(isAdmin
      ? [
          {
            id: 'admin' as const,
            label: 'Definições',
            icon: Settings,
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
      ? 'grid-cols-2 max-w-md'
      : sectionTiles.length <= 4
      ? 'grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 max-w-4xl'
      : 'grid-cols-3 sm:grid-cols-3 lg:grid-cols-4 max-w-5xl';

  return (
    <section
      aria-label="Menu principal"
      className="w-full min-h-[calc(100vh-8.5rem)] bg-surface-container/60 dark:bg-surface py-6 sm:py-10 px-3 sm:px-6 lg:px-8"
    >
      <div className="max-w-5xl mx-auto">
        {/* Cabeçalho limpo de identificação do utilizador */}
        <div className="text-center mb-6 sm:mb-8">
          <h1 className="text-xl sm:text-2xl font-bold text-on-surface tracking-tight">
            {currentUser.name}
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-on-surface-muted capitalize">
            {todayFormatted}
            <span aria-hidden="true" className="mx-1.5 text-on-surface-subtle">
              ·
            </span>
            <span className="normal-case">{roleLabel}</span>
          </p>
        </div>

        {/* Grelha de Mosaicos do Menu */}
        <div className={`grid ${gridColsClass} mx-auto gap-2.5 sm:gap-4 lg:gap-5`}>
          {sectionTiles.map(tile => {
            const Icon = tile.icon;

            return (
              <button
                key={tile.id}
                type="button"
                onClick={tile.onClick}
                aria-label={tile.label}
                className="group flex flex-col items-center justify-center gap-2.5 sm:gap-3.5 min-h-[118px] sm:min-h-[146px] px-2 py-4 sm:p-6 rounded-2xl bg-surface-card border border-line/80 shadow-xs hover:shadow-md hover:border-primary/45 hover:-translate-y-0.5 active:scale-[0.98] transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
              >
                <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl border flex items-center justify-center shrink-0 transition-transform duration-150 group-hover:scale-105 bg-primary/10 dark:bg-primary/15 text-primary border-primary/20 dark:border-primary/25 group-hover:bg-primary/15 dark:group-hover:bg-primary/22">
                  <Icon className="w-6 h-6 sm:w-7 sm:h-7" strokeWidth={1.75} />
                </div>
                <span className="text-xs sm:text-sm font-semibold text-center leading-snug tracking-tight px-0.5 text-on-surface">
                  {tile.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
};
