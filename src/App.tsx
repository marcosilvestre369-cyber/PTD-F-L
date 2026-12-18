/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback, useRef, lazy, Suspense } from 'react';
import {
  Collaborator,
  CollaboratorSalesPopupData,
  VacationPopupResponse,
} from './types/index.ts';
import { api } from './services/api.ts';
import { getTodayDateString } from './utils/date.ts';
import { Navbar } from './components/Navbar.tsx';
import { AuthModal } from './components/AuthModal.tsx';
import { MainMenuView, AppView } from './components/MainMenuView.tsx';
import { Leaf } from 'lucide-react';

// Code-splitting: carregar vistas e bibliotecas pesadas (PDF/Excel) apenas quando acedidas a partir do Menu
const TasksView = lazy(() =>
  import('./components/TasksView.tsx').then(m => ({ default: m.TasksView }))
);
const StocksView = lazy(() =>
  import('./components/StocksView.tsx').then(m => ({ default: m.StocksView }))
);
const PdeView = lazy(() =>
  import('./components/PdeView.tsx').then(m => ({ default: m.PdeView }))
);
const DailyReportView = lazy(() =>
  import('./components/DailyReportView.tsx').then(m => ({ default: m.DailyReportView }))
);
const AdminView = lazy(() =>
  import('./components/AdminView.tsx').then(m => ({ default: m.AdminView }))
);
const SalesView = lazy(() =>
  import('./components/SalesView.tsx').then(m => ({ default: m.SalesView }))
);
const VacationsView = lazy(() =>
  import('./components/VacationsView.tsx').then(m => ({ default: m.VacationsView }))
);
const ChfVacationsView = lazy(() =>
  import('./components/ChfVacationsView.tsx').then(m => ({ default: m.ChfVacationsView }))
);
const SalesPopupModal = lazy(() =>
  import('./components/SalesPopupModal.tsx').then(m => ({ default: m.SalesPopupModal }))
);
const VacationBookingModal = lazy(() =>
  import('./components/VacationBookingModal.tsx').then(m => ({ default: m.VacationBookingModal }))
);

const TabLoadingFallback = () => (
  <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 flex items-center justify-center text-sm text-on-surface-muted gap-2.5">
    <div className="w-4 h-4 rounded-full border-2 border-line border-t-primary animate-spin" />
    <span>A carregar vista...</span>
  </div>
);

interface AvailableDate {
  date: string;
  label: string;
  week: string;
}

export default function App() {
  const [currentUser, setCurrentUser] = useState<Collaborator | null>(null);
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [activeTab, setActiveTab] = useState<AppView>('menu');
  const [availableDates, setAvailableDates] = useState<AvailableDate[]>([]);
  const [selectedDate, setSelectedDate] = useState<string>(getTodayDateString());
  const [salesPopupData, setSalesPopupData] = useState<CollaboratorSalesPopupData | null>(null);
  const [isClosingSalesPopup, setIsClosingSalesPopup] = useState(false);
  const [vacationPopup, setVacationPopup] = useState<VacationPopupResponse | null>(null);
  const [isClosingVacationPopup, setIsClosingVacationPopup] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof document !== 'undefined' && document.documentElement.classList.contains('dark')) {
      return 'dark';
    }
    return 'light';
  });

  const handleToggleTheme = () => {
    setTheme(prev => {
      const next = prev === 'dark' ? 'light' : 'dark';
      document.documentElement.classList.toggle('dark', next === 'dark');
      document.documentElement.classList.toggle('light', next === 'light');
      try {
        localStorage.setItem('fl_theme', next);
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  useEffect(() => {
    checkSession();
  }, []);

  const lastSalesPopupCheckRef = useRef(0);
  const lastVacationPopupCheckRef = useRef(0);

  const applyAvailableDates = useCallback(
    (dates: AvailableDate[], preferredDate?: string, preserveCurrent = false) => {
      const today = getTodayDateString();
      const finalDates = [...dates];

      if (!finalDates.some(d => d.date === today)) {
        const weekdayNames = [
          'Domingo',
          'Segunda-feira',
          'Terça-feira',
          'Quarta-feira',
          'Quinta-feira',
          'Sexta-feira',
          'Sábado',
        ];
        const [year, month, day] = today.split('-').map(Number);
        const d = new Date(year, month - 1, day);
        const dayOfWeek = weekdayNames[d.getDay()];
        const label = `${dayOfWeek}, ${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')} (Hoje)`;
        finalDates.unshift({ date: today, label, week: 'Hoje' });
      }
      setAvailableDates(finalDates);

      if (preferredDate && finalDates.some(d => d.date === preferredDate)) {
        setSelectedDate(preferredDate);
        return;
      }

      if (preserveCurrent) {
        setSelectedDate(prev => (finalDates.some(d => d.date === prev) ? prev : today));
        return;
      }

      if (finalDates.some(d => d.date === today)) {
        setSelectedDate(today);
      } else if (finalDates.length > 0) {
        setSelectedDate(finalDates[0].date);
      }
    },
    []
  );

  const loadDates = useCallback(
    async (preferredDate?: string, preserveCurrent = false) => {
      try {
        const dates = await api.getAvailableDates();
        applyAvailableDates(dates, preferredDate, preserveCurrent);
      } catch (err) {
        console.error('Erro ao carregar datas:', err);
      }
    },
    [applyAvailableDates]
  );

  const checkSession = async () => {
    setIsCheckingAuth(true);
    try {
      if (api.getToken()) {
        const res = await api.getMe();
        setCurrentUser(res.user);
        setActiveTab('menu');
        if (Array.isArray(res.availableDates)) {
          applyAvailableDates(res.availableDates);
        } else {
          setSelectedDate(getTodayDateString());
          void loadDates();
        }
      }
    } catch (err) {
      api.clearToken();
      setCurrentUser(null);
    } finally {
      setIsCheckingAuth(false);
    }
  };

  const handleLoginSuccess = (user: Collaborator, initialDates?: AvailableDate[]) => {
    setCurrentUser(user);
    setActiveTab('menu');
    if (Array.isArray(initialDates)) {
      applyAvailableDates(initialDates);
    } else {
      setSelectedDate(getTodayDateString());
      void loadDates();
    }
  };

  const handleLogout = async () => {
    await api.logout();
    setCurrentUser(null);
    setSalesPopupData(null);
    setVacationPopup(null);
    setActiveTab('menu');
  };

  const checkCollaboratorSalesPopup = useCallback(
    async (signal?: AbortSignal, force = false) => {
      if (!currentUser || currentUser.role !== 'COLABORADOR') return;
      const now = Date.now();
      if (!force && now - lastSalesPopupCheckRef.current < 120_000) return;
      lastSalesPopupCheckRef.current = now;
      try {
        const res = await api.getSalesPopup(false, signal);
        if (res.shouldShow && res.popup) {
          setSalesPopupData(prev => {
            if (
              prev &&
              prev.saleDate === res.popup!.saleDate &&
              prev.saleUpdatedAt === res.popup!.saleUpdatedAt
            ) {
              return prev;
            }
            return res.popup;
          });
        }
      } catch (err) {
        if (!api.isAbortError(err)) {
          console.warn('Erro ao verificar pop-up diário de vendas:', err);
        }
      }
    },
    [currentUser]
  );

  useEffect(() => {
    if (!currentUser || currentUser.role !== 'COLABORADOR') {
      setSalesPopupData(null);
      return;
    }

    const controller = new AbortController();
    lastSalesPopupCheckRef.current = 0;
    void checkCollaboratorSalesPopup(controller.signal, true);

    const interval = window.setInterval(() => {
      if (!document.hidden) {
        void checkCollaboratorSalesPopup(undefined, false);
      }
    }, 300_000);

    const handleVisibilityChange = () => {
      if (!document.hidden) {
        void checkCollaboratorSalesPopup(undefined, false);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      controller.abort();
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [currentUser, checkCollaboratorSalesPopup]);

  const handleCloseSalesPopup = async () => {
    if (!salesPopupData || isClosingSalesPopup) return;
    setIsClosingSalesPopup(true);
    try {
      await api.acknowledgeSalesPopup(salesPopupData.saleDate, salesPopupData.saleUpdatedAt);
    } catch (err) {
      console.warn('Erro ao registar fecho do pop-up de vendas:', err);
    } finally {
      setSalesPopupData(null);
      setIsClosingSalesPopup(false);
    }
  };

  const checkCollaboratorVacationPopup = useCallback(
    async (signal?: AbortSignal, force = false) => {
      if (!currentUser || currentUser.role === 'GESTOR_STOCKS_PDE' || currentUser.role === 'ADMIN') {
        return;
      }
      const now = Date.now();
      if (!force && now - lastVacationPopupCheckRef.current < 120_000) return;
      lastVacationPopupCheckRef.current = now;
      try {
        const res = await api.getVacationPopup(undefined, signal);
        if (res.shouldShow && res.phase && res.collaborator && res.overview) {
          setVacationPopup(res);
        } else {
          setVacationPopup(null);
        }
      } catch (err) {
        if (!api.isAbortError(err)) {
          console.warn('Erro ao verificar pop-up diário de férias:', err);
        }
      }
    },
    [currentUser]
  );

  useEffect(() => {
    if (!currentUser || currentUser.role === 'GESTOR_STOCKS_PDE' || currentUser.role === 'ADMIN') {
      setVacationPopup(null);
      return;
    }

    const controller = new AbortController();
    lastVacationPopupCheckRef.current = 0;
    void checkCollaboratorVacationPopup(controller.signal, true);

    const handleVisibilityChange = () => {
      if (!document.hidden) {
        void checkCollaboratorVacationPopup(undefined, false);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      controller.abort();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [currentUser, checkCollaboratorVacationPopup]);

  const handleCloseVacationPopup = async () => {
    if (!vacationPopup?.phase || isClosingVacationPopup) return;
    setIsClosingVacationPopup(true);
    try {
      await api.acknowledgeVacationPopup(vacationPopup.phase.phase);
    } catch (err) {
      console.warn('Erro ao registar fecho do pop-up de férias:', err);
    } finally {
      setVacationPopup(null);
      setIsClosingVacationPopup(false);
    }
  };

  const handleTabChange = (tab: AppView) => {
    if (tab === 'menu') {
      setActiveTab('menu');
      return;
    }
    // Gestor de Stocks & PDE só tem acesso a stocks e pde
    if (currentUser?.role === 'GESTOR_STOCKS_PDE') {
      if (tab !== 'stocks' && tab !== 'pde') {
        return;
      }
    } else if (tab === 'admin' && currentUser?.role !== 'ADMIN') {
      // Apenas Administrador principal pode aceder à secção de administração
      return;
    } else if (tab === 'ferias_chf' && currentUser?.role !== 'ADMIN_2') {
      // Apenas Administrador 2 pode aceder à secção Férias CHF
      return;
    } else if (
      tab === 'relatorio' &&
      currentUser?.role !== 'ADMIN' &&
      currentUser?.role !== 'ADMIN_2'
    ) {
      // Apenas Administrador e Administrador 2 podem aceder a relatórios
      return;
    }
    setActiveTab(tab);
  };

  // Redirecionamento automático de segurança por papel de utilizador
  useEffect(() => {
    if (activeTab === 'menu') return;
    if (currentUser?.role === 'GESTOR_STOCKS_PDE') {
      if (activeTab !== 'stocks' && activeTab !== 'pde') {
        setActiveTab('menu');
      }
    } else if (activeTab === 'admin' && currentUser?.role !== 'ADMIN') {
      setActiveTab('menu');
    } else if (activeTab === 'ferias_chf' && currentUser?.role !== 'ADMIN_2') {
      setActiveTab('menu');
    } else if (
      activeTab === 'relatorio' &&
      currentUser?.role !== 'ADMIN' &&
      currentUser?.role !== 'ADMIN_2'
    ) {
      setActiveTab('menu');
    }
  }, [currentUser, activeTab]);

  if (isCheckingAuth) {
    return (
      <div className="min-h-screen bg-surface flex items-center justify-center text-on-surface-muted text-sm font-medium">
        <div className="flex items-center gap-2.5">
          <div className="w-4 h-4 rounded-full border-2 border-line border-t-primary animate-spin" />
          <span>A carregar sistema da secção...</span>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return <AuthModal onSuccess={handleLoginSuccess} />;
  }

  return (
    <div className="min-h-screen bg-transparent flex flex-col text-on-surface font-sans max-w-full overflow-x-hidden">
      {/* Barra de Navegação Superior */}
      <Navbar
        currentUser={currentUser}
        activeTab={activeTab}
        onTabChange={handleTabChange}
        selectedDate={selectedDate}
        onDateChange={setSelectedDate}
        availableDates={availableDates}
        onLogout={handleLogout}
        theme={theme}
        onToggleTheme={handleToggleTheme}
      />

      {/* Conteúdo Principal — Menu ou Secção Selecionada */}
      <main
        className={`flex-1 w-full max-w-full overflow-x-hidden ${
          activeTab === 'menu' ? 'pb-0' : 'pb-12'
        }`}
      >
        {activeTab === 'menu' ? (
          <MainMenuView
            currentUser={currentUser}
            onSelectView={handleTabChange}
          />
        ) : (
          <Suspense fallback={<TabLoadingFallback />}>
            {activeTab === 'tarefas' && currentUser.role !== 'GESTOR_STOCKS_PDE' && (
              <TasksView currentUser={currentUser} selectedDate={selectedDate} />
            )}

            {activeTab === 'stocks' && (
              <StocksView currentUser={currentUser} selectedDate={selectedDate} />
            )}

            {activeTab === 'pde' && (
              <PdeView currentUser={currentUser} selectedDate={selectedDate} />
            )}

            {activeTab === 'relatorio' && (currentUser.role === 'ADMIN' || currentUser.role === 'ADMIN_2') && (
              <DailyReportView currentUser={currentUser} selectedDate={selectedDate} />
            )}

            {activeTab === 'vendas' && currentUser.role !== 'GESTOR_STOCKS_PDE' && (
              <SalesView currentUser={currentUser} />
            )}

            {activeTab === 'ferias' && currentUser.role !== 'GESTOR_STOCKS_PDE' && (
              <VacationsView currentUser={currentUser} />
            )}

            {activeTab === 'ferias_chf' && currentUser.role === 'ADMIN_2' && (
              <ChfVacationsView currentUser={currentUser} />
            )}

            {activeTab === 'admin' && currentUser.role === 'ADMIN' && (
              <AdminView
                currentUser={currentUser}
                selectedDate={selectedDate}
                onWeekAdded={preferredDate => loadDates(preferredDate, true)}
              />
            )}
          </Suspense>
        )}
      </main>

      {/* Pop-up Diário Obrigatório de Vendas (Colaboradores) */}
      {currentUser.role === 'COLABORADOR' && salesPopupData && (
        <Suspense fallback={null}>
          <SalesPopupModal
            data={salesPopupData}
            onClose={handleCloseSalesPopup}
            isClosing={isClosingSalesPopup}
          />
        </Suspense>
      )}

      {/* Pop-up Diário de Marcação de Férias 2027 (Fases 1, 2 e 3 — Colaboradores Efetivos) */}
      {!salesPopupData &&
        vacationPopup?.shouldShow &&
        vacationPopup.phase &&
        vacationPopup.collaborator &&
        vacationPopup.overview && (
          <Suspense fallback={null}>
            <VacationBookingModal
              overview={vacationPopup.overview}
              phase={vacationPopup.phase}
              collaborator={vacationPopup.collaborator}
              onBooked={() => {
                setVacationPopup(null);
              }}
              onClose={handleCloseVacationPopup}
              isClosing={isClosingVacationPopup}
            />
          </Suspense>
        )}

      {/* Rodapé Operacional */}
      <footer className="border-t border-line bg-surface-card py-4">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between text-xs text-on-surface-muted gap-2">
          <div className="flex items-center gap-1.5">
            <Leaf className="w-3.5 h-3.5 text-primary shrink-0" />
            <span className="font-semibold text-on-surface">Frutas e Legumes</span>
            <span aria-hidden="true" className="text-on-surface-subtle">·</span>
            <span>Gestão Diária da Secção</span>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap justify-center">
            <span>
              <strong className="font-semibold text-on-surface">{currentUser.name}</strong>{' '}
              <span className="font-mono tabular-nums text-on-surface-subtle">({currentUser.mecanographicNumber})</span>
            </span>
            {currentUser.role !== 'COLABORADOR' && (
              <>
                <span aria-hidden="true" className="text-on-surface-subtle">·</span>
                <span className="font-medium text-primary">
                  {currentUser.role === 'ADMIN'
                    ? 'Administrador'
                    : currentUser.role === 'ADMIN_2'
                    ? 'Administrador 2'
                    : 'Gestor Stocks & PDE'}
                </span>
              </>
            )}
            <span aria-hidden="true" className="text-on-surface-subtle">·</span>
            <span className="text-on-surface-subtle">Europe/Lisbon</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
