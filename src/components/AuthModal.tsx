import React, { useState } from 'react';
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
  const [tab, setTab] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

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
      await onSuccess(user, 'customer');
    } catch (err: any) {
      setError(err.message || 'Não foi possível concluir o cadastro.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black/50 backdrop-blur-[2px]" onClick={onClose} />
      <div className="relative z-10 w-full max-w-md rounded-2xl bg-white border border-zinc-200 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-6 py-5 border-b border-zinc-100 flex items-start justify-between gap-4 bg-[#FAF9F7]">
          <div className="flex items-start gap-3">
            {logoUrl ? (
              <div className="w-10 h-10 rounded-xl bg-white border border-zinc-200 p-1 flex items-center justify-center shrink-0 overflow-hidden">
                <img src={logoUrl} alt={companyName || 'Logo'} className="max-w-full max-h-full object-contain" />
              </div>
            ) : (
              <div
                className="w-10 h-10 rounded-xl flex items-center justify-center text-white shrink-0"
                style={{ backgroundColor: mode === 'admin' ? '#111317' : brandPrimary }}
              >
                {mode === 'admin' ? <ShieldCheck className="w-5 h-5" /> : <User className="w-5 h-5" />}
              </div>
            )}
            <div>
              <h2 className="font-display text-lg font-bold text-zinc-900">
                {mode === 'admin'
                  ? 'Módulo Administrativo (ERP)'
                  : companyName
                    ? `Acesso do Cliente · ${companyName}`
                    : 'Acesso do Cliente'}
              </h2>
              <p className="text-xs text-zinc-500 mt-0.5">
                {mode === 'admin'
                  ? 'Informe seu usuário e senha corporativos para gerenciar a empresa.'
                  : 'Entre com usuário e senha ou crie sua conta sem precisar de e-mail.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-800 hover:bg-zinc-200/60 cursor-pointer"
            aria-label="Fechar janela de login"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {mode === 'customer' && (
            <div className="grid grid-cols-2 p-1 rounded-xl bg-zinc-100 border border-zinc-200/80">
              <button
                type="button"
                onClick={() => {
                  setTab('login');
                  setError('');
                }}
                className={`py-2 text-xs font-semibold rounded-lg cursor-pointer transition-colors ${
                  tab === 'login' ? 'bg-white text-zinc-900 shadow-xs' : 'text-zinc-600'
                }`}
              >
                Já tenho conta
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('register');
                  setError('');
                }}
                className={`py-2 text-xs font-semibold rounded-lg cursor-pointer transition-colors ${
                  tab === 'register' ? 'bg-white text-zinc-900 shadow-xs' : 'text-zinc-600'
                }`}
              >
                Criar nova conta
              </button>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
              {error}
            </div>
          )}

          {tab === 'login' || mode === 'admin' ? (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-zinc-700 mb-1.5">
                  Usuário de acesso
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    autoFocus
                    autoComplete="username"
                    placeholder={mode === 'admin' ? 'Ex: ADM ou Patrick Pessoa' : 'Seu nome de usuário'}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="w-full rounded-xl border border-zinc-300 pl-9 pr-3 py-2.5 text-sm focus:outline-none focus:border-zinc-900"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 mb-1.5">
                  Senha
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    required
                    autoComplete="current-password"
                    placeholder="Digite sua senha"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full rounded-xl border border-zinc-300 pl-9 pr-3 py-2.5 text-sm focus:outline-none focus:border-zinc-900"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-xl py-3 text-xs font-semibold text-white hover:opacity-95 transition-opacity cursor-pointer disabled:opacity-50"
                style={{ backgroundColor: mode === 'admin' ? '#111317' : brandPrimary }}
              >
                {submitting
                  ? 'Validando acesso...'
                  : mode === 'admin'
                    ? 'Entrar no Módulo Administrativo'
                    : 'Entrar na Minha Conta'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleRegister} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-zinc-700 mb-1">
                  Nome completo *
                </label>
                <input
                  type="text"
                  required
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
                  type="text"
                  required
                  placeholder="Escolha um nome de usuário"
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
                  type="password"
                  required
                  minLength={3}
                  placeholder="Mínimo de 3 caracteres"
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
