import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Cloud,
  CloudUpload,
  Database,
  Download,
  HardDrive,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { formatDate } from '../../lib/format.ts';
import type { Company } from '../../types.ts';
import { TableActionMenu } from './TableActionMenu.tsx';

interface CloudSnapshot {
  id: string;
  name: string;
  createdAt: string;
  sizeKb: number;
  recordCount: number;
  type: 'manual' | 'automatic' | 'cloud';
  hasFullPayload?: boolean;
}

type PendingConfirmAction =
  | { kind: 'physical'; fileName: string; payload: any }
  | { kind: 'cloud'; snapshot: CloudSnapshot };

export const BackupModule: React.FC<{ company: Company | null; tenantId: number }> = ({
  tenantId,
}) => {
  const [snapshots, setSnapshots] = useState<CloudSnapshot[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [stats, setStats] = useState<any>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmAction | null>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/backup/snapshots', {
        headers: { 'x-tenant-id': String(tenantId) },
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setSnapshots(data.snapshots || []);
        setStats(data.stats || null);
      }
    } catch {
      // silent
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [tenantId]);

  const formatRestoredSummary = (r?: Record<string, any>) => {
    if (!r || typeof r !== 'object') return '';
    const parts: string[] = [];
    if (r.products) parts.push(`${r.products} prod.`);
    if (r.customers) parts.push(`${r.customers} clientes`);
    if (r.orders) parts.push(`${r.orders} pedidos`);
    if (r.quotes) parts.push(`${r.quotes} orçam.`);
    if (r.rawMaterials) parts.push(`${r.rawMaterials} insumos`);
    if (r.suppliers) parts.push(`${r.suppliers} fornec.`);
    if (r.financialTransactions) parts.push(`${r.financialTransactions} lanç. financ.`);
    if (r.productionOrders) parts.push(`${r.productionOrders} OPs`);
    return parts.length > 0 ? `(${parts.join(', ')})` : '(dados da empresa sincronizados)';
  };

  const handleDownloadPhysicalBackup = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await authFetch('/api/backup/export', {
        headers: { 'x-tenant-id': String(tenantId) },
      });
      if (!res.ok) throw new Error('Falha ao gerar arquivo de backup.');
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const dateStr = new Date().toISOString().slice(0, 10);
      a.download = `grafikaos-backup-tenant-${tenantId}-${dateStr}.json`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      a.remove();
      setMsg({ type: 'ok', text: 'Backup físico (JSON) gerado e baixado com sucesso!' });
    } catch (err: any) {
      setMsg({ type: 'err', text: err.message || 'Erro ao exportar backup físico.' });
    } finally {
      setBusy(false);
    }
  };

  const handleSelectPhysicalBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setMsg(null);
    try {
      const text = await file.text();
      const backupJson = JSON.parse(text);
      setPendingConfirm({ kind: 'physical', fileName: file.name, payload: backupJson });
    } catch {
      setMsg({ type: 'err', text: 'Arquivo de backup inválido ou corrompido (esperado JSON).' });
    } finally {
      e.target.value = '';
    }
  };

  const executeConfirmedRestore = async () => {
    if (!pendingConfirm) return;
    const action = pendingConfirm;
    setPendingConfirm(null);
    setBusy(true);
    setMsg(null);
    try {
      if (action.kind === 'physical') {
        const res = await authFetch('/api/backup/import', {
          method: 'POST',
          headers: { 'x-tenant-id': String(tenantId) },
          body: JSON.stringify(action.payload),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error || 'Falha ao restaurar dados do backup.');
        const restoredSummary = formatRestoredSummary(json.restored);
        setMsg({
          type: 'ok',
          text: `Backup completo restaurado com sucesso! ${restoredSummary} Recarregando...`,
        });
        await loadData();
        window.setTimeout(() => window.location.reload(), 1800);
      } else {
        const res = await authFetch(`/api/backup/snapshots/${action.snapshot.id}/restore`, {
          method: 'POST',
          headers: { 'x-tenant-id': String(tenantId) },
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error || 'Erro ao restaurar snapshot.');
        const restoredSummary = formatRestoredSummary(json.restored);
        setMsg({
          type: 'ok',
          text: `Snapshot na nuvem restaurado integralmente! ${restoredSummary} Recarregando...`,
        });
        window.setTimeout(() => window.location.reload(), 1800);
      }
    } catch (err: any) {
      setMsg({ type: 'err', text: err.message || 'Erro durante a restauração do backup.' });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateCloudSnapshot = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await authFetch('/api/backup/snapshots', {
        method: 'POST',
        headers: { 'x-tenant-id': String(tenantId) },
        body: JSON.stringify({ type: 'cloud' }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Erro ao criar snapshot na nuvem.');
      setMsg({
        type: 'ok',
        text: `Snapshot completo salvo na nuvem (${json.recordCount ?? 0} registros · ${json.sizeKb ?? 1} KB)!`,
      });
      await loadData();
    } catch (err: any) {
      setMsg({ type: 'err', text: err.message || 'Erro ao criar snapshot.' });
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadCloudSnapshot = async (snapshot: CloudSnapshot) => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await authFetch(`/api/backup/snapshots/${snapshot.id}/download`, {
        headers: { 'x-tenant-id': String(tenantId) },
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || 'Falha ao baixar snapshot.');
      }
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `snapshot-${snapshot.id}-tenant-${tenantId}.json`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      a.remove();
      setMsg({ type: 'ok', text: `Snapshot "${snapshot.name}" baixado (.json) com sucesso!` });
    } catch (err: any) {
      setMsg({ type: 'err', text: err.message || 'Erro ao baixar snapshot da nuvem.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Backup & Recuperação de Dados
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Gerencie cópias de segurança físicas (arquivo JSON para o seu computador) e na nuvem (snapshots completos do banco isolado).
          </p>
        </div>
        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-200/90 dark:border-slate-700 bg-white/85 dark:bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700 shadow-xs transition-colors cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Atualizar Status
        </button>
      </div>

      {msg && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs font-medium ${
            msg.type === 'ok'
              ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200'
              : 'border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-200'
          }`}
        >
          {msg.text}
        </div>
      )}

      {/* Estatísticas do Banco & Tenant */}
      {stats && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div className="rounded-2xl erp-glass-card p-4">
            <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">Produtos & Kits</p>
            <p className="text-xl font-bold text-slate-900 dark:text-white mt-1 font-mono-num">{stats.productsCount ?? 0}</p>
          </div>
          <div className="rounded-2xl erp-glass-card p-4">
            <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">Pedidos de Venda</p>
            <p className="text-xl font-bold text-slate-900 dark:text-white mt-1 font-mono-num">{stats.ordersCount ?? 0}</p>
          </div>
          <div className="rounded-2xl erp-glass-card p-4">
            <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">Clientes Cadastrados</p>
            <p className="text-xl font-bold text-slate-900 dark:text-white mt-1 font-mono-num">{stats.customersCount ?? 0}</p>
          </div>
          <div className="rounded-2xl erp-glass-card p-4">
            <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">Transações Financeiras</p>
            <p className="text-xl font-bold text-slate-900 dark:text-white mt-1 font-mono-num">{stats.transactionsCount ?? 0}</p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* 1. Backup Físico (Local / Computador) */}
        <div className="rounded-2xl erp-glass-card p-6 space-y-5 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <span className="w-10 h-10 rounded-xl bg-[var(--theme-accent)]/12 text-[var(--theme-accent)] flex items-center justify-center shrink-0">
                <HardDrive className="w-5 h-5" />
              </span>
              <div>
                <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">Backup Físico (Arquivo no Computador)</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Baixe um arquivo contendo todos os registros da empresa para guardar em seu computador ou mídia externa.
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-slate-50/80 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 p-3 text-xs text-slate-600 dark:text-slate-300 space-y-1">
              <p>• Formato padrão aberto JSON compatível com restauração completa.</p>
              <p>• Inclui dados da empresa, catálogo, insumos, pedidos, OPs, financeiro e clientes.</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-3 border-t border-slate-200/60 dark:border-slate-800">
            <button
              type="button"
              onClick={handleDownloadPhysicalBackup}
              disabled={busy}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              Exportar Backup Físico (.json)
            </button>

            <label className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200/90 dark:border-slate-600 bg-white/85 dark:bg-slate-800 hover:bg-white dark:hover:bg-slate-700 px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer shadow-xs transition-colors">
              <Upload className="w-4 h-4 text-slate-500 dark:text-slate-400" />
              Restaurar do Computador
              <input
                type="file"
                accept=".json"
                onChange={handleSelectPhysicalBackupFile}
                disabled={busy}
                className="hidden"
              />
            </label>
          </div>
        </div>

        {/* 2. Backup em Nuvem (Cloud Snapshots) */}
        <div className="rounded-2xl erp-glass-card p-6 space-y-5 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <span className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <Cloud className="w-5 h-5" />
              </span>
              <div>
                <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">Backup em Nuvem (Cloud Snapshots)</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Gere pontos de restauração completos armazenados diretamente na nuvem do banco de dados isolado da empresa.
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 p-3 text-xs text-emerald-900 dark:text-emerald-200 flex items-center justify-between">
              <span>Snapshots ativos: <strong>{snapshots.length}</strong></span>
              <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 dark:text-emerald-300 font-medium">
                <ShieldCheck className="w-3.5 h-3.5" /> Protegido por ID SaaS #{tenantId}
              </span>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-200/60 dark:border-slate-800 flex justify-end">
            <button
              type="button"
              onClick={handleCreateCloudSnapshot}
              disabled={busy}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-2.5 text-xs font-semibold text-white cursor-pointer disabled:opacity-50 shadow-xs transition-colors"
            >
              <CloudUpload className="w-4 h-4" />
              Criar Novo Snapshot na Nuvem Agora
            </button>
          </div>
        </div>
      </div>

      {/* Tabela de Histórico de Snapshots na Nuvem */}
      <div className="rounded-2xl erp-glass-card overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200/70 dark:border-slate-800 flex items-center justify-between text-xs font-semibold text-slate-800 dark:text-slate-100">
          <span className="flex items-center gap-2">
            <Database className="w-4 h-4 text-slate-500 dark:text-slate-400" />
            Histórico de Pontos de Restauração em Nuvem
          </span>
          <span className="text-slate-500 dark:text-slate-400 font-mono-num">{snapshots.length} registros</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200/60 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                <th className="py-3 px-4">Identificador / Nome</th>
                <th className="py-3 px-4">Data e Hora</th>
                <th className="py-3 px-4">Registros</th>
                <th className="py-3 px-4">Tamanho</th>
                <th className="py-3 px-4 text-right">Ação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800 text-xs">
              {snapshots.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-400 dark:text-slate-500">
                    Nenhum snapshot na nuvem criado ainda. Clique em &ldquo;Criar Novo Snapshot na Nuvem Agora&rdquo; para gerar o primeiro.
                  </td>
                </tr>
              ) : (
                snapshots.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/60 transition-colors">
                    <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100 flex items-center gap-2">
                      <Cloud className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      {s.name}
                    </td>
                    <td className="py-3 px-4 font-mono-num text-slate-600 dark:text-slate-300">{formatDate(s.createdAt)}</td>
                    <td className="py-3 px-4 font-mono-num text-slate-700 dark:text-slate-200">{s.recordCount} itens</td>
                    <td className="py-3 px-4 font-mono-num text-slate-600 dark:text-slate-300">{s.sizeKb} KB</td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPendingConfirm({ kind: 'cloud', snapshot: s })}
                          disabled={busy}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200/90 dark:border-slate-700 bg-white/90 dark:bg-slate-800/90 hover:bg-slate-100 dark:hover:bg-slate-700 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer shadow-xs transition-colors disabled:opacity-50"
                        >
                          <RotateCcw className="w-3.5 h-3.5 text-[var(--theme-accent)]" />
                          Restaurar
                        </button>
                        <TableActionMenu
                          ariaLabel={`Mais ações para ${s.name}`}
                          items={[
                            {
                              key: 'download',
                              label: 'Baixar snapshot (.json)',
                              icon: <Download className="w-3.5 h-3.5" />,
                              onClick: () => {
                                void handleDownloadCloudSnapshot(s);
                              },
                              tone: 'emerald',
                              disabled: busy,
                            },
                          ]}
                        />
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Próprio de Confirmação de Restauração (sem window.confirm) */}
      {pendingConfirm && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setPendingConfirm(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-zinc-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-zinc-100 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="text-sm font-bold text-zinc-900 dark:text-white">Confirmar Restauração</h3>
                  <p className="text-[11px] text-zinc-500 dark:text-slate-400">
                    Empresa SaaS #{tenantId}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPendingConfirm(null)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs text-zinc-600 dark:text-slate-300 leading-relaxed">
              {pendingConfirm.kind === 'physical' ? (
                <p>
                  Deseja restaurar o arquivo <strong className="text-zinc-900 dark:text-white">{pendingConfirm.fileName}</strong>? As configurações da empresa serão sincronizadas e os registros faltantes de catálogo, clientes, pedidos, produção e financeiro serão restaurados sem duplicar itens existentes.
                </p>
              ) : (
                <p>
                  Deseja restaurar o snapshot <strong className="text-zinc-900 dark:text-white">{pendingConfirm.snapshot.name}</strong> ({pendingConfirm.snapshot.recordCount} itens · {pendingConfirm.snapshot.sizeKb} KB)? Os dados e configurações salvos neste ponto serão restaurados para esta empresa.
                </p>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-zinc-100 dark:border-slate-800 bg-zinc-50 dark:bg-slate-800/50 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingConfirm(null)}
                className="rounded-lg border border-zinc-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-zinc-700 dark:text-slate-200 hover:bg-zinc-50 dark:hover:bg-slate-700 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={executeConfirmedRestore}
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] px-4 py-2 text-xs font-semibold text-white cursor-pointer disabled:opacity-50 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Restaurar Agora
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
