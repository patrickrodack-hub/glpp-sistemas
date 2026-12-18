import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Lock, ShieldCheck, User, UserPlus, X } from 'lucide-react';
import { loginWithCredentials, registerCustomerAccount } from '../lib/firebase.ts';
import type { DbUser } from '../types.ts';

interface AuthModalProps {
  mode: 'admin' | 'customer';
  tenantId: number;
  companyName: string;
  logoUrl?: string;
  brandPrimary: string;
  onClose: () => void;
  onSuccess: (user: DbUser, targetMode: 'admin' | 'customer') => Promise<void>;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  mode,
  tenantId,
  companyName,
  logoUrl,
  brandPrimary,
  onClose,
  onSuccess,
}) => {
  const formNonce = useMemo(() => Math.random().toString(36).slice(2, 10), []);
  const [tab, setTab] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [autofillLocked, setAutofillLocked] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const usernameInputRef = useRef<HTMLInputElement | null>(null);
  const passwordInputRef = useRef<HTMLInputElement | null>(null);

  const clearCredentialFields = useCallback(() => {
    setUsername('');
    setPassword('');
    setAutofillLocked(true);
    if (usernameInputRef.current) usernameInputRef.current.value = '';
    if (passwordInputRef.current) passwordInputRef.current.value = '';
  }, []);

  // Always start blank whenever the modal opens, mode/tab switches, or page is restored in browser
  useEffect(() => {
    clearCredentialFields();
    const sweepTimer = window.setTimeout(() => {
      if (
        document.activeElement !== usernameInputRef.current &&
        document.activeElement !== passwordInputRef.current
      ) {
        clearCredentialFields();
      }
    }, 120);

    const handlePageShow = () => {
      clearCredentialFields();
    };
    window.addEventListener('pageshow', handlePageShow);

    return () => {
      window.clearTimeout(sweepTimer);
      window.removeEventListener('pageshow', handlePageShow);
    };
  }, [mode, tab, clearCredentialFields]);

  const unlockAutofill = () => {
    if (autofillLocked) setAutofillLocked(false);
  };

  const handleClose = () => {
    clearCredentialFields();
    onClose();
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const { user } = await loginWithCredentials(username, password, tenantId);
      if (mode === 'admin' && user.role === 'cliente') {
        setError('Esta conta possui perfil de Cliente e não tem permissão para o Módulo Administrativo.');
        setSubmitting(false);
        return;
      }
      clearCredentialFields();
      await onSuccess(user, mode);
    } catch (err: any) {
      setError(err.message || 'Usuário ou senha inválidos.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const { user } = await registerCustomerAccount(
        {
          name,
          username,
          password,
          phone,
        },
        tenantId,
      );
      clearCredentialFields();
      await onSuccess(user, 'customer');
    } catch (err: any) {
      setError(err.message || 'Não foi possível concluir o cadastro.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs" onClick={handleClose} />
      <div className="relative z-10 w-full max-w-md rounded-2xl bg-white dark:bg-[#162033] border border-slate-200 dark:border-slate-700/90 shadow-2xl overflow-hidden animate-store-modal">
        {/* Header */}
        <div className="px-6 py-5 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-4 bg-slate-50/80 dark:bg-slate-900/70">
          <div className="flex items-start gap-3">
            {logoUrl ? (
              <div className="w-10 h-10 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-1 flex items-center justify-center shrink-0 overflow-hidden">
                <img src={logoUrl} alt={companyName || 'Logo'} className="max-w-full max-h-full object-contain" />
              </div>
            ) : (
              <div
                className="w-10 h-10 rounded-xl flex items-center justify-center text-white shrink-0 shadow-xs"
                style={{ backgroundColor: brandPrimary || 'var(--theme-accent)' }}
              >
                {mode === 'admin' ? <ShieldCheck className="w-5 h-5" /> : <User className="w-5 h-5" />}
              </div>
            )}
            <div>
              <h2 className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
                {mode === 'admin'
                  ? 'Módulo Administrativo (ERP)'
                  : companyName
                    ? `Acesso do Cliente · ${companyName}`
                    : 'Acesso do Cliente'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {mode === 'admin'
                  ? 'Informe seu usuário e senha corporativos para gerenciar a empresa.'
                  : 'Entre com usuário e senha ou crie sua conta sem precisar de e-mail.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            aria-label="Fechar janela de login"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {mode === 'customer' && (
            <div className="grid grid-cols-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setTab('login');
                  setError('');
                  clearCredentialFields();
                }}
                className={`py-2 text-xs font-semibold rounded-lg cursor-pointer transition-colors ${
                  tab === 'login'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Já tenho conta
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('register');
                  setError('');
                  clearCredentialFields();
                }}
                className={`py-2 text-xs font-semibold rounded-lg cursor-pointer transition-colors ${
                  tab === 'register'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Criar nova conta
              </button>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-red-200 dark:border-rose-800/70 bg-red-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs text-red-700 dark:text-rose-300">
              {error}
            </div>
          )}

          {tab === 'login' || mode === 'admin' ? (
            <form onSubmit={handleLogin} autoComplete="off" className="space-y-4">
              <div>
                <label
                  htmlFor={`auth_u_${formNonce}`}
                  className="block text-xs font-semibold text-zinc-700 mb-1.5"
                >
                  Usuário de acesso
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    ref={usernameInputRef}
                    id={`auth_u_${formNonce}`}
                    name={`auth_u_${formNonce}`}
                    type="text"
                    required
                    autoComplete="off"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    readOnly={autofillLocked}
                    onFocus={unlockAutofill}
                    onPointerDown={unlockAutofill}
                    onKeyDown={unlockAutofill}
                    placeholder=""
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="w-full rounded-xl border border-zinc-300 pl-9 pr-3 py-2.5 text-sm focus:outline-none focus:border-zinc-900"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor={`auth_p_${formNonce}`}
                  className="block text-xs font-semibold text-zinc-700 mb-1.5"
                >
                  Senha
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    ref={passwordInputRef}
                    id={`auth_p_${formNonce}`}
                    name={`auth_p_${formNonce}`}
                    type="password"
                    required
                    autoComplete="new-password"
                    readOnly={autofillLocked}
                    onFocus={unlockAutofill}
                    onPointerDown={unlockAutofill}
                    onKeyDown={unlockAutofill}
                    placeholder=""
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full rounded-xl border border-zinc-300 pl-9 pr-3 py-2.5 text-sm focus:outline-none focus:border-zinc-900"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-xl bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] py-3 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer disabled:opacity-50"
              >
                {submitting
                  ? 'Validando acesso...'
                  : mode === 'admin'
                    ? 'Entrar no Módulo Administrativo'
                    : 'Entrar na Minha Conta'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleRegister} autoComplete="off" className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-zinc-700 mb-1">
                  Nome completo *
                </label>
                <input
                  type="text"
                  required
                  autoComplete="off"
                  placeholder="Seu nome completo"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-xl border border-zinc-300 px-3 py-2.5 text-sm focus:outline-none focus:border-zinc-900"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-700 mb-1">
                  Usuário de login *
                </label>
                <input
                  ref={usernameInputRef}
                  name={`reg_u_${formNonce}`}
                  type="text"
                  required
                  autoComplete="off"
                  readOnly={autofillLocked}
                  onFocus={unlockAutofill}
                  onPointerDown={unlockAutofill}
                  onKeyDown={unlockAutofill}
                  placeholder=""
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full rounded-xl border border-zinc-300 px-3 py-2.5 text-sm focus:outline-none focus:border-zinc-900"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-700 mb-1">
                  Telefone / WhatsApp
                </label>
                <input
                  type="text"
                  autoComplete="off"
                  placeholder="(11) 99999-9999"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full rounded-xl border border-zinc-300 px-3 py-2.5 text-sm focus:outline-none focus:border-zinc-900"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-700 mb-1">
                  Senha *
                </label>
                <input
                  ref={passwordInputRef}
                  name={`reg_p_${formNonce}`}
                  type="password"
                  required
                  minLength={3}
                  autoComplete="new-password"
                  readOnly={autofillLocked}
                  onFocus={unlockAutofill}
                  onPointerDown={unlockAutofill}
                  onKeyDown={unlockAutofill}
                  placeholder=""
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-xl border border-zinc-300 px-3 py-2.5 text-sm focus:outline-none focus:border-zinc-900"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl py-3 text-xs font-semibold text-white hover:opacity-95 transition-opacity cursor-pointer disabled:opacity-50"
                style={{ backgroundColor: brandPrimary }}
              >
                <UserPlus className="w-4 h-4" />
                {submitting ? 'Criando conta...' : 'Criar Conta e Entrar'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
