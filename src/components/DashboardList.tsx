'use client';

import { useState, useEffect } from 'react';
import { signIn, signOut } from 'next-auth/react';
import Link from 'next/link';
import { 
  Camera, Plus, Link as LinkIcon, Trash2, Eye, 
  CheckCircle, Clock, LogOut, Calendar, User, 
  Image as ImageIcon, CheckSquare, Loader2,
  RefreshCw, AlertTriangle
} from 'lucide-react';

interface DashboardListProps {
  initialSessions: any[];
  photographerName: string;
  dbError?: string | null;
  driveAuthError?: string | null;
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
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncStatus, setSyncStatus] = useState<string | null>(null);
  const [driveAuthError, setDriveAuthError] = useState<string | null>(
    initialDriveAuthError || null
  );
  const [isReconnecting, setIsReconnecting] = useState(false);

  useEffect(() => {
    // Sincronização automática se o painel carregar sem sessões
    if (initialSessions.length === 0 && !initialDriveAuthError) {
      handleSyncDrive();
    }
  }, []);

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
    setIsSyncing(true);
    setSyncStatus('Buscando e restaurando seus ensaios do Google Drive automaticamente...');
    try {
      const response = await fetch('/api/sessions/sync');
      const data = await response.json();

      if (!response.ok) {
        if (
          data?.code === 'INSUFFICIENT_DRIVE_SCOPE' ||
          data?.code === 'AUTH_EXPIRED' ||
          data?.code === 'AUTH_REQUIRED'
        ) {
          setDriveAuthError(data.error);
        }
        throw new Error(data.error || 'Erro ao sincronizar com Google Drive');
      }

      setSyncStatus('Ensaios restaurados com sucesso! Atualizando tela...');
      setTimeout(() => {
        window.location.reload();
      }, 1000);
    } catch (error: any) {
      console.error('Erro ao sincronizar:', error);
      setSyncStatus(null);
    } finally {
      setIsSyncing(false);
    }
  };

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
            <Loader2 className="w-5 h-5 animate-spin" />
            <span className="text-sm font-medium">{syncStatus}</span>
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
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {sessions.map((session) => {
              const totalPhotos = session.photos?.length || 0;
              const selectedPhotos = session.selections?.length || 0;
              const isCompleted = session.status === 'closed';

              return (
                <div 
                  key={session.id}
                  className="bg-dark-card border border-dark-border hover:border-zinc-700 rounded-xl p-6 flex flex-col justify-between transition-all duration-300 hover:translate-y-[-2px] relative overflow-hidden group"
                >
                  {/* Status Banner */}
                  <div className="absolute top-0 left-0 right-0 h-[3px] bg-dark-border group-hover:bg-zinc-700 transition-colors" />

                  <div>
                    {/* Linha Superior: Nome Cliente e Badge Status */}
                    <div className="flex items-start justify-between gap-4 mb-4">
                      <div className="flex items-center gap-2 text-white">
                        <User className="w-4 h-4 text-gold-premium" />
                        <h3 className="font-medium text-lg leading-tight group-hover:text-gold-premium transition-colors">
                          {session.client_name}
                        </h3>
                      </div>
                      
                      <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium ${
                        isCompleted 
                          ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/25' 
                          : 'bg-amber-500/10 text-amber-400 border border-amber-500/25'
                      }`}>
                        {isCompleted ? (
                          <CheckCircle className="w-3.5 h-3.5" />
                        ) : (
                          <Clock className="w-3.5 h-3.5" />
                        )}
                        {isCompleted ? 'Seleção concluída' : 'Aguardando seleção'}
                      </span>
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
                    </div>
                  </div>

                  {/* Ações */}
                  <div className="grid grid-cols-3 gap-2.5 pt-4 border-t border-dark-border/40">
                    <Link
                      href={`/dashboard/sessao/${session.id}`}
                      className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg border border-dark-border bg-zinc-900/50 hover:bg-zinc-800 text-white text-xs font-medium transition-all cursor-pointer"
                      title="Visualizar Detalhes"
                    >
                      <Eye className="w-4 h-4 text-gold-premium" />
                      <span>Ver</span>
                    </Link>

                    <button
                      onClick={() => handleCopyLinkClick(session)}
                      className={`flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg border text-xs font-medium transition-all cursor-pointer ${
                        copySuccess === session.id
                          ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-400'
                          : 'border-dark-border bg-zinc-900/50 hover:bg-zinc-800 text-white'
                      }`}
                      title="Copiar Link para Cliente"
                    >
                      <LinkIcon className="w-4 h-4 text-gold-premium" />
                      <span>{copySuccess === session.id ? 'Copiado!' : 'Link'}</span>
                    </button>

                    <button
                      onClick={() => handleDeleteSession(session.id)}
                      disabled={deletingId === session.id}
                      className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg border border-dark-border bg-zinc-900/50 hover:bg-red-500/10 hover:border-red-500/30 hover:text-red-400 text-text-muted text-xs font-medium transition-all cursor-pointer disabled:opacity-50"
                      title="Excluir Sessão"
                    >
                      {deletingId === session.id ? (
                        <Loader2 className="w-4 h-4 animate-spin text-red-400" />
                      ) : (
                        <Trash2 className="w-4 h-4" />
                      )}
                      <span>Excluir</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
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
    </div>
  );
}
