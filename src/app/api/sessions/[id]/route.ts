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
    const updateFields: Record<string, unknown> = {};

    if (body?.edited_delivered !== undefined) {
      if (typeof body.edited_delivered !== 'boolean') {
        return NextResponse.json(
          { error: 'Parâmetro edited_delivered inválido. Informe true ou false.' },
          { status: 400 }
        );
      }
      updateFields.edited_delivered = body.edited_delivered;
      updateFields.edited_delivered_at = body.edited_delivered
        ? new Date().toISOString()
        : null;
    }

    if (body?.delivery_deadline_days !== undefined) {
      const parsedDays = parseInt(String(body.delivery_deadline_days), 10);
      if (!Number.isFinite(parsedDays) || parsedDays < 1) {
        return NextResponse.json(
          { error: 'O prazo de entrega deve ser de pelo menos 1 dia.' },
          { status: 400 }
        );
      }
      updateFields.delivery_deadline_days = parsedDays;
    }

    if (body?.client_name !== undefined) {
      const trimmedName = typeof body.client_name === 'string' ? body.client_name.trim() : '';
      if (!trimmedName) {
        return NextResponse.json(
          { error: 'O nome da cliente não pode ficar em branco.' },
          { status: 400 }
        );
      }
      updateFields.client_name = trimmedName;
    }

    if (body?.session_date !== undefined) {
      if (body.session_date === null || body.session_date === '') {
        updateFields.session_date = null;
      } else if (
        typeof body.session_date === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(body.session_date.trim())
      ) {
        updateFields.session_date = body.session_date.trim();
      } else {
        return NextResponse.json(
          { error: 'Data da sessão inválida. Use o formato AAAA-MM-DD.' },
          { status: 400 }
        );
      }
    }

    if (body?.max_selections !== undefined) {
      const parsedMax = parseInt(String(body.max_selections), 10);
      if (!Number.isFinite(parsedMax) || parsedMax < 0) {
        return NextResponse.json(
          { error: 'A quantidade de fotos do pacote deve ser 0 ou maior.' },
          { status: 400 }
        );
      }
      updateFields.max_selections = parsedMax;
    }

    if (body?.password !== undefined) {
      if (body.password === null) {
        updateFields.password = null;
      } else if (typeof body.password === 'string') {
        const trimmedPassword = body.password.trim();
        updateFields.password = trimmedPassword === '' ? null : trimmedPassword;
      } else {
        return NextResponse.json(
          { error: 'Senha inválida.' },
          { status: 400 }
        );
      }
    }

    if (Object.keys(updateFields).length === 0) {
      return NextResponse.json(
        { error: 'Nenhum campo válido enviado para atualização.' },
        { status: 400 }
      );
    }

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
      .update(updateFields)
      .eq('id', id)
      .select('*')
      .single();

    if (updateError) {
      console.error('Erro ao atualizar sessão no Supabase:', updateError);
      const isMissingColumn =
        updateError.code === 'PGRST204' ||
        updateError.code === '42703' ||
        updateError.message?.includes('edited_delivered') ||
        updateError.message?.includes('delivery_deadline_days');

      if (isMissingColumn) {
        return NextResponse.json(
          {
            error:
              'As colunas de entrega/prazo ainda não existem no Supabase. Execute as migrações SQL pendentes no SQL Editor do Supabase.',
            code: 'MISSING_MIGRATION',
          },
          { status: 500 }
        );
      }

      return NextResponse.json(
        { error: 'Erro ao atualizar sessão no banco de dados.' },
        { status: 500 }
      );
    }

    // Atualizar cache local se existir
    const local = readLocalDb();
    const localIdx = local.sessions.findIndex((s) => s.id === id);
    if (localIdx >= 0) {
      local.sessions[localIdx] = {
        ...local.sessions[localIdx],
        ...updateFields,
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

    // 3. Deletar pasta correspondente no Google Drive somente se nenhuma outra sessão compartilhar o mesmo folder_id
    if (dbSession.drive_folder_id) {
      const { data: siblingSessions, error: siblingError } = await supabaseAdmin
        .from('sessions')
        .select('id')
        .eq('drive_folder_id', dbSession.drive_folder_id)
        .neq('id', id)
        .limit(1);

      const isSharedFolder =
        Boolean(siblingError) || (siblingSessions && siblingSessions.length > 0);

      if (!isSharedFolder) {
        try {
          const drive = getDriveClient(session.accessToken as string);
          await deleteFolderFromDrive(drive, dbSession.drive_folder_id);
        } catch (driveErr) {
          console.error('Falha ao deletar pasta no Google Drive (prosseguindo com a deleção no banco):', driveErr);
        }
      } else {
        console.info(
          `Pasta ${dbSession.drive_folder_id} ainda vinculada a outra sessão; mantendo pasta no Google Drive.`
        );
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

    // Limpar cache local se existir
    const local = readLocalDb();
    const nextSessions = local.sessions.filter((s) => s.id !== id);
    if (nextSessions.length !== local.sessions.length) {
      local.sessions = nextSessions;
      local.photos = local.photos.filter((p) => p.session_id !== id);
      local.selections = local.selections.filter((sel) => sel.session_id !== id);
      writeLocalDb(local);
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
