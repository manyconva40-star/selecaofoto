'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { 
  Camera, ArrowLeft, Download, ExternalLink, 
  Trash2, User, Calendar, CheckSquare, 
  Image as ImageIcon, Check, Link as LinkIcon, Plus, Loader2,
  CalendarClock, Pencil
} from 'lucide-react';
import {
  getDeliveryDeadlineInfo,
  formatDeadlineCountdown,
} from '@/utils/deliveryDeadline';
import EditSessionModal from './EditSessionModal';

interface SessionDetailsProps {
  sessionData: any;
  photosData: any[];
}

export default function SessionDetails({ sessionData, photosData }: SessionDetailsProps) {
  const router = useRouter();
  const [currentSession, setCurrentSession] = useState<any>(sessionData);
  const [photos] = useState<any[]>(photosData);
  const [copySuccess, setCopySuccess] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [additionalMode, setAdditionalMode] = useState(false);
  const [showLinkModal, setShowLinkModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [isDelivered, setIsDelivered] = useState(Boolean(sessionData.edited_delivered));
  const [deliveredAt, setDeliveredAt] = useState<string | null>(
    sessionData.edited_delivered_at ?? null
  );
  const [isTogglingDelivery, setIsTogglingDelivery] = useState(false);
  const [deadlineDays, setDeadlineDays] = useState<number>(
    typeof sessionData.delivery_deadline_days === 'number' &&
      sessionData.delivery_deadline_days >= 1
      ? sessionData.delivery_deadline_days
      : 30
  );
  const [isEditingDeadline, setIsEditingDeadline] = useState(false);
  const [deadlineInput, setDeadlineInput] = useState<string>(String(deadlineDays));
  const [isSavingDeadline, setIsSavingDeadline] = useState(false);

  const deadlineInfo = getDeliveryDeadlineInfo(
    currentSession.session_date,
    currentSession.created_at,
    deadlineDays,
    isDelivered
  );

  const selectedPhotos = photos.filter((p) => p.is_selected);
  const totalPhotos = photos.length;
  const isCompleted = currentSession.status === 'closed';

  const handleCopyLinkClick = () => {
    if (isCompleted) {
      setShowLinkModal(true);
    } else {
      executeCopyLink(false);
    }
  };

  const executeCopyLink = async (isAdditional: boolean) => {
    const origin = window.location.origin;
    
    try {
      let clientLink = `${origin}/galeria/${sessionData.id}`;

      // Sempre gerar review token quando modo adicional está ativo,
      // ou quando a sessão está fechada
      if (isCompleted || isAdditional) {
        const res = await fetch(`/api/sessions/${sessionData.id}/review-token`, {
          method: 'POST',
        });
        if (res.ok) {
          const { token } = await res.json();
          clientLink = `${origin}/galeria/${sessionData.id}?token=${token}`;
          if (isAdditional) {
            clientLink += '&modo=adicional';
          }
        }
      }

      await navigator.clipboard.writeText(clientLink);
      setCopySuccess(true);
      setAdditionalMode(isAdditional);
      setShowLinkModal(false);
      setTimeout(() => setCopySuccess(false), 2000);
    } catch (err) {
      console.error('Erro ao copiar link:', err);
    }
  };

  const handleDeleteSession = async () => {
    if (!confirm('Tem certeza que deseja excluir esta sessão? Isso apagará as fotos associadas no banco de dados e a pasta do Google Drive correspondente.')) {
      return;
    }

    setIsDeleting(true);
    try {
      const response = await fetch(`/api/sessions/${sessionData.id}`, {
        method: 'DELETE',
      });

      if (!response.ok) {
        throw new Error('Falha ao excluir sessão');
      }

      router.push('/dashboard');
    } catch (error) {
      console.error('Erro ao deletar sessão:', error);
      alert('Erro ao excluir sessão do servidor.');
      setIsDeleting(false);
    }
  };

  const handleToggleDelivered = async () => {
    if (isTogglingDelivery) return;

    const prevDelivered = isDelivered;
    const prevDeliveredAt = deliveredAt;
    const nextValue = !prevDelivered;

    setIsTogglingDelivery(true);
    setIsDelivered(nextValue);
    setDeliveredAt(nextValue ? new Date().toISOString() : null);

    try {
      const response = await fetch(`/api/sessions/${sessionData.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ edited_delivered: nextValue }),
      });
      const data = await response.json();

      if (!response.ok) {
        setIsDelivered(prevDelivered);
        setDeliveredAt(prevDeliveredAt);
        alert(data.error || 'Erro ao atualizar status de entrega.');
        return;
      }

      if (data?.session) {
        setIsDelivered(Boolean(data.session.edited_delivered));
        setDeliveredAt(data.session.edited_delivered_at ?? null);
      }
    } catch (error) {
      console.error('Erro ao atualizar entrega:', error);
      setIsDelivered(prevDelivered);
      setDeliveredAt(prevDeliveredAt);
      alert('Erro de conexão ao atualizar status de entrega.');
    } finally {
      setIsTogglingDelivery(false);
    }
  };

  const handleSaveDeadline = async () => {
    const parsed = parseInt(deadlineInput, 10);
    if (!Number.isFinite(parsed) || parsed < 1) {
      alert('Informe um prazo de pelo menos 1 dia.');
      return;
    }

    setIsSavingDeadline(true);
    try {
      const response = await fetch(`/api/sessions/${sessionData.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ delivery_deadline_days: parsed }),
      });
      const data = await response.json();

      if (!response.ok) {
        alert(data.error || 'Erro ao atualizar prazo de entrega.');
        return;
      }

      setDeadlineDays(parsed);
      setIsEditingDeadline(false);
    } catch (error) {
      console.error('Erro ao atualizar prazo:', error);
      alert('Erro de conexão ao salvar prazo.');
    } finally {
      setIsSavingDeadline(false);
    }
  };

  return (
    <div className="min-h-screen bg-dark-bg text-foreground flex flex-col font-sans">
      {/* Header */}
      <header className="border-b border-dark-border bg-dark-card/50 backdrop-blur-md sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-20 flex items-center justify-between">
          <Link
            href="/dashboard"
            className="flex items-center gap-2 text-text-muted hover:text-white transition-colors text-sm cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Voltar ao painel</span>
          </Link>

          <div className="flex items-center gap-2 text-gold-premium">
            <Camera className="w-6 h-6" />
            <span className="font-serif text-xl font-bold tracking-widest uppercase">FotoSeleção</span>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-grow max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-10">
        {/* Info Grid / Session Overview */}
        <div className="bg-dark-card border border-dark-border rounded-xl p-6 lg:p-8 mb-8">
          <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-6">
            
            {/* Detalhes da Sessão */}
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-3">
                <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold uppercase tracking-wider ${
                  isCompleted 
                    ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' 
                    : 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                }`}>
                  {isCompleted ? 'Seleção concluída' : 'Aguardando seleção'}
                </span>

                <button
                  type="button"
                  role="checkbox"
                  aria-checked={isDelivered}
                  onClick={handleToggleDelivered}
                  disabled={isTogglingDelivery}
                  className={`inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-medium border transition-all cursor-pointer disabled:opacity-70 ${
                    isDelivered
                      ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-400 hover:bg-emerald-500/20'
                      : 'bg-zinc-900/70 border-dark-border text-text-muted hover:text-white hover:border-gold-premium/40'
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded flex items-center justify-center border ${
                      isDelivered
                        ? 'bg-emerald-500 border-emerald-400 text-zinc-950'
                        : 'bg-zinc-950 border-zinc-600'
                    }`}
                  >
                    {isTogglingDelivery ? (
                      <Loader2 className="w-2.5 h-2.5 animate-spin" />
                    ) : isDelivered ? (
                      <Check className="w-2.5 h-2.5 stroke-[3]" />
                    ) : null}
                  </span>
                  <span>
                    {isDelivered
                      ? `Editadas entregues${deliveredAt ? ` (${new Date(deliveredAt).toLocaleDateString('pt-BR')})` : ''}`
                      : 'Marcar editadas como entregues'}
                  </span>
                </button>
                
                {currentSession.password && (
                  <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs bg-zinc-800 text-zinc-400 border border-dark-border font-light">
                    Protegida por senha: {currentSession.password}
                  </span>
                )}
              </div>

              <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-white tracking-tight">
                {currentSession.name}
              </h1>

              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-text-muted text-sm sm:text-base font-light">
                <div className="flex items-center gap-1.5">
                  <User className="w-4 h-4 text-gold-premium" />
                  <span>Cliente: <strong className="text-white font-normal">{currentSession.client_name}</strong></span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Calendar className="w-4 h-4 text-gold-premium" />
                  <span>Data: {currentSession.session_date ? new Date(currentSession.session_date).toLocaleDateString('pt-BR', { timeZone: 'UTC' }) : '—'}</span>
                </div>
                {currentSession.selected_at && (
                  <div className="flex items-center gap-1.5">
                    <CheckSquare className="w-4 h-4 text-gold-premium" />
                    <span>Selecionadas em: <strong className="text-white font-normal">{new Date(currentSession.selected_at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</strong></span>
                  </div>
                )}

                {deadlineInfo && (
                  <div className="flex flex-wrap items-center gap-2">
                    <CalendarClock
                      className={`w-4 h-4 ${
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
                    <span>
                      Prazo:{' '}
                      <strong className="text-white font-normal">
                        {deadlineInfo.formattedDueDate}
                      </strong>{' '}
                      <span className="text-xs text-text-muted">({deadlineDays}d)</span>
                    </span>

                    {!isDelivered && (
                      <span
                        className={`text-xs px-2 py-0.5 rounded-full border ${
                          deadlineInfo.urgency === 'overdue' || deadlineInfo.urgency === 'today'
                            ? 'bg-red-500/15 text-red-300 border-red-500/40 font-semibold'
                            : deadlineInfo.urgency === 'critical'
                            ? 'bg-orange-500/15 text-orange-300 border-orange-500/35 font-semibold'
                            : deadlineInfo.urgency === 'warning'
                            ? 'bg-amber-500/15 text-amber-300 border-amber-500/30 font-medium'
                            : 'bg-zinc-900 text-text-muted border-dark-border'
                        }`}
                      >
                        {formatDeadlineCountdown(deadlineInfo.daysRemaining)}
                      </span>
                    )}

                    {isEditingDeadline ? (
                      <div className="inline-flex items-center gap-1.5">
                        <input
                          type="number"
                          min="1"
                          value={deadlineInput}
                          onChange={(e) => setDeadlineInput(e.target.value)}
                          className="w-16 bg-zinc-900 border border-dark-border rounded px-2 py-0.5 text-xs text-white focus:outline-none focus:border-gold-premium"
                        />
                        <button
                          type="button"
                          onClick={handleSaveDeadline}
                          disabled={isSavingDeadline}
                          className="px-2 py-0.5 rounded bg-gold-premium text-zinc-950 text-xs font-semibold cursor-pointer disabled:opacity-60"
                        >
                          {isSavingDeadline ? 'Salvando...' : 'Salvar'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setIsEditingDeadline(false);
                            setDeadlineInput(String(deadlineDays));
                          }}
                          className="px-2 py-0.5 rounded border border-dark-border text-xs text-text-muted hover:text-white cursor-pointer"
                        >
                          Cancelar
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setDeadlineInput(String(deadlineDays));
                          setIsEditingDeadline(true);
                        }}
                        className="text-xs text-gold-premium/80 hover:text-gold-premium underline cursor-pointer"
                      >
                        Alterar prazo
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Ações Rápidas */}
            <div className="flex flex-col gap-3 lg:self-center shrink-0 w-full sm:w-auto">
              <div className="flex flex-col sm:flex-row gap-3">
                {/* Toggle + Botão de Copiar Link agrupados */}
                <div className="flex items-stretch gap-0 rounded-lg overflow-hidden border border-dark-border">
                  <button
                    onClick={handleCopyLinkClick}
                    className={`flex items-center justify-center gap-2 px-5 py-3 font-medium text-sm transition-all cursor-pointer ${
                      copySuccess
                        ? 'bg-emerald-500/10 text-emerald-400'
                        : 'bg-zinc-900/50 hover:bg-zinc-800 text-white'
                    }`}
                  >
                    <LinkIcon className="w-4 h-4 text-gold-premium" />
                    <span>{copySuccess ? 'Link Copiado!' : 'Copiar Link da Cliente'}</span>
                  </button>

                  {/* Divisor vertical */}
                  <div className="w-px bg-dark-border" />

                  {/* Toggle Fotos Adicionais */}
                  <button
                    type="button"
                    onClick={() => setAdditionalMode((v) => !v)}
                    title={additionalMode ? 'Modo Adicional ATIVO — clique para desativar' : 'Ativar modo de Fotos Adicionais'}
                    className={`flex items-center gap-2 px-4 py-3 text-xs font-semibold transition-all cursor-pointer ${
                      additionalMode
                        ? 'bg-gold-premium/15 text-gold-premium'
                        : 'bg-zinc-900/50 hover:bg-zinc-800 text-text-muted hover:text-white'
                    }`}
                  >
                    <Plus className={`w-4 h-4 transition-transform duration-200 ${additionalMode ? 'rotate-45 text-gold-premium' : ''}`} />
                    <span className="hidden sm:inline whitespace-nowrap">
                      {additionalMode ? 'Adicional ON' : 'Adicional'}
                    </span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setShowEditModal(true)}
                  className="flex items-center justify-center gap-2 border border-dark-border bg-zinc-900/50 hover:bg-zinc-800 hover:border-gold-premium/40 text-white px-5 py-3 rounded-lg font-medium text-sm transition-all cursor-pointer"
                >
                  <Pencil className="w-4 h-4 text-gold-premium" />
                  <span>Editar Sessão</span>
                </button>

                <a
                  href={`/galeria/${sessionData.id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-center gap-2 border border-dark-border bg-zinc-900/50 hover:bg-zinc-850 text-white px-5 py-3 rounded-lg font-medium text-sm transition-all text-center"
                >
                  <ExternalLink className="w-4.5 h-4.5 text-gold-premium" />
                  <span>Visualizar Galeria</span>
                </a>

                <button
                  onClick={handleDeleteSession}
                  disabled={isDeleting}
                  className="flex items-center justify-center gap-2 border border-dark-border bg-zinc-900/50 hover:bg-red-500/10 hover:border-red-500/30 hover:text-red-400 text-text-muted px-5 py-3 rounded-lg font-medium text-sm transition-all cursor-pointer"
                >
                  <Trash2 className="w-4.5 h-4.5" />
                  <span>Excluir Sessão</span>
                </button>
              </div>

              {/* Dica contextual quando toggle está ativo */}
              {additionalMode && (
                <div className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-gold-premium/8 border border-gold-premium/20 text-gold-premium text-xs font-medium max-w-xl">
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span>O link gerado abrirá a galeria em <strong>modo adicional</strong>: fotos já selecionadas aparecem em P&B.</span>
                </div>
              )}
            </div>

          </div>

          {/* Estatísticas e Botões de Exportação */}
          <div className="mt-8 pt-8 border-t border-dark-border/40 flex flex-col md:flex-row md:items-center md:justify-between gap-6">
            
            {/* Contadores */}
            <div className="flex items-center gap-8 text-center md:text-left">
              <div>
                <span className="block text-xs font-semibold uppercase tracking-wider text-text-muted mb-1">
                  Fotos Uploaded
                </span>
                <span className="font-serif text-3xl font-bold text-white flex items-center gap-1.5 justify-center md:justify-start">
                  <ImageIcon className="w-6 h-6 text-gold-premium" />
                  {totalPhotos}
                </span>
              </div>
              <div className="border-l border-dark-border/60 pl-8">
                <span className="block text-xs font-semibold uppercase tracking-wider text-text-muted mb-1">
                  Selecionadas
                </span>
                <span className={`font-serif text-3xl font-bold flex items-center gap-1.5 justify-center md:justify-start ${
                  selectedPhotos.length > 0 ? 'text-gold-premium' : 'text-white'
                }`}>
                  <CheckSquare className="w-6 h-6" />
                  {selectedPhotos.length} / {currentSession.max_selections}
                </span>
              </div>
            </div>

            {/* Exportar Lightroom */}
            {selectedPhotos.length > 0 ? (
              <div className="flex flex-col sm:flex-row gap-3 shrink-0">
                <a
                  href={`/api/sessions/${sessionData.id}/export?format=txt`}
                  className="flex items-center justify-center gap-2 bg-gold-premium hover:bg-gold-premium-hover text-zinc-950 font-semibold px-5 py-3.5 rounded-lg transition-all duration-300 shadow-md shadow-gold-premium/15"
                >
                  <Download className="w-4.5 h-4.5" />
                  <span>Exportar .TXT (Lightroom Classic)</span>
                </a>
              </div>
            ) : (
              <div className="p-4 rounded-lg bg-zinc-900/50 border border-dark-border/40 text-xs text-text-muted max-w-md font-sans">
                💡 **Aguardando seleção da cliente:** Assim que a cliente finalizar e selecionar as fotos, os botões de exportação de arquivos para o Lightroom Classic ficarão disponíveis aqui de forma imediata.
              </div>
            )}

          </div>

        </div>

        {/* Lightroom Info Tip */}
        {selectedPhotos.length > 0 && (
          <div className="mb-8 p-4 rounded-lg bg-zinc-900/50 border border-gold-premium/15 text-xs text-text-muted leading-relaxed font-sans max-w-4xl">
            <span className="font-semibold text-gold-premium block mb-1">💡 Como usar no Adobe Lightroom Classic:</span>
            Baixe o arquivo `.txt`, copie o conteúdo completo (uma linha de nomes de arquivos com espaços). No painel esquerdo do Lightroom, acesse a pasta do ensaio. Abra o filtro de biblioteca (**Biblioteca** {`->`} **Filtro de Texto**), selecione **Nome do Arquivo** {`->`} **Contém**, e cole o texto copiado. Apenas as fotos selecionadas aparecerão no grid imediatamente!
          </div>
        )}

        {/* Grid de Fotos */}
        <div>
          <h2 className="font-serif text-2xl font-semibold text-white tracking-tight mb-6">
            Imagens no Ensaio ({photos.length})
          </h2>

          {photos.length === 0 ? (
            <div className="text-center py-16 border border-dark-border/40 rounded-xl bg-dark-card/20 text-text-muted font-sans font-light">
              Nenhuma imagem carregada nesta sessão.
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
              {photos.map((photo) => (
                <div
                  key={photo.id}
                  className={`bg-dark-card border rounded-lg overflow-hidden transition-all duration-300 relative group aspect-square ${
                    photo.is_selected 
                      ? 'border-gold-premium ring-1 ring-gold-premium' 
                      : 'border-dark-border hover:border-zinc-700'
                  }`}
                >
                  {/* Imagem */}
                  <img
                    src={`/api/photos/proxy/${photo.drive_file_id}`}
                    alt={photo.filename}
                    loading="lazy"
                    className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                  />

                  {/* Badge de Selecionado */}
                  {photo.is_selected && (
                    <div className="absolute top-2.5 right-2.5 bg-gold-premium text-zinc-950 p-1 rounded-full shadow-md z-10">
                      <Check className="w-4 h-4 stroke-[3]" />
                    </div>
                  )}

                  {/* Nome do Arquivo Overlay */}
                  <div className="absolute bottom-0 left-0 right-0 p-2.5 bg-gradient-to-t from-black/85 via-black/50 to-transparent text-[10px] sm:text-xs font-mono text-zinc-300 truncate">
                    {photo.filename}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </main>

      {/* Modal de Reabertura de Link */}
      {showLinkModal && (
        <div className="fixed inset-0 bg-black/75 z-50 flex items-center justify-center p-4">
          <div className="bg-dark-card border border-dark-border p-6 sm:p-8 rounded-2xl max-w-md w-full space-y-6 shadow-2xl relative overflow-hidden">
            <div className="absolute -top-10 -left-10 w-40 h-40 bg-gold-premium/5 rounded-full blur-3xl pointer-events-none" />
            <div className="absolute -bottom-10 -right-10 w-40 h-40 bg-gold-premium/5 rounded-full blur-3xl pointer-events-none" />

            <div className="text-center space-y-2">
              <h3 className="font-serif text-xl font-semibold text-white">Como deseja gerar o link?</h3>
              <p className="text-text-muted text-xs sm:text-sm font-light leading-relaxed">
                Esta seleção já foi finalizada. Escolha o modo de reabertura para a cliente:
              </p>
            </div>

            <div className="space-y-3">
              <button
                onClick={() => executeCopyLink(false)}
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
                onClick={() => executeCopyLink(true)}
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
              onClick={() => setShowLinkModal(false)}
              className="w-full border border-dark-border bg-zinc-900/50 hover:bg-zinc-800 text-text-muted hover:text-white font-medium py-3 rounded-lg text-sm transition-all cursor-pointer text-center"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {/* Modal de Edição de Sessão */}
      {showEditModal && (
        <EditSessionModal
          session={currentSession}
          onClose={() => setShowEditModal(false)}
          onSaved={(updatedSession) => {
            setCurrentSession((prev: Record<string, unknown>) => ({
              ...prev,
              ...updatedSession,
            }));
            if (
              typeof updatedSession.delivery_deadline_days === 'number' &&
              updatedSession.delivery_deadline_days >= 1
            ) {
              setDeadlineDays(updatedSession.delivery_deadline_days);
              setDeadlineInput(String(updatedSession.delivery_deadline_days));
            }
            router.refresh();
          }}
        />
      )}
    </div>
  );
}
