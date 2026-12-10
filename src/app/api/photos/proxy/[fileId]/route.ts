import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const ALLOWED_SIZES = new Set(['w400', 'w600', 'w1200']);

async function fetchWithTimeout(url: string, timeoutMs = 15000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
      redirect: 'follow',
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ fileId: string }> }
) {
  try {
    const { fileId } = await params;

    if (!fileId) {
      return new NextResponse('File ID obrigatório.', { status: 400 });
    }

    const { searchParams } = new URL(request.url);
    const requestedSize = searchParams.get('sz') || 'w1200';
    const size = ALLOWED_SIZES.has(requestedSize) ? requestedSize : 'w1200';

    // Como as imagens foram marcadas como públicas (role: reader, type: anyone) durante o upload,
    // usamos o endpoint de miniaturas (thumbnail) do Google Drive.
    const url = `https://drive.google.com/thumbnail?id=${encodeURIComponent(fileId)}&sz=${size}`;

    let response = await fetchWithTimeout(url);

    // Fallback: se o endpoint de miniatura falhar por qualquer motivo, tenta a URL uc
    if (!response.ok) {
      console.warn(`Falha ao buscar miniatura do Drive (Status: ${response.status}). Tentando export/download fallback...`);
      const fallbackUrl = `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`;
      response = await fetchWithTimeout(fallbackUrl);
    }

    if (!response.ok) {
      console.error(`Falha ao buscar imagem do Drive em ambos os endpoints (Status: ${response.status})`);
      return new NextResponse('Imagem inacessível.', { status: response.status });
    }

    const buffer = await response.arrayBuffer();
    const contentType = response.headers.get('content-type') || 'image/jpeg';

    return new NextResponse(buffer, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=604800',
      },
    });
  } catch (error) {
    console.error('Erro no proxy público de imagem:', error);
    return new NextResponse('Erro ao carregar imagem.', { status: 500 });
  }
}
