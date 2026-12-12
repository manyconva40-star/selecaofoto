'use client';

import { useState, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useSession, signIn } from 'next-auth/react';
import Link from 'next/link';
import { 
  Camera, ArrowLeft, Upload, FileImage, 
  Trash2, Plus, Loader2, CheckCircle2, 
  AlertCircle, ShieldAlert, RefreshCw, Clock 
} from 'lucide-react';
import { resizeImageIfNeeded } from '@/utils/resizeImage';
import { addDaysToDateString } from '@/utils/deliveryDeadline';

interface UploadQueueItem {
  file: File;
  status: 'pending' | 'uploading' | 'success' | 'error';
  progress: number;
  errorMsg?: string;
}

export default function NovaSessaoPage() {
  const { data: session, status: authStatus } = useSession();
  const router = useRouter();
  
  const [formData, setFormData] = useState({
    name: '',
    client_name: '',
    date: new Date().toISOString().split('T')[0],
    max_photos: '30',
    delivery_deadline_days: '30',
    password: '',
  });

  const [uploadQueue, setUploadQueue] = useState<UploadQueueItem[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [currentUploadIndex, setCurrentUploadIndex] = useState<number | null>(null);
  const [globalProgress, setGlobalProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [needsDriveReconnect, setNeedsDriveReconnect] = useState(false);
  const [isReconnecting, setIsReconnecting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [createdSessionId, setCreatedSessionId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreview, setCoverPreview] = useState<string | null>(null);
  const [coverPositionY, setCoverPositionY] = useState(50);
  const [isDraggingCover, setIsDraggingCover] = useState(false);
  const dragStartY = useRef<number>(0);
  const dragStartPos = useRef<number>(50);
  const coverPreviewRef = useRef<HTMLDivElement>(null);

  const handleCoverDragStart = (clientY: number) => {
    if (!coverPreviewRef.current) return;
    setIsDraggingCover(true);
    dragStartY.current = clientY;
    dragStartPos.current = coverPositionY;
  };

  const handleCoverDragMove = (clientY: number) => {
    if (!isDraggingCover || !coverPreviewRef.current) return;
    const containerHeight = coverPreviewRef.current.getBoundingClientRect().height;
    if (containerHeight === 0) return;
    const deltaY = clientY - dragStartY.current;
    const deltaPercent = (deltaY / containerHeight) * 100;
    const newPos = Math.max(0, Math.min(100, Math.round(dragStartPos.current - deltaPercent)));
    setCoverPositionY(newPos);
  };

  const handleCoverDragEnd = () => {
    setIsDraggingCover(false);
  };

  const handleCoverChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      if (!file.type.startsWith('image/')) {
        alert('Por favor, selecione uma imagem para a capa.');
        return;
      }
      setCoverFile(file);
      setCoverPreview(URL.createObjectURL(file));
      setCoverPositionY(50);
    }
  };

  const handleRemoveCover = () => {
    setCoverFile(null);
    setCoverPositionY(50);
    if (coverPreview) {
      URL.revokeObjectURL(coverPreview);
      setCoverPreview(null);
    }
  };

  const isAuthErrorPayload = (data: any) =>
    data?.code === 'INSUFFICIENT_DRIVE_SCOPE' ||
    data?.code === 'AUTH_EXPIRED' ||
    data?.code === 'AUTH_REQUIRED' ||
    String(data?.error || '').toLowerCase().includes('insufficient authentication scopes');

  const handleReconnectGoogle = async () => {
    setIsReconnecting(true);
    try {
      await signIn(
        'google',
        { callbackUrl: '/dashboard/nova-sessao' },
        { prompt: 'consent select_account' }
      );
    } catch (e) {
      console.error('Erro ao reconectar Google:', e);
      setIsReconnecting(false);
    }
  };

  const sessionHasDriveIssue =
    Boolean(session) &&
    ((session as any)?.hasDriveScope !== true ||
      (session as any)?.error === 'RefreshAccessTokenError');

  // Redireciona se não estiver logado
  if (authStatus === 'unauthenticated') {
    router.push('/login');
    return null;
  }

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      addFilesToQueue(Array.from(e.target.files));
    }
  };

  const addFilesToQueue = (files: File[]) => {
    // Filtrar apenas imagens
    const imageFiles = files.filter((file) => file.type.startsWith('image/'));
    
    if (imageFiles.length === 0) {
      alert('Por favor, selecione apenas arquivos de imagem.');
      return;
    }

    const newItems = imageFiles.map((file) => ({
      file,
      status: 'pending' as const,
      progress: 0,
    }));

    setUploadQueue((prev) => [...prev, ...newItems]);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    if (e.dataTransfer.files) {
      addFilesToQueue(Array.from(e.dataTransfer.files));
    }
  };

  const handleRemoveFromQueue = (index: number) => {
    setUploadQueue((prev) => prev.filter((_, i) => i !== index));
  };

  const handleClearQueue = () => {
    setUploadQueue([]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (uploadQueue.length === 0) {
      setError('Por favor, adicione pelo menos uma foto antes de criar a sessão.');
      return;
    }

    setIsSubmitting(true);
    setError(null);
    setNeedsDriveReconnect(false);
    setGlobalProgress(0);

    try {
      // 1. Criar a sessão no banco e pasta no Drive
      const sessionResponse = await fetch('/api/sessions/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
      });

      if (!sessionResponse.ok) {
        const errData = await sessionResponse.json();
        if (isAuthErrorPayload(errData)) {
          setNeedsDriveReconnect(true);
        }
        throw new Error(errData.error || 'Erro ao criar sessão.');
      }

      const createdSession = await sessionResponse.json();
      setCreatedSessionId(createdSession.id);

      // 1.5. Fazer upload da foto de capa se houver
      if (coverFile) {
        try {
          const resizedCover = await resizeImageIfNeeded(coverFile, 1600);
          const coverFormData = new FormData();
          coverFormData.append('file', resizedCover);
          coverFormData.append('sessionId', createdSession.id);
          coverFormData.append('isCover', 'true');
          coverFormData.append('coverPositionY', coverPositionY.toString());

          const coverResponse = await fetch('/api/photos/upload', {
            method: 'POST',
            body: coverFormData,
          });

          if (!coverResponse.ok) {
            const coverErr = await coverResponse.json();
            if (isAuthErrorPayload(coverErr)) {
              setNeedsDriveReconnect(true);
            }
            throw new Error(coverErr.error || 'Erro no upload da foto de capa.');
          }
        } catch (coverError: any) {
          console.error('Erro ao subir foto de capa:', coverError);
          throw new Error(`Erro ao enviar foto de capa: ${coverError.message}`);
        }
      }

      // 2. Fazer upload das fotos uma a uma com redimensionamento
      const totalFiles = uploadQueue.length;
      let completedCount = 0;

      for (let i = 0; i < totalFiles; i++) {
        setCurrentUploadIndex(i);
        setUploadQueue((prev) => {
          const updated = [...prev];
          updated[i].status = 'uploading';
          return updated;
        });

        const item = uploadQueue[i];

        try {
          // A: Redimensionar no cliente se ativado/necessário
          const resizedFile = await resizeImageIfNeeded(item.file, 1200);

          // B: Preparar FormData
          const uploadFormData = new FormData();
          uploadFormData.append('file', resizedFile);
          uploadFormData.append('sessionId', createdSession.id);

          // C: Fazer upload com XMLHttpRequest para monitorar progresso se quiséssemos, 
          // mas como o upload é rápido (devido ao redimensionamento de 150KB), podemos usar fetch padrão
          const uploadResponse = await fetch('/api/photos/upload', {
            method: 'POST',
            body: uploadFormData,
          });

          if (!uploadResponse.ok) {
            const uploadErr = await uploadResponse.json();
            if (isAuthErrorPayload(uploadErr)) {
              setNeedsDriveReconnect(true);
              throw Object.assign(new Error(uploadErr.error || 'Permissão do Google Drive necessária.'), {
                isFatalAuth: true,
              });
            }
            throw new Error(uploadErr.error || 'Erro no upload.');
          }

          completedCount++;
          setUploadQueue((prev) => {
            const updated = [...prev];
            updated[i].status = 'success';
            updated[i].progress = 100;
            return updated;
          });
        } catch (fileError: any) {
          console.error(`Erro ao subir arquivo ${item.file.name}:`, fileError);
          setUploadQueue((prev) => {
            const updated = [...prev];
            updated[i].status = 'error';
            updated[i].errorMsg = fileError.message || 'Erro no envio';
            return updated;
          });
          if (fileError?.isFatalAuth) {
            throw fileError;
          }
        }

        // Atualizar progresso global
        setGlobalProgress(Math.round((completedCount / totalFiles) * 100));
      }

      if (completedCount === 0) {
        throw new Error('Nenhuma foto pôde ser enviada. Verifique a conexão e tente novamente.');
      }

      setIsSuccess(true);
    } catch (err: any) {
      console.error('Erro na criação da sessão:', err);
      setError(err.message || 'Ocorreu um erro ao criar a sessão.');
    } finally {
      setIsSubmitting(false);
      setCurrentUploadIndex(null);
    }
  };

  return (
    <div className="min-h-screen bg-dark-bg text-foreground flex flex-col font-sans">
      {/* Header */}
      <header className="border-b border-dark-border bg-dark-card/50 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-20 flex items-center justify-between">
          <Link
            href="/dashboard"
            className="flex items-center gap-2 text-text-muted hover:text-white transition-colors text-sm cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Voltar ao painel</span>
          </Link>

          <div className="flex items-center gap-2 text-gold-premium">
            <Camera className="w-5 h-5" />
            <span className="font-serif text-lg font-bold tracking-widest uppercase">FotoSeleção</span>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="flex-grow max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-10">
        
        {isSuccess ? (
          // Tela de Sucesso
          <div className="max-w-md mx-auto text-center py-16 px-6 bg-dark-card border border-dark-border rounded-2xl shadow-xl">
            <CheckCircle2 className="w-16 h-16 text-emerald-500 mx-auto mb-6" />
            <h2 className="font-serif text-3xl font-semibold text-white tracking-tight mb-3">Sessão Criada!</h2>
            <p className="text-text-muted text-sm leading-relaxed font-light mb-8">
              A sessão para <strong>{formData.client_name}</strong> foi configurada com sucesso.
              As fotos estão salvas na pasta correspondente do seu Google Drive.
            </p>
            <div className="flex flex-col gap-3">
              <button
                onClick={() => {
                  const origin = window.location.origin;
                  navigator.clipboard.writeText(`${origin}/galeria/${createdSessionId}`);
                  alert('Link copiado com sucesso!');
                }}
                className="w-full bg-gold-premium hover:bg-gold-premium-hover text-zinc-950 font-medium py-3 rounded-lg transition-all cursor-pointer"
              >
                Copiar Link da Cliente
              </button>
              <Link
                href="/dashboard"
                className="w-full border border-dark-border bg-zinc-900/50 hover:bg-zinc-800 text-white font-medium py-3 rounded-lg text-sm transition-all text-center"
              >
                Ir para o Painel
              </Link>
            </div>
          </div>
        ) : (
          // Formulário e Upload
          <form onSubmit={handleSubmit} className="flex flex-col lg:flex-row gap-8">
            {/* Lado Esquerdo - Detalhes da Sessão */}
            <div className="flex-1 bg-dark-card border border-dark-border rounded-xl p-6 lg:p-8 flex flex-col justify-between">
              <div>
                <h2 className="font-serif text-2xl font-semibold text-white tracking-tight mb-2">
                  Nova Sessão
                </h2>
                <p className="text-text-muted text-sm font-light mb-8">
                  Preencha os dados da sessão antes de selecionar as fotos para envio.
                </p>

                <div className="space-y-5">
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-text-muted mb-2">
                      Nome da Cliente
                    </label>
                    <input
                      type="text"
                      name="client_name"
                      required
                      placeholder="Ex: Maria Carolina"
                      value={formData.client_name}
                      onChange={handleInputChange}
                      disabled={isSubmitting}
                      className="w-full bg-zinc-900 border border-dark-border rounded-lg px-4 py-3 text-sm focus:outline-none focus:border-gold-premium text-white transition-colors"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold uppercase tracking-wider text-text-muted mb-2">
                        Data da Sessão
                      </label>
                      <input
                        type="date"
                        name="date"
                        required
                        value={formData.date}
                        onChange={handleInputChange}
                        disabled={isSubmitting}
                        className="w-full bg-zinc-900 border border-dark-border rounded-lg px-4 py-3 text-sm focus:outline-none focus:border-gold-premium text-white transition-colors"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold uppercase tracking-wider text-text-muted mb-2">
                        Fotos do Pacote Contratado
                      </label>
                      <input
                        type="number"
                        name="max_photos"
                        required
                        min="1"
                        value={formData.max_photos}
                        onChange={handleInputChange}
                        disabled={isSubmitting}
                        className="w-full bg-zinc-900 border border-dark-border rounded-lg px-4 py-3 text-sm focus:outline-none focus:border-gold-premium text-white transition-colors"
                      />
                      <p className="text-text-muted text-[10px] mt-1.5 font-light leading-snug">
                        Quantidade inclusa no pacote. Fotos extras têm acréscimo.
                      </p>
                    </div>
                  </div>

                  {/* Prazo de Entrega */}
                  <div className="p-4 rounded-xl bg-zinc-900/50 border border-dark-border/80 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <label className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-text-muted">
                        <Clock className="w-3.5 h-3.5 text-gold-premium" />
                        <span>Prazo de Entrega (dias após o ensaio)</span>
                      </label>
                      {(() => {
                        const daysNum = parseInt(formData.delivery_deadline_days, 10);
                        const previewDate =
                          Number.isFinite(daysNum) && daysNum >= 1
                            ? addDaysToDateString(formData.date, daysNum)
                            : null;
                        return previewDate ? (
                          <span className="text-xs text-gold-premium font-medium">
                            Entrega até: {previewDate.toLocaleDateString('pt-BR')}
                          </span>
                        ) : null;
                      })()}
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                      <div className="relative w-full sm:w-32 shrink-0">
                        <input
                          type="number"
                          name="delivery_deadline_days"
                          required
                          min="1"
                          value={formData.delivery_deadline_days}
                          onChange={handleInputChange}
                          disabled={isSubmitting}
                          className="w-full bg-zinc-900 border border-dark-border rounded-lg px-3.5 py-2.5 pr-12 text-sm focus:outline-none focus:border-gold-premium text-white transition-colors"
                        />
                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-text-muted pointer-events-none">
                          dias
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {[
                          { label: 'Urgente (3d)', value: '3' },
                          { label: '7 dias', value: '7' },
                          { label: '15 dias', value: '15' },
                          { label: 'Padrão (30d)', value: '30' },
                        ].map((preset) => {
                          const isActive = formData.delivery_deadline_days === preset.value;
                          return (
                            <button
                              key={preset.value}
                              type="button"
                              disabled={isSubmitting}
                              onClick={() =>
                                setFormData((prev) => ({
                                  ...prev,
                                  delivery_deadline_days: preset.value,
                                }))
                              }
                              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                                isActive
                                  ? 'bg-gold-premium/15 border-gold-premium/50 text-gold-premium'
                                  : 'bg-zinc-900 border-dark-border text-text-muted hover:text-white hover:border-zinc-700'
                              }`}
                            >
                              {preset.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <p className="text-text-muted text-[11px] font-light leading-snug">
                      Padrão de 30 dias a partir da data do ensaio. Ajuste para prazos menores em casos de taxa de urgência.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-text-muted mb-2">
                      Senha de Acesso (Opcional)
                    </label>
                    <input
                      type="text"
                      name="password"
                      placeholder="Deixe em branco para acesso sem senha"
                      value={formData.password}
                      onChange={handleInputChange}
                      disabled={isSubmitting}
                      className="w-full bg-zinc-900 border border-dark-border rounded-lg px-4 py-3 text-sm focus:outline-none focus:border-gold-premium text-white transition-colors"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-text-muted mb-2">
                      Foto de Capa da Galeria (Opcional)
                    </label>
                    <input
                      type="file"
                      ref={coverInputRef}
                      accept="image/*"
                      onChange={handleCoverChange}
                      disabled={isSubmitting}
                      className="hidden"
                    />
                    
                    {coverPreview ? (
                      <div
                        ref={coverPreviewRef}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          handleCoverDragStart(e.clientY);
                        }}
                        onMouseMove={(e) => {
                          handleCoverDragMove(e.clientY);
                        }}
                        onMouseUp={handleCoverDragEnd}
                        onMouseLeave={handleCoverDragEnd}
                        onTouchStart={(e) => {
                          handleCoverDragStart(e.touches[0].clientY);
                        }}
                        onTouchMove={(e) => {
                          handleCoverDragMove(e.touches[0].clientY);
                        }}
                        onTouchEnd={handleCoverDragEnd}
                        className={`relative rounded-lg overflow-hidden border border-dark-border bg-zinc-900 aspect-video group select-none ${
                          isDraggingCover ? 'cursor-grabbing' : 'cursor-grab'
                        }`}
                      >
                        <img
                          src={coverPreview}
                          alt="Previa da capa"
                          draggable={false}
                          onContextMenu={(e) => e.preventDefault()}
                          className="w-full h-full object-cover pointer-events-none select-none"
                          style={{ objectPosition: `center ${coverPositionY}%` }}
                        />
                        <div className="absolute bottom-2 left-2 bg-black/60 backdrop-blur-md px-2.5 py-1 rounded text-[10px] text-zinc-300 pointer-events-none uppercase tracking-wider font-semibold">
                          Posicionamento: {coverPositionY}% (Arraste verticalmente)
                        </div>
                        <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              coverInputRef.current?.click();
                            }}
                            className="bg-zinc-900/80 hover:bg-zinc-950 text-white p-2.5 rounded-lg text-xs font-medium border border-dark-border cursor-pointer transition-colors"
                          >
                            Alterar
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRemoveCover();
                            }}
                            className="bg-red-950/80 hover:bg-red-900 text-red-400 p-2.5 rounded-lg text-xs font-medium border border-red-500/20 cursor-pointer transition-colors flex items-center gap-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Remover</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div
                        onClick={() => !isSubmitting && coverInputRef.current?.click()}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => {
                          e.preventDefault();
                          const file = e.dataTransfer.files[0];
                          if (file && file.type.startsWith('image/')) {
                            setCoverFile(file);
                            setCoverPreview(URL.createObjectURL(file));
                          }
                        }}
                        className={`w-full border border-dashed border-dark-border hover:border-gold-premium/50 rounded-lg p-5 flex flex-col items-center justify-center text-center transition-all duration-300 bg-zinc-900/20 hover:bg-zinc-900/40 ${isSubmitting ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
                      >
                        <Upload className="w-6 h-6 text-gold-premium/70 mb-2" />
                        <span className="text-white text-xs font-medium block">
                          Clique ou arraste a foto de capa
                        </span>
                        <span className="text-text-muted text-[10px] font-light mt-1">
                          Formato horizontal recomendado. Imagem de boas-vindas da galeria.
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {(sessionHasDriveIssue || error) && (
                <div className="mt-6 space-y-3 p-4 rounded-lg bg-red-500/10 border border-red-500/25 text-red-400 text-sm leading-relaxed">
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                    <div>
                      <p>
                        {error ||
                          ((session as any)?.error === 'RefreshAccessTokenError'
                            ? 'Sua sessão do Google expirou. Reconecte sua conta para continuar.'
                            : 'Sua conta está sem permissão de acesso ao Google Drive. Reconecte e marque a caixinha de autorização do Google Drive.')}
                      </p>
                      {(needsDriveReconnect || sessionHasDriveIssue) && (
                        <p className="text-xs text-amber-300/90 mt-2">
                          Importante: na tela do Google, marque a caixinha que permite criar/enviar arquivos no Google Drive.
                        </p>
                      )}
                    </div>
                  </div>
                  {(needsDriveReconnect || sessionHasDriveIssue) && (
                    <button
                      type="button"
                      onClick={handleReconnectGoogle}
                      disabled={isReconnecting}
                      className="w-full flex items-center justify-center gap-2 bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold py-2.5 px-4 rounded-lg text-xs transition-all cursor-pointer disabled:opacity-60"
                    >
                      <RefreshCw className={`w-4 h-4 ${isReconnecting ? 'animate-spin' : ''}`} />
                      <span>
                        {isReconnecting
                          ? 'Redirecionando para o Google...'
                          : 'Reconectar Conta Google (Autorizar Drive)'}
                      </span>
                    </button>
                  )}
                </div>
              )}

              {/* Botão de Envio */}
              {!isSubmitting && (
                <button
                  type="submit"
                  className="mt-8 w-full bg-gold-premium hover:bg-gold-premium-hover text-zinc-950 font-semibold py-3.5 rounded-lg transition-all duration-300 shadow-md shadow-gold-premium/15 hover:shadow-gold-premium/30 cursor-pointer active:scale-98"
                >
                  Criar Sessão e Enviar Fotos
                </button>
              )}
            </div>

            {/* Lado Direito - Área de Upload */}
            <div className="flex-1 bg-dark-card border border-dark-border rounded-xl p-6 lg:p-8 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-6">
                  <h3 className="font-serif text-xl font-semibold text-white">
                    Fotos do Preview ({uploadQueue.length})
                  </h3>
                  {uploadQueue.length > 0 && !isSubmitting && (
                    <button
                      type="button"
                      onClick={handleClearQueue}
                      className="text-xs text-text-muted hover:text-red-400 transition-colors flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Limpar lista</span>
                    </button>
                  )}
                </div>

                {/* Área Drag and Drop */}
                {!isSubmitting && (
                  <div
                    onDragOver={handleDragOver}
                    onDrop={handleDrop}
                    onClick={() => fileInputRef.current?.click()}
                    className="border-2 border-dashed border-dark-border hover:border-gold-premium rounded-xl p-8 flex flex-col items-center justify-center text-center cursor-pointer transition-all duration-300 bg-zinc-900/35 hover:bg-zinc-900/60 min-h-[180px]"
                  >
                    <input
                      type="file"
                      ref={fileInputRef}
                      multiple
                      accept="image/*"
                      onChange={handleFileChange}
                      className="hidden"
                    />
                    <Upload className="w-10 h-10 text-gold-premium mb-3" />
                    <span className="text-white text-sm font-medium block mb-1">
                      Arraste as fotos aqui ou clique para selecionar
                    </span>
                    <span className="text-text-muted text-xs font-light max-w-xs leading-relaxed">
                      Selecione previews em JPG ou PNG. Redimensionamento inteligente automático para 1200px ativado para uploads instantâneos.
                    </span>
                  </div>
                )}

                {/* Progresso de Upload Global */}
                {isSubmitting && (
                  <div className="p-5 border border-dark-border rounded-xl bg-zinc-900/60 mb-6 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold uppercase tracking-wider text-gold-premium">
                        Criando pasta no Google Drive & Enviando arquivos...
                      </span>
                      <span className="text-sm font-bold text-white">{globalProgress}%</span>
                    </div>
                    <div className="w-full bg-zinc-800 h-2.5 rounded-full overflow-hidden">
                      <div 
                        className="bg-gold-premium h-full transition-all duration-300"
                        style={{ width: `${globalProgress}%` }}
                      />
                    </div>
                    <p className="text-xs text-text-muted font-light leading-relaxed">
                      Aguarde enquanto os arquivos são processados, redimensionados e enviados de forma segura diretamente para o seu Google Drive.
                    </p>
                  </div>
                )}

                {/* Fila de arquivos */}
                <div className="mt-6 space-y-3.5 max-h-[350px] overflow-y-auto pr-1">
                  {uploadQueue.map((item, index) => {
                    const isUploading = item.status === 'uploading';
                    const isSuccess = item.status === 'success';
                    const isError = item.status === 'error';

                    return (
                      <div 
                        key={index} 
                        className={`flex items-center justify-between p-3.5 rounded-lg border text-sm transition-all duration-200 ${
                          isUploading ? 'border-gold-premium/40 bg-gold-premium/5' :
                          isSuccess ? 'border-emerald-500/30 bg-emerald-500/5' :
                          isError ? 'border-red-500/35 bg-red-500/5' :
                          'border-dark-border/80 bg-zinc-900/20'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <FileImage className={`w-5 h-5 shrink-0 ${
                            isUploading ? 'text-gold-premium animate-pulse' :
                            isSuccess ? 'text-emerald-400' :
                            isError ? 'text-red-400' :
                            'text-text-muted'
                          }`} />
                          <div className="min-w-0">
                            <span className="text-white block font-medium truncate text-xs sm:text-sm">
                              {item.file.name}
                            </span>
                            <span className="text-text-muted text-[10px] sm:text-xs">
                              {(item.file.size / 1024 / 1024).toFixed(2)} MB
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-3 shrink-0">
                          {isUploading && (
                            <span className="text-gold-premium text-xs flex items-center gap-1 font-medium">
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>Enviando...</span>
                            </span>
                          )}
                          {isSuccess && (
                            <span className="text-emerald-400 text-xs font-semibold flex items-center gap-1">
                              <span>Pronto</span>
                            </span>
                          )}
                          {isError && (
                            <span className="text-red-400 text-xs font-medium flex items-center gap-1" title={item.errorMsg}>
                              <span>Erro</span>
                            </span>
                          )}
                          {!isSubmitting && !isSuccess && (
                            <button
                              type="button"
                              onClick={() => handleRemoveFromQueue(index)}
                              className="p-1 rounded text-text-muted hover:text-red-400 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {uploadQueue.length === 0 && (
                    <div className="text-center py-12 text-text-muted text-sm font-light">
                      Nenhuma foto selecionada.
                    </div>
                  )}
                </div>
              </div>
            </div>
          </form>
        )}
      </main>
    </div>
  );
}
