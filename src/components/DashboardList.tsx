'use client';

import { useState, useEffect } from 'react';
import { signIn, signOut } from 'next-auth/react';
import Link from 'next/link';
import { 
  Camera, Plus, Link as LinkIcon, Trash2, Eye, 
  CheckCircle, Clock, LogOut, Calendar, User, 
  Image as ImageIcon, CheckSquare, Loader2,
  RefreshCw, AlertTriangle, Check, Search, Copy,
  CalendarClock, ArrowUpDown, Pencil
} from 'lucide-react';
import {
  getDeliveryDeadlineInfo,
  formatDeadlineCountdown,
} from '@/utils/deliveryDeadline';
import EditSessionModal, { type EditableSession } from './EditSessionModal';

interface DashboardListProps {
  initialSessions: any[];
  photographerName: string;
  dbError?: string | null;
  driveAuthError?: string | null;
}

function getCoverThumbnail(session: {
  cover_image_url?: string | null;
  photos?: Array<{ drive_file_id?: string | null }>;
}): { src: string; posY: number } | null {
  const coverUrl = session.cover_image_url;
  if (coverUrl) {
    try {
      const parsed = new URL(coverUrl, 'https://placeholder.local');
      const posParam = Number(parsed.searchParams.get('pos'));
      const posY = Number.isFinite(posParam) ? Math.max(0, Math.min(100, posParam)) : 50;

      if (parsed.hostname.includes('drive.google.com')) {
        const fileId = parsed.searchParams.get('id');
        if (fileId) {
          return {
            src: `/api/photos/proxy/${encodeURIComponent(fileId)}?sz=w400`,
            posY,
          };
        }
      }

      if (coverUrl.startsWith('/api/photos/proxy/')) {
        parsed.searchParams.set('sz', 'w400');
        return {
          src: `${parsed.pathname}${parsed.search}`,
          posY,
        };
      }

      return { src: coverUrl, posY };
    } catch {
      return { src: coverUrl, posY: 50 };
    }
  }

  const firstFileId = session.photos?.[0]?.drive_file_id;
  if (firstFileId) {
    return {
      src: `/api/photos/proxy/${encodeURIComponent(firstFileId)}?sz=w400`,
      posY: 50,
    };
  }

  return null;
}

function SessionCoverThumb({
  session,
  isDelivered,
}: {
  session: {
    client_name?: string | null;
    cover_image_url?: string | null;
    photos?: Array<{ drive_file_id?: string | null }>;
  };
  isDelivered: boolean;
}) {
  const [hasError, setHasError] = useState(false);
  const cover = getCoverThumbnail(session);

  if (!cover || hasError) {
    return (
      <div
        className={`w-11 h-11 rounded-lg border flex items-center justify-center shrink-0 ${
          isDelivered
            ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-400'
            : 'bg-zinc-900/90 border-dark-border text-gold-premium'
        }`}
      >
        <User className="w-4 h-4" />
      </div>
    );
  }

  return (
    <div
      className={`w-11 h-11 rounded-lg overflow-hidden border shrink-0 bg-zinc-900 ${
        isDelivered
          ? 'border-emerald-500/45'
          : 'border-gold-premium/35 group-hover:border-gold-premium/70'
      }`}
    >
      <img
        src={cover.src}
        alt={session.client_name ? `Capa de ${session.client_name}` : 'Miniatura da capa'}
        loading="lazy"
        onError={() => setHasError(true)}
        style={{ objectPosition: `50% ${cover.posY}%` }}
        className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
      />
    </div>
  );
}

export default function DashboardList({
  initialSessions,
  photographerName,
  dbError,
  driveAuthError: initialDriveAuthError,
}: DashboardListProps) {
  const [sessions, setSessions] = useState(initialSessions);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [copySuccess, setCopySuccess] = useState<string | null>(null);
  const [linkModalSession, setLinkModalSession] = useState<any | null>(null);
  const [editingSession, setEditingSession] = useState<EditableSession | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncStatus, setSyncStatus] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [driveAuthError, setDriveAuthError] = useState<string | null>(
    initialDriveAuthError || null
  );
  const [isReconnecting, setIsReconnecting] = useState(false);
  const [togglingDeliveryId, setTogglingDeliveryId] = useState<string | null>(null);
  const [deliveryFilter, setDeliveryFilter] = useState<'all' | 'pending' | 'delivered'>('all');
  const [sortBy, setSortBy] = useState<'recent' | 'deadline'>('recent');
  const [searchQuery, setSearchQuery] = useState('');
  const [deliveryError, setDeliveryError] = useState<{
    message: string;
    isMigration?: boolean;
  } | null>(null);
  const [copiedSql, setCopiedSql] = useState(false);

  const MIGRATION_SQL = `ALTER TABLE sessions\nADD COLUMN IF NOT EXISTS edited_delivered BOOLEAN NOT NULL DEFAULT FALSE,\nADD COLUMN IF NOT EXISTS edited_delivered_at TIMESTAMPTZ;`;

  const handleReconnectDrive = async () => {
    setIsReconnecting(true);
    try {
      await signIn(
        'google',
        { callbackUrl: '/dashboard' },
        { prompt: 'consent select_account' }
      );
    } catch (e) {
      console.error('Erro ao reconectar Google:', e);
      setIsReconnecting(false);
    }
  };

  const handleSyncDrive = async () => {
    if (isSyncing) return;

    setIsSyncing(true);
    setSyncError(null);
    setSyncStatus('Buscando e restaurando seus ensaios do Google Drive automaticamente...');

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 55000);
    let isAuthFailure = false;

    try {
      const response = await fetch('/api/sessions/sync', {
        signal: controller.signal,
        cache: 'no-store',
      });

      const rawText = await response.text();
      interface SyncResponseData {
        code?: string;
        error?: string;
        createdSessionsCount?: number;
        addedPhotosCount?: number;
        removedDuplicatesCount?: number;
      }
      const parseSyncJson = (text: string): SyncResponseData | null => {
        if (!text) return null;
        try {
          return JSON.parse(text) as SyncResponseData;
        } catch {
          return null;
        }
      };
      const data = parseSyncJson(rawText);

      if (!response.ok) {
        if (
          data?.code === 'INSUFFICIENT_DRIVE_SCOPE' ||
          data?.code === 'AUTH_EXPIRED' ||
          data?.code === 'AUTH_REQUIRED'
        ) {
          isAuthFailure = true;
          setDriveAuthError(data.error ?? null);
        }
        const fallbackError =
          response.status === 504
            ? 'A sincronização excedeu o tempo limite do servidor. Tente novamente.'
            : 'Erro ao sincronizar com o Google Drive.';
        throw new Error(data?.error || fallbackError);
      }

      const created = Number(data?.createdSessionsCount || 0);
      const photosAdded = Number(data?.addedPhotosCount || 0);
      const removedDupes = Number(data?.removedDuplicatesCount || 0);

      if (created === 0 && photosAdded === 0 && removedDupes === 0) {
        setSyncStatus('Tudo atualizado! Nenhuma sessão ou foto nova encontrada no Google Drive.');
        setTimeout(() => {
          setSyncStatus(null);
        }, 4000);
      } else {
        const parts: string[] = [];
        if (created > 0) parts.push(`${created} ${created === 1 ? 'sessão restaurada' : 'sessões restauradas'}`);
        if (photosAdded > 0) parts.push(`${photosAdded} ${photosAdded === 1 ? 'foto adicionada' : 'fotos adicionadas'}`);
        if (removedDupes > 0) parts.push(`${removedDupes} ${removedDupes === 1 ? 'duplicada removida' : 'duplicadas removidas'}`);

        setSyncStatus(`Sincronização concluída (${parts.join(', ')})! Atualizando tela...`);
        setTimeout(() => {
          window.location.reload();
        }, 1000);
      }
    } catch (error: unknown) {
      console.error('Erro ao sincronizar:', error);
      setSyncStatus(null);
      if (!isAuthFailure) {
        if (error instanceof DOMException && error.name === 'AbortError') {
          setSyncError('A sincronização demorou mais do que o esperado e foi cancelada. Tente novamente.');
        } else {
          const message =
            error instanceof Error ? error.message : 'Erro ao sincronizar com o Google Drive.';
          setSyncError(message);
        }
      }
    } finally {
      clearTimeout(timeoutId);
      setIsSyncing(false);
    }
  };

  useEffect(() => {
    // Sincronização automática se o painel carregar sem sessões
    if (initialSessions.length === 0 && !initialDriveAuthError && !dbError) {
      void handleSyncDrive();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCopyLinkClick = (session: any) => {
    const isCompleted = session.status === 'closed';
    if (isCompleted) {
      setLinkModalSession(session);
    } else {
      executeCopyLink(session, false);
    }
  };

  const executeCopyLink = async (session: any, isAdditional: boolean) => {
    const origin = window.location.origin;
    let clientLink = `${origin}/galeria/${session.id}`;
    
    try {
      const isCompleted = session.status === 'closed';
      if (isCompleted || isAdditional) {
        const res = await fetch(`/api/sessions/${session.id}/review-token`, {
          method: 'POST',
        });
        if (res.ok) {
          const { token } = await res.json();
          clientLink = `${origin}/galeria/${session.id}?token=${token}`;
          if (isAdditional) {
            clientLink += '&modo=adicional';
          }
        }
      }
      await navigator.clipboard.writeText(clientLink);
      setCopySuccess(session.id);
      setLinkModalSession(null);
      setTimeout(() => setCopySuccess(null), 2000);
    } catch (err) {
      console.error('Erro ao copiar link:', err);
    }
  };

  const handleDeleteSession = async (sessionId: string) => {
    if (!confirm('Tem certeza que deseja excluir esta sessão? Isso apagará as fotos associadas no banco de dados e a pasta do Google Drive correspondente.')) {
      return;
    }

    setDeletingId(sessionId);
    try {
      const response = await fetch(`/api/sessions/${sessionId}`, {
        method: 'DELETE',
      });

      if (!response.ok) {
        throw new Error('Falha ao excluir sessão');
      }

      setSessions(sessions.filter((s) => s.id !== sessionId));
    } catch (error) {
      console.error('Erro ao deletar sessão:', error);
      alert('Erro ao excluir sessão do servidor.');
    } finally {
      setDeletingId(null);
    }
  };

  const handleToggleDelivered = async (session: {
    id: string;
    edited_delivered?: boolean | null;
    edited_delivered_at?: string | null;
  }) => {
    if (togglingDeliveryId === session.id) return;

    const previousValue = Boolean(session.edited_delivered);
    const previousAt = session.edited_delivered_at ?? null;
    const nextValue = !previousValue;
    const optimisticAt = nextValue ? new Date().toISOString() : null;

    setDeliveryError(null);
    setTogglingDeliveryId(session.id);
    setSessions((prev) =>
      prev.map((s) =>
        s.id === session.id
          ? { ...s, edited_delivered: nextValue, edited_delivered_at: optimisticAt }
          : s
      )
    );

    try {
      const response = await fetch(`/api/sessions/${session.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ edited_delivered: nextValue }),
      });
      const data = await response.json();

      if (!response.ok) {
        setSessions((prev) =>
          prev.map((s) =>
            s.id === session.id
              ? { ...s, edited_delivered: previousValue, edited_delivered_at: previousAt }
              : s
          )
        );
        setDeliveryError({
          message: data.error || 'Erro ao atualizar status de entrega.',
          isMigration: data.code === 'MISSING_MIGRATION',
        });
        return;
      }

      if (data?.session) {
        setSessions((prev) =>
          prev.map((s) =>
            s.id === session.id
              ? {
                  ...s,
                  edited_delivered: Boolean(data.session.edited_delivered),
                  edited_delivered_at: data.session.edited_delivered_at ?? null,
                }
              : s
          )
        );
      }
    } catch (error: unknown) {
      console.error('Erro ao atualizar entrega:', error);
      setSessions((prev) =>
        prev.map((s) =>
          s.id === session.id
            ? { ...s, edited_delivered: previousValue, edited_delivered_at: previousAt }
            : s
        )
      );
      setDeliveryError({
        message: 'Erro de conexão ao salvar o status de entrega.',
      });
    } finally {
      setTogglingDeliveryId(null);
    }
  };

  const handleCopyMigrationSql = async () => {
    try {
      await navigator.clipboard.writeText(MIGRATION_SQL);
      setCopiedSql(true);
      setTimeout(() => setCopiedSql(false), 2000);
    } catch (err) {
      console.error('Erro ao copiar SQL:', err);
    }
  };

  const deliveredCount = sessions.filter((s) => Boolean(s.edited_delivered)).length;
  const pendingDeliveryCount = sessions.length - deliveredCount;

  const filteredSessions = sessions
    .filter((session) => {
      const isDelivered = Boolean(session.edited_delivered);
      if (deliveryFilter === 'delivered' && !isDelivered) return false;
      if (deliveryFilter === 'pending' && isDelivered) return false;

      if (searchQuery.trim() !== '') {
        const query = searchQuery.toLowerCase();
        const clientName = (session.client_name || '').toLowerCase();
        const sessionName = (session.name || '').toLowerCase();
        if (!clientName.includes(query) && !sessionName.includes(query)) {
          return false;
        }
      }
      return true;
    })
    .sort((a, b) => {
      if (sortBy !== 'deadline') return 0;

      const aDelivered = Boolean(a.edited_delivered);
      const bDelivered = Boolean(b.edited_delivered);
      if (aDelivered !== bDelivered) return aDelivered ? 1 : -1;

      const aInfo = getDeliveryDeadlineInfo(
        a.session_date,
        a.created_at,
        a.delivery_deadline_days,
        aDelivered
      );
      const bInfo = getDeliveryDeadlineInfo(
        b.session_date,
        b.created_at,
        b.delivery_deadline_days,
        bDelivered
      );
      if (!aInfo && !bInfo) return 0;
      if (!aInfo) return 1;
      if (!bInfo) return -1;
      return aInfo.dueDate.getTime() - bInfo.dueDate.getTime();
    });

  return (
    <div className="min-h-screen bg-dark-bg text-foreground flex flex-col font-sans">
      {/* Header Premium */}
      <header className="border-b border-dark-border bg-dark-card/50 backdrop-blur-md sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-20 flex items-center justify-between">
          <div className="flex items-center gap-2.5 text-gold-premium">
            <Camera className="w-6 h-6" />
            <span className="font-serif text-xl font-bold tracking-widest uppercase">FotoSeleção</span>
          </div>

          <div className="flex items-center gap-4">
            <div className="text-right hidden sm:block">
              <span className="text-sm font-medium text-white block">{photographerName}</span>
              <span className="text-xs text-text-muted">Fotógrafo</span>
            </div>
            
            <button
              onClick={() => signOut({ callbackUrl: '/login' })}
              className="p-2.5 rounded-lg border border-dark-border bg-dark-card hover:bg-zinc-800 hover:text-red-400 transition-all duration-300 cursor-pointer"
              title="Sair"
            >
              <LogOut className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-grow max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-10">
        {/* Banner de Boas-Vindas */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-6 mb-10 pb-8 border-b border-dark-border/40">
          <div>
            <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-white tracking-tight">
              Suas Sessões
            </h1>
            <p className="text-text-muted mt-2 text-sm sm:text-base font-light">
              Crie novas entregas de fotos e acompanhe a seleção de suas clientes.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={handleSyncDrive}
              disabled={isSyncing}
              className="flex items-center justify-center gap-2 bg-zinc-900 hover:bg-zinc-800 text-white font-medium px-4 py-3 rounded-lg border border-dark-border transition-all duration-300 cursor-pointer disabled:opacity-50"
              title="Recuperar e sincronizar ensaios do Google Drive"
            >
              <RefreshCw className={`w-4 h-4 text-gold-premium ${isSyncing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">{isSyncing ? 'Sincronizando...' : 'Sincronizar Drive'}</span>
            </button>

            <Link
              href="/dashboard/nova-sessao"
              className="flex items-center justify-center gap-2 bg-gold-premium hover:bg-gold-premium-hover text-zinc-950 font-medium px-5 py-3 rounded-lg transition-all duration-300 cursor-pointer shadow-md shadow-gold-premium/10 hover:shadow-gold-premium/20 active:scale-95"
            >
              <Plus className="w-5 h-5" />
              <span>Nova Sessão</span>
            </Link>
          </div>
        </div>

        {/* Alerta de Permissão do Google Drive */}
        {driveAuthError && (
          <div className="mb-8 p-4 rounded-xl bg-red-500/10 border border-red-500/30 text-red-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
              <div className="text-sm">
                <strong className="font-semibold block mb-1">Autorização do Google Drive necessária</strong>
                <p className="font-light leading-relaxed text-red-200/90">
                  {driveAuthError}
                </p>
              </div>
            </div>
            <button
              onClick={handleReconnectDrive}
              disabled={isReconnecting}
              className="shrink-0 flex items-center justify-center gap-2 bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold px-4 py-2.5 rounded-lg text-xs transition-all cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 ${isReconnecting ? 'animate-spin' : ''}`} />
              <span>{isReconnecting ? 'Redirecionando...' : 'Reconectar Google Drive'}</span>
            </button>
          </div>
        )}

        {/* Alerta de Erro de Banco de Dados */}
        {dbError && (
          <div className="mb-8 p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div className="text-sm">
              <strong className="font-semibold block mb-1">Aviso do Banco de Dados (Supabase)</strong>
              <p className="font-light leading-relaxed">
                Não foi possível conectar ao banco de dados ({dbError}).
                Como o plano gratuito do Supabase pausa o banco após 7 dias de inatividade, acesse o{' '}
                <a 
                  href="https://supabase.com/dashboard/project/aulerhoqdfojonvwnduo" 
                  target="_blank" 
                  rel="noopener noreferrer"
                  className="underline text-gold-premium hover:text-white font-medium"
                >
                  Painel do seu Projeto Supabase
                </a>
                {' '}e clique em <strong>Restore project</strong> (Restaurar projeto). Seus dados continuam salvos e voltarão em instantes!
              </p>
            </div>
          </div>
        )}

        {/* Status da Sincronização */}
        {syncStatus && (
          <div className="mb-6 p-4 rounded-xl bg-zinc-900 border border-gold-premium/30 text-gold-premium flex items-center gap-3">
            {isSyncing ? (
              <Loader2 className="w-5 h-5 animate-spin shrink-0" />
            ) : (
              <CheckCircle className="w-5 h-5 text-emerald-400 shrink-0" />
            )}
            <span className="text-sm font-medium">{syncStatus}</span>
          </div>
        )}

        {/* Erro na Sincronização */}
        {syncError && !driveAuthError && (
          <div className="mb-6 p-4 rounded-xl bg-red-500/10 border border-red-500/30 text-red-200 flex items-start justify-between gap-4">
            <div className="flex items-start gap-3 text-sm">
              <AlertTriangle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
              <div>
                <strong className="font-semibold block mb-1">Falha na sincronização com o Google Drive</strong>
                <p className="font-light leading-relaxed opacity-90">{syncError}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSyncError(null)}
              className="text-xs opacity-70 hover:opacity-100 cursor-pointer shrink-0"
            >
              Fechar
            </button>
          </div>
        )}

        {/* Erro ao salvar entrega / Migração pendente */}
        {deliveryError && (
          <div
            className={`mb-6 p-4 rounded-xl border flex flex-col gap-3 ${
              deliveryError.isMigration
                ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                : 'bg-red-500/10 border-red-500/30 text-red-200'
            }`}
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-3 text-sm">
                <AlertTriangle
                  className={`w-5 h-5 shrink-0 mt-0.5 ${
                    deliveryError.isMigration ? 'text-amber-400' : 'text-red-400'
                  }`}
                />
                <div>
                  <strong className="font-semibold block mb-1">
                    {deliveryError.isMigration
                      ? 'Atualização rápida necessária no Supabase'
                      : 'Não foi possível salvar a marcação'}
                  </strong>
                  <p className="font-light leading-relaxed opacity-90">
                    {deliveryError.message}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDeliveryError(null)}
                className="text-xs opacity-70 hover:opacity-100 cursor-pointer shrink-0"
              >
                Fechar
              </button>
            </div>

            {deliveryError.isMigration && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-zinc-950/70 border border-amber-500/20 rounded-lg p-3">
                <pre className="text-xs font-mono text-amber-100 overflow-x-auto whitespace-pre-wrap">
                  {MIGRATION_SQL}
                </pre>
                <button
                  type="button"
                  onClick={handleCopyMigrationSql}
                  className="shrink-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-semibold cursor-pointer transition-colors"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copiedSql ? 'SQL Copiado!' : 'Copiar SQL'}</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Lista de Sessões */}
        {sessions.length === 0 ? (
          <div className="flex flex-col items-center justify-center text-center p-10 sm:p-16 border border-dashed border-dark-border/80 rounded-2xl bg-dark-card/20 max-w-2xl mx-auto mt-8">
            <ImageIcon className="w-12 h-12 text-zinc-700 mb-4" />
            <h3 className="font-serif text-xl font-medium text-white mb-2">Nenhuma sessão encontrada no painel</h3>
            <p className="text-text-muted text-sm font-light max-w-md mb-8 leading-relaxed">
              Se você já enviou ensaios anteriormente ou possui pastas no seu <strong>Google Drive</strong> (pasta <em>FotoSelecao</em>), clique no botão abaixo para recuperá-los automaticamente.
            </p>

            <div className="flex flex-col sm:flex-row items-center gap-4 w-full sm:w-auto">
              <button
                onClick={handleSyncDrive}
                disabled={isSyncing}
                className="w-full sm:w-auto flex items-center justify-center gap-2.5 bg-gold-premium hover:bg-gold-premium-hover text-zinc-950 font-medium px-6 py-3.5 rounded-xl transition-all duration-300 cursor-pointer shadow-lg shadow-gold-premium/15 active:scale-95 disabled:opacity-50"
              >
                <RefreshCw className={`w-5 h-5 ${isSyncing ? 'animate-spin' : ''}`} />
                <span>{isSyncing ? 'Recuperando ensaios...' : 'Recuperar Ensaios do Google Drive'}</span>
              </button>

              <Link
                href="/dashboard/nova-sessao"
                className="w-full sm:w-auto flex items-center justify-center gap-2 border border-dark-border bg-dark-card hover:bg-zinc-800 text-white font-medium px-5 py-3.5 rounded-xl transition-all duration-300 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Criar nova sessão</span>
              </Link>
            </div>
          </div>
        ) : (
          <>
            {/* Barra de Filtros e Busca */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setDeliveryFilter('all')}
                  className={`px-3.5 py-2 rounded-lg text-xs font-medium border transition-all cursor-pointer ${
                    deliveryFilter === 'all'
                      ? 'bg-gold-premium/15 border-gold-premium/40 text-gold-premium'
                      : 'bg-dark-card border-dark-border text-text-muted hover:text-white hover:border-zinc-700'
                  }`}
                >
                  Todas ({sessions.length})
                </button>
                <button
                  type="button"
                  onClick={() => setDeliveryFilter('pending')}
                  className={`px-3.5 py-2 rounded-lg text-xs font-medium border transition-all cursor-pointer ${
                    deliveryFilter === 'pending'
                      ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                      : 'bg-dark-card border-dark-border text-text-muted hover:text-white hover:border-zinc-700'
                  }`}
                >
                  Falta entregar ({pendingDeliveryCount})
                </button>
                <button
                  type="button"
                  onClick={() => setDeliveryFilter('delivered')}
                  className={`px-3.5 py-2 rounded-lg text-xs font-medium border transition-all cursor-pointer ${
                    deliveryFilter === 'delivered'
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400'
                      : 'bg-dark-card border-dark-border text-text-muted hover:text-white hover:border-zinc-700'
                  }`}
                >
                  Entregues ({deliveredCount})
                </button>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full md:w-auto">
                <button
                  type="button"
                  onClick={() =>
                    setSortBy((prev) => (prev === 'recent' ? 'deadline' : 'recent'))
                  }
                  className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium transition-all cursor-pointer shrink-0 ${
                    sortBy === 'deadline'
                      ? 'bg-gold-premium/15 border-gold-premium/40 text-gold-premium'
                      : 'bg-dark-card border-dark-border text-text-muted hover:text-white hover:border-zinc-700'
                  }`}
                  title="Alternar ordenação entre mais recentes e prazo de entrega mais próximo"
                >
                  <ArrowUpDown className="w-3.5 h-3.5" />
                  <span>{sortBy === 'deadline' ? 'Prazo mais próximo' : 'Mais recentes'}</span>
                </button>

                <div className="relative w-full md:w-64">
                  <Search className="w-4 h-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Buscar cliente..."
                    className="w-full pl-9 pr-3 py-2 rounded-lg bg-dark-card border border-dark-border text-sm text-white placeholder:text-text-muted focus:outline-none focus:border-gold-premium/50 transition-colors"
                  />
                </div>
              </div>
            </div>

            {filteredSessions.length === 0 ? (
              <div className="flex flex-col items-center justify-center text-center p-10 border border-dashed border-dark-border/80 rounded-2xl bg-dark-card/20">
                <p className="text-text-muted text-sm mb-4">
                  Nenhuma sessão encontrada para este filtro.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setDeliveryFilter('all');
                    setSearchQuery('');
                  }}
                  className="px-4 py-2 rounded-lg border border-dark-border bg-zinc-900/60 hover:bg-zinc-800 text-xs font-medium text-white cursor-pointer transition-colors"
                >
                  Mostrar todas as sessões
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {filteredSessions.map((session) => {
                  const totalPhotos = session.photos?.length || 0;
                  const selectedPhotos = session.selections?.length || 0;
                  const isCompleted = session.status === 'closed';
                  const isDelivered = Boolean(session.edited_delivered);
                  const isTogglingDelivery = togglingDeliveryId === session.id;
                  const deadlineInfo = getDeliveryDeadlineInfo(
                    session.session_date,
                    session.created_at,
                    session.delivery_deadline_days,
                    isDelivered
                  );

                  const cardBgClass = isDelivered
                    ? 'bg-gradient-to-br from-emerald-950/60 via-[#111F1A] to-dark-card'
                    : isCompleted
                    ? 'bg-gradient-to-br from-[#282218] via-[#1E1B14] to-dark-card'
                    : 'bg-dark-card';

                  const cardBorderClass = isDelivered
                    ? 'border-emerald-500/45 hover:border-emerald-400/70 shadow-lg shadow-emerald-950/20'
                    : deadlineInfo?.urgency === 'overdue' || deadlineInfo?.urgency === 'today'
                    ? 'border-red-500/85 ring-1 ring-red-500/35 hover:border-red-400 shadow-lg shadow-red-950/35'
                    : deadlineInfo?.urgency === 'critical'
                    ? 'border-orange-500/75 ring-1 ring-orange-500/25 hover:border-orange-400 shadow-lg shadow-orange-950/25'
                    : deadlineInfo?.urgency === 'warning'
                    ? 'border-amber-400/65 ring-1 ring-amber-400/15 hover:border-amber-300/80 shadow-lg shadow-amber-950/20'
                    : isCompleted
                    ? 'border-gold-premium/50 hover:border-gold-premium/80 shadow-lg shadow-gold-premium/10'
                    : 'border-dark-border hover:border-zinc-700';

                  const topBarClass = isDelivered
                    ? 'bg-emerald-500 group-hover:bg-emerald-400'
                    : deadlineInfo?.urgency === 'overdue' || deadlineInfo?.urgency === 'today'
                    ? 'bg-red-500 group-hover:bg-red-400'
                    : deadlineInfo?.urgency === 'critical'
                    ? 'bg-orange-500 group-hover:bg-orange-400'
                    : deadlineInfo?.urgency === 'warning'
                    ? 'bg-amber-400 group-hover:bg-amber-300'
                    : isCompleted
                    ? 'bg-gold-premium/85 group-hover:bg-gold-premium'
                    : 'bg-dark-border group-hover:bg-zinc-700';

                  return (
                    <div 
                      key={session.id}
                      className={`border rounded-xl p-6 flex flex-col justify-between transition-all duration-300 hover:translate-y-[-2px] relative overflow-hidden group ${cardBgClass} ${cardBorderClass}`}
                    >
                      {/* Status Banner */}
                      <div className={`absolute top-0 left-0 right-0 h-[3px] transition-colors ${topBarClass}`} />

                      <div>
                        {/* Linha Superior: Miniatura da Capa, Nome Cliente, Badge Status e Check de Entrega */}
                        <div className="flex items-center justify-between gap-3 mb-4">
                          <div className="flex items-center gap-3 text-white min-w-0">
                            <SessionCoverThumb session={session} isDelivered={isDelivered} />
                            <h3
                              title={session.client_name}
                              className="font-medium text-lg leading-tight group-hover:text-gold-premium transition-colors truncate"
                            >
                              {session.client_name}
                            </h3>
                          </div>
                          
                          <div className="flex items-center gap-2 shrink-0">
                            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium shrink-0 ${
                              isCompleted 
                                ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/25' 
                                : 'bg-amber-500/10 text-amber-400 border border-amber-500/25'
                            }`}>
                              {isCompleted ? (
                                <CheckCircle className="w-3 h-3" />
                              ) : (
                                <Clock className="w-3 h-3" />
                              )}
                              {isCompleted ? 'Seleção concluída' : 'Aguardando seleção'}
                            </span>

                            <button
                              type="button"
                              role="checkbox"
                              aria-checked={isDelivered}
                              aria-label={
                                isDelivered
                                  ? 'Fotos editadas entregues (clique para desmarcar)'
                                  : 'Marcar fotos editadas como entregues'
                              }
                              onClick={() => handleToggleDelivered(session)}
                              disabled={isTogglingDelivery}
                              title={
                                isDelivered
                                  ? `Editadas entregues${
                                      session.edited_delivered_at
                                        ? ` em ${new Date(session.edited_delivered_at).toLocaleDateString('pt-BR')}`
                                        : ''
                                    } — clique para desmarcar`
                                  : 'Marcar fotos editadas como entregues'
                              }
                              className={`w-6.5 h-6.5 rounded-md flex items-center justify-center border transition-all cursor-pointer shrink-0 disabled:opacity-70 ${
                                isDelivered
                                  ? 'bg-emerald-500 border-emerald-400 text-zinc-950 hover:bg-emerald-400'
                                  : 'bg-zinc-950/70 border-zinc-600 hover:border-gold-premium hover:bg-zinc-900'
                              }`}
                            >
                              {isTogglingDelivery ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin text-gold-premium" />
                              ) : isDelivered ? (
                                <Check className="w-4 h-4 stroke-[3]" />
                              ) : null}
                            </button>
                          </div>
                        </div>

                        {/* Nome do Ensaio */}
                        <p className="text-white font-serif text-xl font-medium tracking-tight mb-6">
                          {session.name}
                        </p>

                        {/* Metadados */}
                        <div className="space-y-2.5 border-t border-dark-border/40 pt-4 mb-6">
                          <div className="flex items-center gap-2 text-text-muted text-sm font-light">
                            <Calendar className="w-4 h-4" />
                            <span>Data: {session.session_date ? new Date(session.session_date).toLocaleDateString('pt-BR', { timeZone: 'UTC' }) : '—'}</span>
                          </div>
                          
                          <div className="flex items-center gap-2 text-text-muted text-sm font-light">
                            <ImageIcon className="w-4 h-4" />
                            <span>Fotos do preview: {totalPhotos} arquivos</span>
                          </div>

                          <div className="flex items-center gap-2 text-text-muted text-sm font-light">
                            <CheckSquare className="w-4 h-4" />
                            <span className={isCompleted ? 'text-emerald-400 font-medium' : ''}>
                              Selecionadas: {selectedPhotos} de {session.max_selections}
                            </span>
                          </div>

                          {isCompleted && session.selections && session.selections.length > 0 && (
                            <div className="flex items-center gap-2 text-text-muted text-sm font-light">
                              <Clock className="w-4 h-4 text-emerald-400" />
                              <span>Finalizado em: <strong className="text-white font-normal">{new Date(session.selections[0].selected_at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</strong></span>
                            </div>
                          )}

                          {deadlineInfo && (
                            <div className="flex items-center justify-between gap-2 pt-1 text-sm font-light">
                              <div className="flex items-center gap-2 text-text-muted min-w-0">
                                <CalendarClock
                                  className={`w-4 h-4 shrink-0 ${
                                    deadlineInfo.urgency === 'overdue' || deadlineInfo.urgency === 'today'
                                      ? 'text-red-400'
                                      : deadlineInfo.urgency === 'critical'
                                      ? 'text-orange-400'
                                      : deadlineInfo.urgency === 'warning'
                                      ? 'text-amber-400'
                                      : deadlineInfo.urgency === 'delivered'
                                      ? 'text-emerald-400'
                                      : 'text-gold-premium'
                                  }`}
                                />
                                <span className="truncate">
                                  Prazo: <strong className="text-white font-normal">{deadlineInfo.formattedDueDate}</strong>
                                  {deadlineInfo.isCustomRush && (
                                    <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-gold-premium/15 text-gold-premium border border-gold-premium/30 font-medium">
                                      {deadlineInfo.deadlineDays}d
                                    </span>
                                  )}
                                </span>
                              </div>

                              {isDelivered ? (
                                <span className="text-[11px] font-medium text-emerald-400/90 shrink-0">
                                  Entregue
                                </span>
                              ) : (
                                <span
                                  className={`text-[11px] px-2 py-0.5 rounded-full border shrink-0 ${
                                    deadlineInfo.urgency === 'overdue' || deadlineInfo.urgency === 'today'
                                      ? 'bg-red-500/15 text-red-300 border-red-500/40 font-semibold'
                                      : deadlineInfo.urgency === 'critical'
                                      ? 'bg-orange-500/15 text-orange-300 border-orange-500/35 font-semibold'
                                      : deadlineInfo.urgency === 'warning'
                                      ? 'bg-amber-500/15 text-amber-300 border-amber-500/30 font-medium'
                                      : 'bg-zinc-900/80 text-text-muted border-dark-border font-normal'
                                  }`}
                                >
                                  {formatDeadlineCountdown(deadlineInfo.daysRemaining)}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Ações */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-4 border-t border-dark-border/40">
                          <Link
                            href={`/dashboard/sessao/${session.id}`}
                            className="flex items-center justify-center gap-1.5 px-2 py-2.5 rounded-lg border border-dark-border bg-zinc-900/50 hover:bg-zinc-800 text-white text-xs font-medium transition-all cursor-pointer"
                            title="Visualizar Detalhes"
                          >
                            <Eye className="w-4 h-4 text-gold-premium shrink-0" />
                            <span>Ver</span>
                          </Link>

                          <button
                            type="button"
                            onClick={() => setEditingSession(session)}
                            className="flex items-center justify-center gap-1.5 px-2 py-2.5 rounded-lg border border-dark-border bg-zinc-900/50 hover:bg-zinc-800 hover:border-gold-premium/40 text-white text-xs font-medium transition-all cursor-pointer"
                            title="Editar informações e data de entrega"
                          >
                            <Pencil className="w-3.5 h-3.5 text-gold-premium shrink-0" />
                            <span>Editar</span>
                          </button>

                          <button
                            onClick={() => handleCopyLinkClick(session)}
                            className={`flex items-center justify-center gap-1.5 px-2 py-2.5 rounded-lg border text-xs font-medium transition-all cursor-pointer ${
                              copySuccess === session.id
                                ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-400'
                                : 'border-dark-border bg-zinc-900/50 hover:bg-zinc-800 text-white'
                            }`}
                            title="Copiar Link para Cliente"
                          >
                            <LinkIcon className="w-4 h-4 text-gold-premium shrink-0" />
                            <span>{copySuccess === session.id ? 'Copiado!' : 'Link'}</span>
                          </button>

                          <button
                            onClick={() => handleDeleteSession(session.id)}
                            disabled={deletingId === session.id}
                            className="flex items-center justify-center gap-1.5 px-2 py-2.5 rounded-lg border border-dark-border bg-zinc-900/50 hover:bg-red-500/10 hover:border-red-500/30 hover:text-red-400 text-text-muted text-xs font-medium transition-all cursor-pointer disabled:opacity-50"
                            title="Excluir Sessão"
                          >
                            {deletingId === session.id ? (
                              <Loader2 className="w-4 h-4 animate-spin text-red-400 shrink-0" />
                            ) : (
                              <Trash2 className="w-4 h-4 shrink-0" />
                            )}
                            <span>Excluir</span>
                          </button>
                        </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </main>

      {/* Modal de Reabertura de Link (Dashboard List) */}
      {linkModalSession && (
        <div className="fixed inset-0 bg-black/75 z-50 flex items-center justify-center p-4">
          <div className="bg-dark-card border border-dark-border p-6 sm:p-8 rounded-2xl max-w-md w-full space-y-6 shadow-2xl relative overflow-hidden">
            <div className="absolute -top-10 -left-10 w-40 h-40 bg-gold-premium/5 rounded-full blur-3xl pointer-events-none" />
            <div className="absolute -bottom-10 -right-10 w-40 h-40 bg-gold-premium/5 rounded-full blur-3xl pointer-events-none" />

            <div className="text-center space-y-2">
              <h3 className="font-serif text-xl font-semibold text-white">Como deseja gerar o link?</h3>
              <p className="text-text-muted text-xs sm:text-sm font-light leading-relaxed">
                A seleção de <strong>{linkModalSession.client_name}</strong> já foi finalizada. Escolha o modo de reabertura:
              </p>
            </div>

            <div className="space-y-3">
              <button
                onClick={() => executeCopyLink(linkModalSession, false)}
                className="w-full text-left p-4 rounded-xl border border-dark-border bg-zinc-900/50 hover:bg-zinc-800 transition-all group flex items-start gap-3 cursor-pointer"
              >
                <div className="p-2 rounded-lg bg-zinc-800 border border-dark-border group-hover:bg-gold-premium/10 group-hover:border-gold-premium/20 transition-all text-text-muted group-hover:text-gold-premium shrink-0">
                  <CheckSquare className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-medium text-white group-hover:text-gold-premium transition-colors">
                    Apenas Reabrir (Modo Normal)
                  </h4>
                  <p className="text-xs text-text-muted mt-1 font-light leading-normal">
                    Permite que a cliente altere suas escolhas originais (mesmo limite de fotos).
                  </p>
                </div>
              </button>

              <button
                onClick={() => executeCopyLink(linkModalSession, true)}
                className="w-full text-left p-4 rounded-xl border border-dark-border bg-zinc-900/50 hover:bg-zinc-800 transition-all group flex items-start gap-3 cursor-pointer"
              >
                <div className="p-2 rounded-lg bg-zinc-800 border border-dark-border group-hover:bg-gold-premium/10 group-hover:border-gold-premium/20 transition-all text-text-muted group-hover:text-gold-premium shrink-0">
                  <Plus className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-medium text-white group-hover:text-gold-premium transition-colors">
                    Fotos Adicionais (Modo Adicional)
                  </h4>
                  <p className="text-xs text-text-muted mt-1 font-light leading-normal">
                    As fotos já selecionadas ficam congeladas em P&B. A cliente selecionará apenas as novas fotos adicionais.
                  </p>
                </div>
              </button>
            </div>

            <button
              onClick={() => setLinkModalSession(null)}
              className="w-full border border-dark-border bg-zinc-900/50 hover:bg-zinc-800 text-text-muted hover:text-white font-medium py-3 rounded-lg text-sm transition-all cursor-pointer text-center"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}
      {/* Modal de Edição de Sessão */}
      {editingSession && (
        <EditSessionModal
          session={editingSession}
          onClose={() => setEditingSession(null)}
          onSaved={(updatedSession) => {
            setSessions((prev) =>
              prev.map((s) =>
                s.id === updatedSession.id
                  ? {
                      ...s,
                      ...updatedSession,
                      photos: s.photos,
                      selections: s.selections,
                    }
                  : s
              )
            );
          }}
        />
      )}
    </div>
  );
}
