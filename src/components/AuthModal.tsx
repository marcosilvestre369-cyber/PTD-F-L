import React, { useState } from 'react';
import { api } from '../services/api.ts';
import { Collaborator } from '../types/index.ts';
import { AlertCircle, ArrowRight, User, Sun, Moon, Sprout } from 'lucide-react';
import heroProduceImg from '../assets/images/fresh_produce_login_hero_1796066675431.jpg';
import brandIconImg from '../assets/images/fresh_produce_brand_icon_1796066674915.jpg';

interface AuthModalProps {
  onSuccess: (
    user: Collaborator,
    availableDates?: { date: string; label: string; week: string }[]
  ) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({ onSuccess, theme, onToggleTheme }) => {
  const [mecanographicNumber, setMecanographicNumber] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [heroImgError, setHeroImgError] = useState(false);
  const [iconImgError, setIconImgError] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmed = mecanographicNumber.trim();
    if (!trimmed) {
      setError('Por favor, introduza o seu número mecanográfico.');
      return;
    }

    setIsLoading(true);
    try {
      const res = await api.login(trimmed);
      if (res.user) {
        onSuccess(res.user, res.availableDates);
      }
    } catch (err: any) {
      setError(err.message || 'Número mecanográfico não reconhecido na secção.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-surface flex items-center justify-center px-4 pt-16 pb-6 sm:p-6 sm:pt-16 md:p-6 relative">
      {/* Alternar Modo Claro / Escuro */}
      <button
        type="button"
        onClick={onToggleTheme}
        title={theme === 'dark' ? 'Mudar para modo claro' : 'Mudar para modo escuro'}
        aria-label={theme === 'dark' ? 'Mudar para modo claro' : 'Mudar para modo escuro'}
        className="fixed top-3 right-3 sm:top-4 sm:right-4 z-50 p-2.5 rounded-lg bg-surface-card/95 backdrop-blur-xs border border-line shadow-sm text-on-surface-muted hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer"
      >
        {theme === 'dark' ? <Sun className="w-4 h-4 text-primary" /> : <Moon className="w-4 h-4" />}
      </button>

      <div className="bg-surface-card rounded-2xl border border-line max-w-4xl w-full overflow-hidden grid grid-cols-1 md:grid-cols-12 items-stretch shadow-sm">
        {/* Painel Visual Temático — Secção Frutas e Legumes */}
        <div className="md:col-span-6 relative min-h-[210px] md:min-h-[460px] bg-hero-bg overflow-hidden flex flex-col justify-between p-6">
          {!heroImgError ? (
            <img
              src={heroProduceImg}
              alt="Secção de Frutas e Legumes frescos"
              referrerPolicy="no-referrer"
              decoding="async"
              onError={() => setHeroImgError(true)}
              className="absolute inset-0 w-full h-full object-cover"
            />
          ) : null}
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-[#112613]/90 via-[#163619]/45 to-[#163619]/25"
          />

          <div className="relative z-10 flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-white/95 border border-white/40 flex items-center justify-center overflow-hidden shrink-0">
              {!iconImgError ? (
                <img
                  src={brandIconImg}
                  alt="Emblema Frutas e Legumes"
                  referrerPolicy="no-referrer"
                  onError={() => setIconImgError(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <Sprout className="w-5 h-5 text-[#2F8F3A]" />
              )}
            </div>
            <span className="text-sm font-semibold text-white tracking-tight">
              Frutas e Legumes
            </span>
          </div>

          <div className="relative z-10 space-y-1.5 mt-12 md:mt-0">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white [text-wrap:balance]">
              Gestão Diária da Secção
            </h1>
            <p className="text-xs sm:text-sm text-white/85 leading-relaxed max-w-sm">
              Controlo diário de tarefas, horários de refeição, stocks de frescos e pedidos de qualidade.
            </p>
          </div>
        </div>

        {/* Painel de Identificação */}
        <div className="md:col-span-6 p-6 sm:p-10 flex flex-col justify-between bg-surface-card">
          <div className="space-y-6 my-auto">
            <div>
              <h2 className="text-lg font-bold text-on-surface tracking-tight">
                Identificação de Colaborador
              </h2>
              <p className="text-xs sm:text-sm text-on-surface-muted mt-1">
                Introduza o seu número mecanográfico para aceder à secção.
              </p>
            </div>

            {error && (
              <div className="p-3.5 bg-danger-tint border border-danger-border rounded-xl flex items-start gap-2.5 text-xs text-danger-ink">
                <AlertCircle className="w-4 h-4 text-danger shrink-0 mt-0.5" />
                <div className="flex-1 font-medium">{error}</div>
              </div>
            )}

            <form onSubmit={handleLogin} className="space-y-5">
              <div>
                <label
                  htmlFor="mecanographicNumber"
                  className="block text-xs font-semibold text-on-surface mb-1.5"
                >
                  Número mecanográfico
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-on-surface-subtle">
                    <User className="w-4 h-4" />
                  </div>
                  <input
                    id="mecanographicNumber"
                    type="text"
                    inputMode="numeric"
                    required
                    autoFocus
                    value={mecanographicNumber}
                    onChange={e => setMecanographicNumber(e.target.value)}
                    className="w-full pl-10 pr-4 py-3 bg-surface-container border border-line rounded-xl text-base text-on-surface placeholder:text-on-surface-subtle focus:bg-surface-card focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary font-mono tabular-nums transition-colors font-semibold"
                  />
                </div>
                <p className="text-xs text-on-surface-subtle mt-1.5">
                  Identificador individual atribuído na lista de colaboradores.
                </p>
              </div>

              <button
                type="submit"
                disabled={isLoading || !mecanographicNumber.trim()}
                className="w-full flex items-center justify-center gap-2 py-3 px-4 bg-primary hover:bg-primary-hover disabled:bg-surface-container disabled:text-on-surface-subtle disabled:cursor-not-allowed text-on-primary font-semibold text-sm rounded-xl transition-colors cursor-pointer"
              >
                <span>{isLoading ? 'A verificar...' : 'Entrar na Secção'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          </div>

          <p className="text-[11px] text-on-surface-subtle pt-6 mt-6 border-t border-line-subtle">
            Em caso de dúvida no número mecanográfico, contacte a chefia ou a administração.
          </p>
        </div>
      </div>
    </div>
  );
};
