import React, { useEffect, useState } from 'react';
import {
  Cloud,
  CloudUpload,
  Database,
  Download,
  HardDrive,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { formatDate } from '../../lib/format.ts';
import type { Company } from '../../types.ts';

interface CloudSnapshot {
  id: string;
  name: string;
  createdAt: string;
  sizeKb: number;
  recordCount: number;
  type: 'manual' | 'automatic' | 'cloud';
  hasFullPayload?: boolean;
}

export const BackupModule: React.FC<{ company: Company | null; tenantId: number }> = ({
  company,
  tenantId,
}) => {
  const [snapshots, setSnapshots] = useState<CloudSnapshot[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [stats, setStats] = useState<any>(null);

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

  const handleRestorePhysicalBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!window.confirm('Atenção: Restaurar um backup substituirá os dados atuais da empresa. Deseja continuar?')) {
      e.target.value = '';
      return;
    }

    setBusy(true);
    setMsg(null);
    try {
      const text = await file.text();
      const backupJson = JSON.parse(text);

      const res = await authFetch('/api/backup/import', {
        method: 'POST',
        headers: { 'x-tenant-id': String(tenantId) },
        body: JSON.stringify(backupJson),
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
    } catch (err: any) {
      setMsg({ type: 'err', text: err.message || 'Arquivo de backup inválido ou corrompido.' });
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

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

  const handleRestoreCloudSnapshot = async (snapshotId: string) => {
    if (!window.confirm('Restaurar este snapshot completo da nuvem? Os registros faltantes e configurações serão restaurados.')) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await authFetch(`/api/backup/snapshots/${snapshotId}/restore`, {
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
    } catch (err: any) {
      setMsg({ type: 'err', text: err.message || 'Erro ao restaurar snapshot da nuvem.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-zinc-900">Backup & Recuperação de Dados</h1>
          <p className="text-sm text-zinc-500">
            Gerencie cópias de segurança físicas (arquivo JSON para o seu computador) e na nuvem (snapshots automáticos do banco isolado).
          </p>
        </div>
        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-lg border border-zinc-300 bg-white px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Atualizar Status
        </button>
      </div>

      {msg && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs font-medium ${
            msg.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-red-200 bg-red-50 text-red-700'
          }`}
        >
          {msg.text}
        </div>
      )}

      {/* Estatísticas do Banco & Tenant */}
      {stats && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div className="rounded-xl border border-zinc-200 bg-white p-4">
            <p className="text-[11px] font-semibold text-zinc-500 uppercase">Produtos & Kits</p>
            <p className="text-xl font-bold text-zinc-900 mt-1 font-mono-num">{stats.productsCount ?? 0}</p>
          </div>
          <div className="rounded-xl border border-zinc-200 bg-white p-4">
            <p className="text-[11px] font-semibold text-zinc-500 uppercase">Pedidos de Venda</p>
            <p className="text-xl font-bold text-zinc-900 mt-1 font-mono-num">{stats.ordersCount ?? 0}</p>
          </div>
          <div className="rounded-xl border border-zinc-200 bg-white p-4">
            <p className="text-[11px] font-semibold text-zinc-500 uppercase">Clientes Cadastrados</p>
            <p className="text-xl font-bold text-zinc-900 mt-1 font-mono-num">{stats.customersCount ?? 0}</p>
          </div>
          <div className="rounded-xl border border-zinc-200 bg-white p-4">
            <p className="text-[11px] font-semibold text-zinc-500 uppercase">Transações Financeiras</p>
            <p className="text-xl font-bold text-zinc-900 mt-1 font-mono-num">{stats.transactionsCount ?? 0}</p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* 1. Backup Físico (Local / Computador) */}
        <div className="rounded-xl border border-zinc-200 bg-white p-6 space-y-5 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <span className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                <HardDrive className="w-5 h-5" />
              </span>
              <div>
                <h2 className="text-sm font-bold text-zinc-900">Backup Físico (Arquivo no Computador)</h2>
                <p className="text-xs text-zinc-500">
                  Baixe um arquivo compactado contendo todos os registros da empresa para guardar em seu computador ou mídia externa.
                </p>
              </div>
            </div>

            <div className="rounded-lg bg-zinc-50 border border-zinc-200 p-3 text-xs text-zinc-600 space-y-1">
              <p>• Formato padrão aberto JSON compatível com importação.</p>
              <p>• Inclui dados da empresa, catálogo, pedidos, financeiro e clientes.</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-3 border-t border-zinc-100">
            <button
              type="button"
              onClick={handleDownloadPhysicalBackup}
              disabled={busy}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 px-4 py-2.5 text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              Exportar Backup Físico (.json)
            </button>

            <label className="inline-flex items-center justify-center gap-2 rounded-xl border border-zinc-300 bg-white hover:bg-zinc-50 px-4 py-2.5 text-xs font-semibold text-zinc-700 cursor-pointer shadow-xs">
              <Upload className="w-4 h-4 text-zinc-500" />
              Restaurar do Computador
              <input
                type="file"
                accept=".json"
                onChange={handleRestorePhysicalBackup}
                disabled={busy}
                className="hidden"
              />
            </label>
          </div>
        </div>

        {/* 2. Backup em Nuvem (Cloud Snapshots) */}
        <div className="rounded-xl border border-zinc-200 bg-white p-6 space-y-5 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <span className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                <Cloud className="w-5 h-5" />
              </span>
              <div>
                <h2 className="text-sm font-bold text-zinc-900">Backup em Nuvem (Cloud Snapshots)</h2>
                <p className="text-xs text-zinc-500">
                  Gere pontos de restauração armazenados diretamente na nuvem do banco de dados isolado da empresa.
                </p>
              </div>
            </div>

            <div className="rounded-lg bg-emerald-50/60 border border-emerald-200 p-3 text-xs text-emerald-900 flex items-center justify-between">
              <span>Snapshots ativos: <strong>{snapshots.length}</strong></span>
              <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 font-medium">
                <ShieldCheck className="w-3.5 h-3.5" /> Protegido por ID SaaS #{tenantId}
              </span>
            </div>
          </div>

          <div className="pt-3 border-t border-zinc-100 flex justify-end">
            <button
              type="button"
              onClick={handleCreateCloudSnapshot}
              disabled={busy}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-2.5 text-xs font-semibold text-white cursor-pointer disabled:opacity-50 shadow-xs"
            >
              <CloudUpload className="w-4 h-4" />
              Criar Novo Snapshot na Nuvem Agora
            </button>
          </div>
        </div>
      </div>

      {/* Tabela de Histórico de Snapshots na Nuvem */}
      <div className="rounded-xl border border-zinc-200 bg-white overflow-hidden">
        <div className="px-4 py-3 border-b border-zinc-100 flex items-center justify-between text-xs font-semibold text-zinc-800">
          <span className="flex items-center gap-2">
            <Database className="w-4 h-4 text-zinc-500" />
            Histórico de Pontos de Restauração em Nuvem
          </span>
          <span className="text-zinc-500 font-mono-num">{snapshots.length} registros</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-zinc-100 text-[11px] font-semibold text-zinc-500 uppercase">
                <th className="py-3 px-4">Identificador / Nome</th>
                <th className="py-3 px-4">Data e Hora</th>
                <th className="py-3 px-4">Registros</th>
                <th className="py-3 px-4">Tamanho</th>
                <th className="py-3 px-4 text-right">Ação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 text-xs">
              {snapshots.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-zinc-400">
                    Nenhum snapshot na nuvem criado ainda. Clique em "Criar Novo Snapshot na Nuvem Agora" para gerar o primeiro.
                  </td>
                </tr>
              ) : (
                snapshots.map((s) => (
                  <tr key={s.id} className="hover:bg-zinc-50">
                    <td className="py-3 px-4 font-medium text-zinc-900 flex items-center gap-2">
                      <Cloud className="w-3.5 h-3.5 text-emerald-600" />
                      {s.name}
                    </td>
                    <td className="py-3 px-4 font-mono-num text-zinc-600">{formatDate(s.createdAt)}</td>
                    <td className="py-3 px-4 font-mono-num text-zinc-700">{s.recordCount} itens</td>
                    <td className="py-3 px-4 font-mono-num text-zinc-600">{s.sizeKb} KB</td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleDownloadCloudSnapshot(s)}
                          disabled={busy}
                          className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-50 px-2.5 py-1.5 text-xs font-semibold text-zinc-700 cursor-pointer shadow-xs disabled:opacity-50"
                        >
                          <Download className="w-3.5 h-3.5 text-emerald-700" />
                          Baixar (.json)
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRestoreCloudSnapshot(s.id)}
                          disabled={busy}
                          className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-50 px-2.5 py-1.5 text-xs font-semibold text-zinc-700 cursor-pointer shadow-xs disabled:opacity-50"
                        >
                          <RotateCcw className="w-3.5 h-3.5 text-blue-600" />
                          Restaurar
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
