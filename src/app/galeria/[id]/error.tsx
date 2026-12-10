'use client';

import { useEffect } from 'react';
import { AlertCircle, Camera, RefreshCw } from 'lucide-react';

export default function GalleryError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('Erro ao carregar galeria:', error);
  }, [error]);

  return (
    <div className="flex-1 flex flex-col items-center justify-center bg-dark-bg min-h-screen px-4 text-center font-sans">
      <div className="max-w-sm p-8 bg-dark-card border border-dark-border rounded-2xl shadow-xl space-y-5">
        <div className="w-12 h-12 bg-red-500/10 text-red-400 rounded-full flex items-center justify-center mx-auto">
          <AlertCircle className="w-6 h-6" />
        </div>
        <h2 className="font-serif text-2xl font-semibold text-white tracking-tight">
          Erro ao carregar
        </h2>
        <p className="text-text-muted text-xs font-light leading-relaxed">
          Não foi possível carregar esta galeria no momento. Verifique sua conexão com a internet e tente novamente.
        </p>
        <button
          onClick={() => reset()}
          className="w-full bg-gold-premium hover:bg-gold-premium-hover text-zinc-950 font-medium py-3 rounded-lg text-sm transition-all cursor-pointer flex items-center justify-center gap-2"
        >
          <RefreshCw className="w-4 h-4" />
          <span>Tentar novamente</span>
        </button>
        <div className="flex items-center gap-2 text-gold-premium justify-center text-xs font-semibold pt-2">
          <Camera className="w-4 h-4" />
          <span className="tracking-widest uppercase font-serif">FotoSeleção</span>
        </div>
      </div>
    </div>
  );
}
