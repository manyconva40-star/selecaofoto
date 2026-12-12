import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import {
  getDriveClient,
  getOrCreateParentFolder,
  createSessionFolder,
  getDriveSessionError,
  getDriveApiErrorPayload,
} from '@/lib/googleDrive';
import { supabaseAdmin } from '@/lib/supabase';

export async function POST(request: Request) {
  try {
    // 1. Verificar autenticação do fotógrafo e permissão do Drive
    const session = (await getServerSession(authOptions)) as any;
    const sessionError = getDriveSessionError(session);
    if (sessionError) {
      return NextResponse.json(
        { error: sessionError.error, code: sessionError.code },
        { status: sessionError.status }
      );
    }

    const { name, client_name, date, max_photos, password, delivery_deadline_days } =
      await request.json();
    // 'name' é o nome da sessão — não existe como coluna separada no schema, será ignorado

    // Validação básica
    if (!client_name || !date || !max_photos) {
      return NextResponse.json(
        { error: 'Parâmetros obrigatórios ausentes: client_name, date, max_photos.' },
        { status: 400 }
      );
    }

    const parsedDeadlineDays =
      delivery_deadline_days !== undefined && delivery_deadline_days !== ''
        ? parseInt(String(delivery_deadline_days), 10)
        : 30;

    if (!Number.isFinite(parsedDeadlineDays) || parsedDeadlineDays < 1) {
      return NextResponse.json(
        { error: 'O prazo de entrega deve ser de pelo menos 1 dia.' },
        { status: 400 }
      );
    }

    const photographerEmail = session.user.email;
    const photographerName = session.user.name || 'Fotógrafo';

    if (!photographerEmail) {
      return NextResponse.json(
        { error: 'E-mail do fotógrafo não encontrado na sessão.' },
        { status: 400 }
      );
    }

    // 2. Conectar com o Google Drive e criar pastas
    const drive = getDriveClient(session.accessToken as string);
    
    // Obter ou criar pasta raiz "FotoSelecao"
    const parentFolderId = await getOrCreateParentFolder(drive);
    
    // Criar pasta da sessão
    const folderId = await createSessionFolder(drive, parentFolderId, client_name, name);

    // 3. Salvar metadados da sessão no Supabase
    const baseSessionInsert = {
      client_name,
      session_date: date,
      max_selections: parseInt(max_photos, 10),
      password: password && password.trim() !== '' ? password.trim() : null,
      drive_folder_id: folderId,
      photographer_id: photographerEmail,
      photographer_name: photographerName,
      status: 'active',
    };

    let { data: dbSession, error } = await supabaseAdmin
      .from('sessions')
      .insert([
        {
          ...baseSessionInsert,
          delivery_deadline_days: parsedDeadlineDays,
        },
      ])
      .select()
      .single();

    // Fallback seguro se a coluna delivery_deadline_days ainda não tiver sido criada no Supabase e for o padrão 30
    if (
      error &&
      parsedDeadlineDays === 30 &&
      (error.code === 'PGRST204' ||
        error.code === '42703' ||
        error.message?.includes('delivery_deadline_days'))
    ) {
      const retry = await supabaseAdmin
        .from('sessions')
        .insert([baseSessionInsert])
        .select()
        .single();
      dbSession = retry.data;
      error = retry.error;
    }

    if (error) {
      console.error('Erro ao salvar sessão no Supabase:', error);
      return NextResponse.json(
        { error: `Erro ao salvar no banco de dados: ${error.message}` },
        { status: 500 }
      );
    }

    return NextResponse.json(dbSession);
  } catch (error: any) {
    console.error('Erro geral no endpoint /api/sessions/create:', error);
    const payload = getDriveApiErrorPayload(
      error,
      'Erro interno do servidor ao criar sessão.'
    );
    return NextResponse.json(
      { error: payload.error, code: payload.code },
      { status: payload.status }
    );
  }
}
