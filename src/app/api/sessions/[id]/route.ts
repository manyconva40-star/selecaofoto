import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { supabaseAdmin } from '@/lib/supabase';
import { getDriveClient, deleteFolderFromDrive } from '@/lib/googleDrive';
import { readLocalDb, writeLocalDb } from '@/lib/db';

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;

    const session = await getServerSession(authOptions);
    if (!session || !session.user || !session.user.email) {
      return NextResponse.json(
        { error: 'Não autorizado. Faça login com sua conta Google.' },
        { status: 401 }
      );
    }

    const body = await request.json();
    if (typeof body?.edited_delivered !== 'boolean') {
      return NextResponse.json(
        { error: 'Parâmetro edited_delivered inválido. Informe true ou false.' },
        { status: 400 }
      );
    }

    const editedDelivered = body.edited_delivered;
    const editedDeliveredAt = editedDelivered ? new Date().toISOString() : null;

    const { data: dbSession, error: sessionError } = await supabaseAdmin
      .from('sessions')
      .select('id, photographer_id')
      .eq('id', id)
      .single();

    if (sessionError || !dbSession) {
      return NextResponse.json(
        { error: 'Sessão não encontrada.' },
        { status: 404 }
      );
    }

    if (dbSession.photographer_id !== session.user.email) {
      return NextResponse.json(
        { error: 'Acesso negado. Você não é o proprietário desta sessão.' },
        { status: 403 }
      );
    }

    const { data: updatedSession, error: updateError } = await supabaseAdmin
      .from('sessions')
      .update({
        edited_delivered: editedDelivered,
        edited_delivered_at: editedDeliveredAt,
      })
      .eq('id', id)
      .select('id, edited_delivered, edited_delivered_at')
      .single();

    if (updateError) {
      console.error('Erro ao atualizar entrega no Supabase:', updateError);
      const isMissingColumn =
        updateError.code === 'PGRST204' ||
        updateError.code === '42703' ||
        updateError.message?.includes('edited_delivered');

      if (isMissingColumn) {
        return NextResponse.json(
          {
            error:
              'As colunas de entrega ainda não existem no Supabase. Execute o script supabase/add_edited_delivered.sql no SQL Editor do Supabase.',
            code: 'MISSING_MIGRATION',
          },
          { status: 500 }
        );
      }

      return NextResponse.json(
        { error: 'Erro ao atualizar status de entrega no banco de dados.' },
        { status: 500 }
      );
    }

    // Atualizar cache local se existir
    const local = readLocalDb();
    const localIdx = local.sessions.findIndex((s) => s.id === id);
    if (localIdx >= 0) {
      local.sessions[localIdx] = {
        ...local.sessions[localIdx],
        edited_delivered: editedDelivered,
        edited_delivered_at: editedDeliveredAt,
      };
      writeLocalDb(local);
    }

    return NextResponse.json({
      success: true,
      session: updatedSession,
    });
  } catch (error: unknown) {
    console.error('Erro no endpoint PATCH /api/sessions/[id]:', error);
    const message =
      error instanceof Error ? error.message : 'Erro interno ao atualizar entrega.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;

    // 1. Verificar autenticação
    const session = (await getServerSession(authOptions)) as any;
    if (!session || !session.user || !session.accessToken) {
      return NextResponse.json(
        { error: 'Não autorizado. Faça login com sua conta Google.' },
        { status: 401 }
      );
    }

    // 2. Buscar a sessão para validar propriedade e obter o folder_id
    const { data: dbSession, error: sessionError } = await supabaseAdmin
      .from('sessions')
      .select('*')
      .eq('id', id)
      .single();

    if (sessionError || !dbSession) {
      return NextResponse.json(
        { error: 'Sessão não encontrada.' },
        { status: 404 }
      );
    }

    if (dbSession.photographer_id !== session.user.email) {
      return NextResponse.json(
        { error: 'Acesso negado. Você não é o proprietário desta sessão.' },
        { status: 403 }
      );
    }

    // 3. Deletar pasta correspondente no Google Drive (se folder_id existir)
    if (dbSession.drive_folder_id) {
      try {
        const drive = getDriveClient(session.accessToken as string);
        await deleteFolderFromDrive(drive, dbSession.drive_folder_id);
      } catch (driveErr) {
        console.error('Falha ao deletar pasta no Google Drive (prosseguindo com a deleção no banco):', driveErr);
      }
    }

    // 4. Deletar a sessão no Supabase (deleta fotos em cascata devido à foreign key)
    const { error: deleteError } = await supabaseAdmin
      .from('sessions')
      .delete()
      .eq('id', id);

    if (deleteError) {
      console.error('Erro ao deletar sessão no Supabase:', deleteError);
      return NextResponse.json(
        { error: 'Erro ao deletar sessão do banco de dados.' },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('Erro no endpoint DELETE /api/sessions/[id]:', error);
    return NextResponse.json(
      { error: error.message || 'Erro interno ao excluir sessão.' },
      { status: 500 }
    );
  }
}
