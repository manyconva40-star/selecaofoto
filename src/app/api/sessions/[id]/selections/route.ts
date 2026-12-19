import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await request.json();
    const { selectedPhotoIds, password, reviewToken } = body || {};

    if (!Array.isArray(selectedPhotoIds)) {
      return NextResponse.json(
        { error: 'Parâmetro selectedPhotoIds deve ser uma lista de IDs.' },
        { status: 400 }
      );
    }

    // 1. Buscar a sessão para validar acesso e status
    const { data: dbSession, error: sessionError } = await supabaseAdmin
      .from('sessions')
      .select('id, client_name, password, status, review_token')
      .eq('id', id)
      .single();

    if (sessionError || !dbSession) {
      return NextResponse.json(
        { error: 'Sessão não encontrada.' },
        { status: 404 }
      );
    }

    // 2. Validar senha se a sessão for protegida
    if (dbSession.password) {
      const providedPassword = typeof password === 'string' ? password.trim() : '';
      if (dbSession.password.trim() !== providedPassword) {
        return NextResponse.json(
          { error: 'Acesso negado. Senha incorreta.' },
          { status: 403 }
        );
      }
    }

    // 3. Permitir salvar rascunho enquanto a sessão estiver aberta (ou com reviewToken válido)
    const isReview =
      typeof reviewToken === 'string' &&
      reviewToken !== '' &&
      dbSession.review_token !== null &&
      reviewToken === dbSession.review_token;

    if (dbSession.status === 'closed' && !isReview) {
      return NextResponse.json(
        { error: 'Esta seleção já foi finalizada anteriormente.' },
        { status: 400 }
      );
    }

    // 4. Deduplicar e validar que todos os IDs pertencem a esta sessão
    const requestedIds = Array.from(
      new Set(selectedPhotoIds.filter((pid: unknown): pid is string => typeof pid === 'string' && pid.trim() !== ''))
    );

    let validPhotoIds: string[] = [];
    if (requestedIds.length > 0) {
      const { data: sessionPhotos, error: photosError } = await supabaseAdmin
        .from('photos')
        .select('id')
        .eq('session_id', id)
        .in('id', requestedIds);

      if (photosError) {
        console.error('Erro ao validar fotos da sessão:', photosError);
        return NextResponse.json(
          { error: 'Erro ao validar as fotos selecionadas.' },
          { status: 500 }
        );
      }

      validPhotoIds = (sessionPhotos || []).map((p: { id: string }) => p.id);
    }

    // 5. Buscar seleções atuais para aplicar apenas a diferença (evita perda em falha parcial)
    const { data: existingSelections, error: existingError } = await supabaseAdmin
      .from('selections')
      .select('photo_id')
      .eq('session_id', id);

    if (existingError) {
      console.error('Erro ao consultar seleções atuais:', existingError);
      return NextResponse.json(
        { error: 'Erro ao salvar progresso da seleção.' },
        { status: 500 }
      );
    }

    const existingSet = new Set((existingSelections || []).map((s: { photo_id: string }) => s.photo_id));
    const nextSet = new Set(validPhotoIds);

    const toInsert = validPhotoIds.filter((photoId) => !existingSet.has(photoId));
    const toDelete = Array.from(existingSet).filter((photoId) => !nextSet.has(photoId));

    if (toInsert.length > 0) {
      const rows = toInsert.map((photoId) => ({
        session_id: id,
        photo_id: photoId,
        client_name: dbSession.client_name,
      }));

      const { error: insertError } = await supabaseAdmin
        .from('selections')
        .insert(rows);

      if (insertError) {
        console.error('Erro ao inserir seleções parciais:', insertError);
        return NextResponse.json(
          { error: 'Erro ao salvar progresso das fotos selecionadas.' },
          { status: 500 }
        );
      }
    }

    if (toDelete.length > 0) {
      const { error: deleteError } = await supabaseAdmin
        .from('selections')
        .delete()
        .eq('session_id', id)
        .in('photo_id', toDelete);

      if (deleteError) {
        console.error('Erro ao remover seleções desmarcadas:', deleteError);
        return NextResponse.json(
          { error: 'Erro ao atualizar fotos desmarcadas.' },
          { status: 500 }
        );
      }
    }

    return NextResponse.json({
      success: true,
      selectedPhotoIds: validPhotoIds,
      count: validPhotoIds.length,
    });
  } catch (error: unknown) {
    console.error('Erro no endpoint PUT /api/sessions/[id]/selections:', error);
    const message =
      error instanceof Error ? error.message : 'Erro interno ao salvar progresso.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
