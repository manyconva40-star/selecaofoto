import { getSessionById } from '@/lib/db';
import ClientGallery from '@/components/ClientGallery';
import { Camera, AlertCircle } from 'lucide-react';

export const revalidate = 0; // Evita cache

interface PageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ token?: string; modo?: string }>;
}

/**
 * Converte URLs diretas do Google Drive para o proxy local, mantendo o parâmetro `pos` da capa.
 */
function normalizeCoverUrl(coverUrl?: string | null): string | undefined {
  if (!coverUrl) return undefined;
  try {
    const parsed = new URL(coverUrl);
    if (parsed.hostname.includes('drive.google.com')) {
      const fileId = parsed.searchParams.get('id');
      if (fileId) {
        const pos = parsed.searchParams.get('pos');
        return `/api/photos/proxy/${encodeURIComponent(fileId)}?sz=w1200${pos ? `&pos=${encodeURIComponent(pos)}` : ''}`;
      }
    }
  } catch {
    // Mantém URL relativa ou inválida sem alterar
  }
  return coverUrl;
}

export default async function ClientGalleryPage({ params, searchParams }: PageProps) {
  const { id } = await params;
  const { token, modo } = await searchParams;

  const dbSession = await getSessionById(id);

  if (!dbSession) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center bg-dark-bg min-h-screen px-4 text-center font-sans">
        <div className="max-w-sm p-8 bg-dark-card border border-dark-border rounded-2xl shadow-xl space-y-5">
          <div className="w-12 h-12 bg-red-500/10 text-red-400 rounded-full flex items-center justify-center mx-auto">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h2 className="font-serif text-2xl font-semibold text-white tracking-tight">Link Inválido</h2>
          <p className="text-text-muted text-xs font-light leading-relaxed">
            A galeria que você está tentando acessar não existe ou o link expirou. Verifique com o seu fotógrafo se o link está correto.
          </p>
          <div className="flex items-center gap-2 text-gold-premium justify-center text-xs font-semibold pt-4">
            <Camera className="w-4 h-4" />
            <span className="tracking-widest uppercase font-serif">FotoSeleção</span>
          </div>
        </div>
      </div>
    );
  }

  // Verificar se o token de revisão é válido (permite reabrir sessão fechada)
  const isReopened =
    Boolean(token && dbSession.review_token && token === dbSession.review_token);

  // Sanitizar o objeto da sessão para a galeria pública, informando apenas se possui senha
  const sanitizedSession = {
    id: dbSession.id,
    client_name: dbSession.client_name,
    date: dbSession.session_date || new Date().toISOString().split('T')[0],
    max_photos: dbSession.max_selections ?? 0,
    hasPassword: dbSession.password !== null && dbSession.password !== '',
    status: (isReopened ? 'active' : dbSession.status) || 'active',
    photographer_id: dbSession.photographer_id,
    reviewToken: isReopened ? token : undefined,
    cover_image_url: normalizeCoverUrl(dbSession.cover_image_url),
    photographer_name: dbSession.photographer_name || undefined,
    isAdditionalMode: isReopened && modo === 'adicional',
  };

  return <ClientGallery session={sanitizedSession} />;
}

