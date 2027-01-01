import React, { useState, useEffect, useRef } from 'react';
import { Collaborator, InAppNotification } from '../types/index.ts';
import { api } from '../services/api.ts';
import {
  ArrowLeft,
  Calendar,
  User,
  LogOut,
  Settings,
  Bell,
  X,
  ShoppingBasket,
  Apple,
  BarChart3,
  CheckCheck,
  Sun,
  Moon,
  Sprout,
  ClipboardList,
  Palmtree,
  Briefcase,
  CalendarClock,
  Nut,
} from 'lucide-react';
import brandIconImg from '../assets/images/fresh_produce_brand_icon_1796066674915.jpg';
import { AppView } from './MainMenuView.tsx';

interface AvailableDate {
  date: string;
  label: string;
  week: string;
}

interface NavbarProps {
  currentUser: Collaborator;
  activeTab: AppView;
  onTabChange: (tab: AppView) => void;
  selectedDate: string;
  onDateChange: (date: string) => void;
  availableDates: AvailableDate[];
  onLogout: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  currentUser,
  activeTab,
  onTabChange,
  selectedDate,
  onDateChange,
  availableDates,
  onLogout,
  theme,
  onToggleTheme,
}) => {
  const isAdmin = currentUser.role === 'ADMIN';
  const isAdmin2 = currentUser.role === 'ADMIN_2';
  const isAnyAdmin = isAdmin || isAdmin2;
  const isGestorStocksPde = currentUser.role === 'GESTOR_STOCKS_PDE';
  const isManagerBell = isAnyAdmin || isGestorStocksPde;
  const canViewTasks = currentUser.role !== 'GESTOR_STOCKS_PDE';

  const [brandImgError, setBrandImgError] = useState(false);

  // Notificações na App (apenas por ler)
  const [notifications, setNotifications] = useState<InAppNotification[]>([]);
  const [toastNotif, setToastNotif] = useState<InAppNotification | null>(null);
  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const [isMarkingAllRead, setIsMarkingAllRead] = useState(false);
  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const hasLoadedNotifsOnceRef = useRef(false);
  const isFetchingNotifsRef = useRef(false);
  const mutatingNotifsRef = useRef(false);
  const lastFetchAtRef = useRef(0);
  const toastTimeoutRef = useRef<number | null>(null);

  const fetchNotifications = async (force = false, signal?: AbortSignal) => {
    if (typeof document !== 'undefined' && document.hidden && !force) return;
    if (isFetchingNotifsRef.current || mutatingNotifsRef.current) return;
    const now = Date.now();
    if (!force && now - lastFetchAtRef.current < 15_000) return;

    isFetchingNotifsRef.current = true;
    try {
      const rawList = await api.getNotifications(signal);
      if (mutatingNotifsRef.current) return;
      const unreadList = rawList.filter(n => !n.read);
      lastFetchAtRef.current = Date.now();
      if (hasLoadedNotifsOnceRef.current) {
        const newlyAdded = unreadList.find(n => !seenNotifIdsRef.current.has(n.id));
        if (newlyAdded) {
          setToastNotif(newlyAdded);
          if (toastTimeoutRef.current !== null) {
            window.clearTimeout(toastTimeoutRef.current);
          }
          toastTimeoutRef.current = window.setTimeout(() => setToastNotif(null), 8000);
        }
      }
      unreadList.forEach(n => seenNotifIdsRef.current.add(n.id));
      hasLoadedNotifsOnceRef.current = true;
      setNotifications(unreadList);
    } catch (err) {
      if (!api.isAbortError(err)) {
        console.warn('Erro ao carregar notificações:', err);
      }
    } finally {
      isFetchingNotifsRef.current = false;
    }
  };

  useEffect(() => {
    seenNotifIdsRef.current = new Set();
    hasLoadedNotifsOnceRef.current = false;
    lastFetchAtRef.current = 0;
    setIsNotifOpen(false);
    const controller = new AbortController();
    fetchNotifications(true, controller.signal);

    const interval = window.setInterval(() => {
      if (!document.hidden) {
        fetchNotifications(false);
      }
    }, 120_000);

    const handleVisibilityChange = () => {
      if (!document.hidden) {
        fetchNotifications(false);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      controller.abort();
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (toastTimeoutRef.current !== null) {
        window.clearTimeout(toastTimeoutRef.current);
      }
    };
  }, [currentUser.id]);

  useEffect(() => {
    fetchNotifications(false);
  }, [activeTab]);

  const unreadNotifications = notifications.filter(n => !n.read);
  const unreadCount = unreadNotifications.length;

  const getTargetTabForNotification = (notif: InAppNotification): 'tarefas' | 'stocks' | 'pde' => {
    if (notif.category === 'STOCK' || notif.stockId) return 'stocks';
    if (notif.category === 'PDE' || notif.pdeId) return 'pde';
    return canViewTasks ? 'tarefas' : 'stocks';
  };

  const handleOpenNotification = async (notif: InAppNotification) => {
    seenNotifIdsRef.current.add(notif.id);
    setNotifications(prev => prev.filter(n => n.id !== notif.id));
    setToastNotif(prev => (prev?.id === notif.id ? null : prev));
    setIsNotifOpen(false);

    onTabChange(getTargetTabForNotification(notif));
    if (notif.date && (isAnyAdmin || availableDates.some(d => d.date === notif.date))) {
      onDateChange(notif.date);
    }

    mutatingNotifsRef.current = true;
    try {
      await api.markNotificationRead(notif.id);
    } catch (err) {
      console.warn('Erro ao marcar notificação como lida:', err);
      mutatingNotifsRef.current = false;
      void fetchNotifications(true);
      return;
    } finally {
      mutatingNotifsRef.current = false;
    }
  };

  const handleMarkAllRead = async () => {
    if (isMarkingAllRead || unreadCount === 0) return;
    setIsMarkingAllRead(true);
    mutatingNotifsRef.current = true;
    const previousNotifications = unreadNotifications;
    previousNotifications.forEach(n => seenNotifIdsRef.current.add(n.id));
    setNotifications([]);
    setToastNotif(null);

    try {
      await api.markAllNotificationsRead();
      lastFetchAtRef.current = Date.now();
    } catch (err) {
      console.warn('Erro ao marcar todas como lidas:', err);
      setNotifications(previousNotifications);
    } finally {
      mutatingNotifsRef.current = false;
      setIsMarkingAllRead(false);
    }
  };

  const handleBellClick = () => {
    setIsNotifOpen(prev => {
      const next = !prev;
      if (next) {
        setToastNotif(null);
        void fetchNotifications(true);
      }
      return next;
    });
  };

  const weeksMap = availableDates.reduce<Record<string, AvailableDate[]>>((acc, item) => {
    if (!acc[item.week]) acc[item.week] = [];
    acc[item.week].push(item);
    return acc;
  }, {});

  const formatShortDate = (label: string, date: string) => {
    const parts = date.split('-');
    const dayMonth = parts.length === 3 ? `${parts[2]}/${parts[1]}` : date;
    const lower = label.toLowerCase();
    let weekday = '';
    if (lower.includes('seg')) weekday = 'Seg';
    else if (lower.includes('ter')) weekday = 'Ter';
    else if (lower.includes('qua')) weekday = 'Qua';
    else if (lower.includes('qui')) weekday = 'Qui';
    else if (lower.includes('sex')) weekday = 'Sex';
    else if (lower.includes('sáb') || lower.includes('sab')) weekday = 'Sáb';
    else if (lower.includes('dom')) weekday = 'Dom';

    return weekday ? `${weekday} ${dayMonth}` : dayMonth;
  };

  const getToastActionLabel = (notif: InAppNotification) => {
    const tab = getTargetTabForNotification(notif);
    if (tab === 'stocks') return 'Ver Stock →';
    if (tab === 'pde') return 'Ver PDE →';
    return 'Ver Tarefa →';
  };

  const sectionMeta: Record<
    Exclude<AppView, 'menu'>,
    { label: string; icon: React.ComponentType<{ className?: string }>; usesDate: boolean }
  > = {
    tarefas: { label: 'Tarefas', icon: ClipboardList, usesDate: true },
    gestor_r: { label: 'Validades', icon: CalendarClock, usesDate: false },
    pastas_fs: { label: 'Pastas Frutos Secos', icon: Nut, usesDate: false },
    stocks: { label: 'Stocks', icon: ShoppingBasket, usesDate: true },
    pde: { label: 'PDE', icon: Apple, usesDate: true },
    ferias: { label: 'Férias', icon: Palmtree, usesDate: false },
    ferias_chf: { label: 'Férias CHF', icon: Briefcase, usesDate: false },
    relatorio: { label: 'Relatórios', icon: BarChart3, usesDate: true },
    admin: { label: 'Definições', icon: Settings, usesDate: true },
  };

  const isMenuView = activeTab === 'menu';
  const activeSection = !isMenuView ? sectionMeta[activeTab] : null;
  const ActiveSectionIcon = activeSection?.icon;
  const showDateSelector = Boolean(activeSection?.usesDate);

  return (
    <>
      <header className="sticky top-0 z-30 bg-surface-card/90 backdrop-blur-xl border-b border-line max-w-full overflow-hidden">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between gap-2 sm:gap-4 h-15">
            {/* Esquerda: Marca no Menu Principal OU Botão Voltar ao Menu + Secção Ativa */}
            {isMenuView ? (
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-surface-container border border-line flex items-center justify-center overflow-hidden shrink-0 shadow-2xs">
                  {!brandImgError ? (
                    <img
                      src={brandIconImg}
                      alt="Frutas e Legumes"
                      referrerPolicy="no-referrer"
                      onError={() => setBrandImgError(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Sprout className="w-5 h-5 text-primary" />
                  )}
                </div>
                <div className="flex flex-col min-w-0 leading-tight">
                  <span className="text-sm sm:text-[15px] font-bold text-on-surface tracking-tight whitespace-nowrap truncate">
                    Frutas e Legumes
                  </span>
                  <span className="hidden sm:block text-[11px] text-on-surface-subtle truncate">
                    Gestão Diária da Secção
                  </span>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => onTabChange('menu')}
                  title="Voltar ao Menu Principal"
                  aria-label="Voltar ao Menu Principal"
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-2.5 sm:px-3 rounded-lg bg-surface-container hover:bg-surface-hover border border-line text-on-surface text-xs sm:text-sm font-semibold transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                >
                  <ArrowLeft className="w-4 h-4 text-primary shrink-0" />
                  <span>Menu</span>
                </button>
                {activeSection && (
                  <div className="flex items-center gap-1.5 min-w-0 pl-1 border-l border-line">
                    {ActiveSectionIcon && (
                      <ActiveSectionIcon className="hidden sm:block w-4 h-4 text-primary shrink-0 ml-1" />
                    )}
                    <span className="text-xs sm:text-sm font-bold text-on-surface tracking-tight truncate pl-1 sm:pl-0">
                      {activeSection.label}
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* Zona de Ações: Data (quando aplicável), Perfil, Tema, Notificações, Sair */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {/* Seletor de Data (visível nas secções diárias) */}
              {showDateSelector && (
                <div className="flex items-center gap-1.5 bg-surface-container border border-line rounded-lg px-2 py-1.5 text-xs text-on-surface focus-within:ring-2 focus-within:ring-primary/40 transition-colors max-w-[116px] sm:max-w-none">
                  <Calendar className="w-3.5 h-3.5 text-primary shrink-0" />
                  <select
                    value={selectedDate}
                    onChange={e => onDateChange(e.target.value)}
                    className="bg-transparent border-none text-on-surface text-[11px] sm:text-xs font-semibold focus:outline-none cursor-pointer pr-0.5 truncate max-w-[80px] sm:max-w-none font-mono tabular-nums"
                    title="Apenas dias das tarefas da semana adicionada"
                  >
                    {Object.keys(weeksMap).length > 0 ? (
                      Object.entries(weeksMap).map(([weekTitle, items]) => (
                        <optgroup key={weekTitle} label={weekTitle} className="font-semibold bg-surface-card text-on-surface">
                          {items.map(item => (
                            <option key={item.date} value={item.date} className="font-medium bg-surface-card text-on-surface">
                              {formatShortDate(item.label, item.date)}
                            </option>
                          ))}
                        </optgroup>
                      ))
                    ) : (
                      <option value={selectedDate} className="bg-surface-card text-on-surface">{selectedDate}</option>
                    )}
                  </select>
                </div>
              )}

              {/* Perfil Ativo */}
              <div className="hidden lg:flex items-center gap-2 pl-2.5 ml-0.5 border-l border-line text-xs">
                <div className="w-7 h-7 rounded-full bg-surface-container border border-line flex items-center justify-center text-primary">
                  <User className="w-3.5 h-3.5" />
                </div>
                <div className="flex flex-col text-left leading-tight">
                  <span className="font-semibold text-on-surface truncate max-w-[132px]">
                    {currentUser.name}
                  </span>
                  <span className="text-[11px] text-on-surface-subtle font-mono tabular-nums">
                    Nº {currentUser.mecanographicNumber}
                    {isAdmin ? ' · Admin' : isAdmin2 ? ' · Admin 2' : isGestorStocksPde ? ' · Gestor' : ''}
                  </span>
                </div>
              </div>

              {/* Alternar Modo Claro / Escuro (apenas na barra superior do menu principal) */}
              {isMenuView && (
                <button
                  type="button"
                  onClick={onToggleTheme}
                  title={theme === 'dark' ? 'Mudar para modo claro' : 'Mudar para modo escuro'}
                  aria-label={theme === 'dark' ? 'Mudar para modo claro' : 'Mudar para modo escuro'}
                  className="p-2 rounded-lg transition-colors cursor-pointer border border-line bg-surface-card text-on-surface-muted hover:text-on-surface hover:bg-surface-container flex items-center justify-center shrink-0"
                >
                  {theme === 'dark' ? (
                    <Sun className="w-4 h-4 text-primary" />
                  ) : (
                    <Moon className="w-4 h-4" />
                  )}
                </button>
              )}

              {/* Notificações */}
              <button
                type="button"
                onClick={handleBellClick}
                title={
                  isManagerBell
                    ? unreadCount > 0
                      ? `${unreadCount} nova(s) entrada(s) de Stocks / PDE`
                      : 'Notificações de Stocks e PDE'
                    : unreadCount > 0
                    ? `${unreadCount} nova(s) tarefa(s) atribuída(s) - clique para abrir`
                    : 'Notificações de tarefas'
                }
                aria-label="Notificações"
                className={`relative p-2 rounded-lg transition-colors cursor-pointer border flex items-center justify-center shrink-0 ${
                  isNotifOpen
                    ? 'bg-surface-container border-primary text-primary'
                    : 'bg-surface-card border-line text-on-surface-muted hover:text-on-surface hover:bg-surface-container'
                }`}
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 bg-danger text-on-danger font-bold text-[10px] min-w-[16px] h-4 px-1 rounded-full flex items-center justify-center border border-surface-card font-mono tabular-nums">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>

              {/* Sair (apenas na barra superior do menu principal) */}
              {isMenuView && (
                <button
                  type="button"
                  onClick={onLogout}
                  title="Terminar sessão"
                  aria-label="Terminar sessão"
                  className="flex items-center gap-1.5 px-2.5 py-2 text-xs font-semibold text-on-surface-muted hover:text-danger-ink hover:bg-danger-tint border border-line hover:border-danger-border rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden sm:inline">Sair</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Painel de Notificações por Ler */}
      {isNotifOpen && (
        <>
          <div
            className="fixed inset-0 z-40 bg-black/35"
            onClick={() => setIsNotifOpen(false)}
          />
          <div className="fixed top-14 left-2 right-2 sm:left-auto sm:right-6 sm:w-96 z-50 bg-surface-card border border-line rounded-xl shadow-lg overflow-hidden flex flex-col max-h-[75vh]">
            <div className="px-4 py-3 bg-surface-container border-b border-line flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Bell className="w-4 h-4 text-primary shrink-0" />
                <span className="text-xs font-bold text-on-surface truncate">
                  {isManagerBell ? 'Notificações · Stocks e PDE' : 'Notificações · Tarefas'}
                </span>
                {unreadCount > 0 && (
                  <span className="text-[11px] font-mono tabular-nums font-bold text-danger-ink">
                    ({unreadCount})
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={handleMarkAllRead}
                    disabled={isMarkingAllRead}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold text-primary hover:bg-surface-card transition-colors cursor-pointer disabled:opacity-50"
                    title="Marcar todas as notificações como lidas"
                  >
                    <CheckCheck className="w-3.5 h-3.5" />
                    <span>{isMarkingAllRead ? 'A limpar...' : 'Ler todas'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsNotifOpen(false)}
                  className="p-1 text-on-surface-muted hover:text-on-surface rounded-lg cursor-pointer"
                  title="Fechar painel"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="overflow-y-auto divide-y divide-line-subtle">
              {unreadNotifications.length === 0 ? (
                <div className="p-6 text-center text-xs text-on-surface-muted">
                  Sem notificações por ler.
                </div>
              ) : (
                unreadNotifications.slice(0, 50).map(n => {
                  const isStock = n.category === 'STOCK' || Boolean(n.stockId);
                  const isPde = n.category === 'PDE' || Boolean(n.pdeId);
                  return (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => handleOpenNotification(n)}
                      className="w-full text-left p-3.5 transition-colors hover:bg-surface-container bg-surface-container/45 cursor-pointer flex items-start gap-3"
                    >
                      <div
                        className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border ${
                          isPde
                            ? 'bg-danger-tint border-danger-border text-danger-ink'
                            : 'bg-surface-container border-line text-primary'
                        }`}
                      >
                        {isStock ? (
                          <ShoppingBasket className="w-4 h-4" />
                        ) : isPde ? (
                          <Apple className="w-4 h-4" />
                        ) : (
                          <ClipboardList className="w-4 h-4" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2 text-[11px] text-on-surface-subtle">
                          <span className={`font-semibold ${isPde ? 'text-danger-ink' : 'text-primary'}`}>
                            {isStock ? 'Stocks' : isPde ? 'PDE' : 'Tarefa'}
                          </span>
                          <span className="font-mono tabular-nums">{n.date}</span>
                        </div>
                        <div className="text-xs font-semibold text-on-surface mt-0.5 truncate">
                          {n.title}
                        </div>
                        <p className="text-[11px] text-on-surface-muted mt-0.5 leading-snug line-clamp-2">
                          {n.message}
                        </p>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </>
      )}

      {/* Toast Flutuante de Nova Notificação */}
      {toastNotif && (
        <div className="fixed top-18 left-3 right-3 sm:left-auto sm:right-4 sm:max-w-md bg-surface-card border border-primary shadow-lg rounded-xl p-4 z-50 flex items-start gap-3 animate-in fade-in slide-in-from-top-4 duration-200">
          <div className="w-8 h-8 rounded-lg bg-surface-container border border-line flex items-center justify-center shrink-0 text-primary">
            <Bell className="w-4 h-4" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-bold text-on-surface truncate">
                {toastNotif.title}
              </h4>
              <button
                type="button"
                onClick={() => setToastNotif(null)}
                className="text-on-surface-subtle hover:text-on-surface p-0.5 cursor-pointer"
                title="Fechar alerta"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className="text-xs text-on-surface-muted mt-1 leading-snug">
              {toastNotif.message}
            </p>
            <div className="mt-2.5 flex items-center justify-between text-[11px]">
              <span className="text-on-surface-subtle font-mono tabular-nums">{toastNotif.date}</span>
              <button
                type="button"
                onClick={() => handleOpenNotification(toastNotif)}
                className="font-semibold text-primary hover:underline cursor-pointer"
              >
                {getToastActionLabel(toastNotif)}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
