import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import {
  getDriveClient,
  uploadPhotoToDrive,
  getDriveSessionError,
  getDriveApiErrorPayload,
} from '@/lib/googleDrive';
import { supabaseAdmin } from '@/lib/supabase';

// Aumentar o limite de tamanho do payload se necessário, embora Next.js cuide disso automaticamente.
export async function POST(request: Request) {
  try {
    // 1. Verificar autenticação do fotógrafo e permissão do Drive
    const session = (await getServerSession(authOptions)) as any;
    const authError = getDriveSessionError(session);
    if (authError) {
      return NextResponse.json(
        { error: authError.error, code: authError.code },
        { status: authError.status }
      );
    }

    const photographerEmail = session.user.email;

    // 2. Processar multipart/form-data
    const formData = await request.formData();
    const file = formData.get('file') as File;
    const sessionId = formData.get('sessionId') as string;
    const isCover = formData.get('isCover') === 'true';
    const coverPositionY = formData.get('coverPositionY') as string;

    if (!file || !sessionId) {
      return NextResponse.json(
        { error: 'Parâmetros obrigatórios ausentes: file, sessionId.' },
        { status: 400 }
      );
    }

    // 3. Buscar a sessão para validar o proprietário e obter o folder_id
    const { data: dbSession, error: sessionError } = await supabaseAdmin
      .from('sessions')
      .select('*')
      .eq('id', sessionId)
      .single();

    if (sessionError || !dbSession) {
      return NextResponse.json(
        { error: 'Sessão não encontrada.' },
        { status: 404 }
      );
    }

    // Garantir que o fotógrafo que está fazendo upload é o dono da sessão
    if (dbSession.photographer_id !== photographerEmail) {
      return NextResponse.json(
        { error: 'Acesso negado. Você não é o proprietário desta sessão.' },
        { status: 403 }
      );
    }

    // 4. Ler o arquivo em um Buffer
    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    // 5. Instanciar cliente do Google Drive
    const drive = getDriveClient(session.accessToken as string);

    // 6. Fazer upload para a pasta no Google Drive correspondente à sessão e torná-lo público
    const uploadResult = await uploadPhotoToDrive(
      drive,
      dbSession.drive_folder_id,
      file.name,
      file.type,
      buffer
    );

    // Se for foto de capa, atualiza a sessão e encerra
    if (isCover) {
      const separator = uploadResult.url.includes('?') ? '&' : '?';
      const finalUrl = coverPositionY ? `${uploadResult.url}${separator}pos=${coverPositionY}` : uploadResult.url;

      const { error: updateError } = await supabaseAdmin
        .from('sessions')
        .update({ cover_image_url: finalUrl })
        .eq('id', sessionId);

      if (updateError) {
        console.error('Erro ao salvar imagem de capa no banco:', updateError);
        return NextResponse.json(
          { error: `Erro ao salvar imagem de capa no banco: ${updateError.message}` },
          { status: 500 }
        );
      }

      return NextResponse.json({ cover_image_url: finalUrl });
    }

    // 7. Inserir metadados da foto no Supabase
    const { data: dbPhoto, error: photoError } = await supabaseAdmin
      .from('photos')
      .insert([
        {
          session_id: sessionId,
          filename: file.name,
          drive_file_id: uploadResult.id,
          thumbnail_url: uploadResult.url,
        },
      ])
      .select()
      .single();

    if (photoError) {
      console.error('Erro ao salvar foto no Supabase:', photoError);
      return NextResponse.json(
        { error: `Erro ao salvar foto no banco de dados: ${photoError.message}` },
        { status: 500 }
      );
    }

    return NextResponse.json(dbPhoto);
  } catch (error: any) {
    console.error('Erro no endpoint /api/photos/upload:', error);
    const payload = getDriveApiErrorPayload(
      error,
      'Erro interno ao processar upload.'
    );
    return NextResponse.json(
      { error: payload.error, code: payload.code },
      { status: payload.status }
    );
  }
}
