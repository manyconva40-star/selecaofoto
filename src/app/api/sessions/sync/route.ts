import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import {
  getDriveClient,
  getOrCreateParentFolder,
  getDriveSessionError,
  getDriveApiErrorPayload,
} from '@/lib/googleDrive';
import {
  readLocalDb,
  writeLocalDb,
  type DbSession,
  type DbPhoto,
} from '@/lib/db';
import { supabaseAdmin } from '@/lib/supabase';
import crypto from 'crypto';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

interface DriveFolderItem {
  id: string;
  name: string;
  createdTime?: string | null;
}

interface DriveImageItem {
  id: string;
  name: string;
  mimeType?: string | null;
  permissionIds?: string[] | null;
}

interface ExistingSessionRow {
  id: string;
  drive_folder_id: string | null;
  client_name: string;
  session_date?: string | null;
  max_selections?: number | null;
  status?: string | null;
  cover_image_url?: string | null;
  created_at?: string | null;
  selections?: Array<{ id: string }> | null;
}

function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.SUPABASE_SERVICE_ROLE_KEY
  );
}

function extractClientNameFromFolder(folderName: string): string {
  if (folderName.includes(' - ')) {
    return folderName.split(' - ')[0].trim();
  }
  if (folderName.includes(' -')) {
    return folderName.split(' -')[0].trim();
  }
  if (folderName.includes('- ')) {
    return folderName.split('- ')[0].trim();
  }
  return folderName;
}

async function runWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let nextIndex = 0;

  async function runWorker() {
    while (nextIndex < items.length) {
      const current = nextIndex++;
      results[current] = await worker(items[current]);
    }
  }

  const workerCount = Math.min(concurrency, items.length);
  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return results;
}

type DriveClient = ReturnType<typeof getDriveClient>;

interface DriveSessionShape {
  user?: {
    email?: string | null;
    name?: string | null;
  };
  accessToken?: string;
  hasDriveScope?: boolean;
  error?: string;
}

async function listAllDriveFolders(
  drive: DriveClient,
  parentFolderId: string
): Promise<DriveFolderItem[]> {
  const folders: DriveFolderItem[] = [];
  let pageToken: string | undefined;

  do {
    const res = await drive.files.list({
      q: `'${parentFolderId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
      fields: 'nextPageToken, files(id, name, createdTime)',
      spaces: 'drive',
      pageSize: 1000,
      pageToken,
    });

    for (const f of res.data?.files || []) {
      if (f.id && f.name) {
        folders.push({
          id: f.id,
          name: f.name,
          createdTime: f.createdTime,
        });
      }
    }

    pageToken = res.data?.nextPageToken || undefined;
  } while (pageToken);

  return folders;
}

async function listAllDriveImagesInFolder(
  drive: DriveClient,
  folderId: string
): Promise<DriveImageItem[]> {
  const images: DriveImageItem[] = [];
  const seenIds = new Set<string>();
  let pageToken: string | undefined;

  do {
    const res = await drive.files.list({
      q: `'${folderId}' in parents and mimeType != 'application/vnd.google-apps.folder' and trashed = false`,
      fields: 'nextPageToken, files(id, name, mimeType, permissionIds)',
      spaces: 'drive',
      pageSize: 1000,
      pageToken,
    });

    for (const f of res.data?.files || []) {
      if (!f.id || !f.name || seenIds.has(f.id)) continue;
      const isImage =
        f.mimeType?.startsWith('image/') ||
        /\.(jpg|jpeg|png|gif|webp)$/i.test(f.name);
      if (!isImage) continue;

      seenIds.add(f.id);
      images.push({
        id: f.id,
        name: f.name,
        mimeType: f.mimeType,
        permissionIds: f.permissionIds,
      });
    }

    pageToken = res.data?.nextPageToken || undefined;
  } while (pageToken);

  return images;
}

function normalizeText(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

function hasHighFilenameOverlap(
  candidateFilenames: string[],
  existingFilenames: Set<string>
): boolean {
  if (candidateFilenames.length === 0 || existingFilenames.size === 0) {
    return false;
  }
  let matches = 0;
  for (const name of candidateFilenames) {
    if (existingFilenames.has(normalizeText(name))) {
      matches++;
    }
  }
  return matches > 0 && matches / candidateFilenames.length >= 0.5;
}

async function fetchAllPhotosForSessions(
  sessionIds: string[]
): Promise<
  Array<{ id: string; session_id: string; drive_file_id: string; filename: string }>
> {
  if (sessionIds.length === 0) return [];
  const sessionChunkSize = 10;
  const pageSize = 1000;
  const chunks: string[][] = [];

  for (let i = 0; i < sessionIds.length; i += sessionChunkSize) {
    chunks.push(sessionIds.slice(i, i + sessionChunkSize));
  }

  const chunkResults = await runWithConcurrency(chunks, 4, async (chunk) => {
    const chunkPhotos: Array<{
      id: string;
      session_id: string;
      drive_file_id: string;
      filename: string;
    }> = [];
    let lastId: string | null = null;

    while (true) {
      let query = supabaseAdmin
        .from('photos')
        .select('id, session_id, drive_file_id, filename')
        .in('session_id', chunk)
        .order('id', { ascending: true })
        .limit(pageSize);

      if (lastId) {
        query = query.gt('id', lastId);
      }

      const { data, error } = await query;

      if (error) {
        throw error;
      }

      if (!data || data.length === 0) break;
      chunkPhotos.push(...data);
      lastId = data[data.length - 1].id;
    }

    return chunkPhotos;
  });

  return chunkResults.flat();
}

function rankSessionsForCanonical(
  a: ExistingSessionRow,
  b: ExistingSessionRow,
  photoCountBySession: Map<string, number>
): number {
  const selDiff = (b.selections?.length || 0) - (a.selections?.length || 0);
  if (selDiff !== 0) return selDiff;

  const closedDiff =
    (b.status === 'closed' ? 1 : 0) - (a.status === 'closed' ? 1 : 0);
  if (closedDiff !== 0) return closedDiff;

  const maxSelDiff =
    ((b.max_selections || 0) > 0 ? 1 : 0) -
    ((a.max_selections || 0) > 0 ? 1 : 0);
  if (maxSelDiff !== 0) return maxSelDiff;

  const coverDiff =
    (b.cover_image_url ? 1 : 0) - (a.cover_image_url ? 1 : 0);
  if (coverDiff !== 0) return coverDiff;

  const photoDiff =
    (photoCountBySession.get(b.id) || 0) -
    (photoCountBySession.get(a.id) || 0);
  if (photoDiff !== 0) return photoDiff;

  return (
    new Date(a.created_at || 0).getTime() -
    new Date(b.created_at || 0).getTime()
  );
}

function hasPublicDrivePermission(file: DriveImageItem): boolean {
  return Boolean(
    file.permissionIds?.some(
      (pid) => pid === 'anyoneWithLink' || pid.toLowerCase().includes('anyone')
    )
  );
}

export async function GET() {
  try {
    // 1. Verificar autenticação do fotógrafo e permissão do Drive
    const session = (await getServerSession(authOptions)) as DriveSessionShape | null;
    const authError = getDriveSessionError(session);
    if (authError) {
      return NextResponse.json(
        { error: authError.error, code: authError.code },
        { status: authError.status }
      );
    }

    const photographerEmail = session?.user?.email;
    const photographerName = session?.user?.name || 'Fotógrafo';
    const accessToken = session?.accessToken;

    if (!photographerEmail || !accessToken) {
      return NextResponse.json(
        { error: 'E-mail do fotógrafo não encontrado na sessão.' },
        { status: 400 }
      );
    }

    const useSupabase = isSupabaseConfigured();
    const localDb = readLocalDb();
    let existingSessions: ExistingSessionRow[] = [];
    const existingPhotosBySession = new Map<string, Set<string>>();
    const filenamesBySession = new Map<string, Set<string>>();
    const photoCountBySession = new Map<string, number>();

    // 2. Carregar sessões e fotos existentes a partir da fonte principal (Supabase)
    if (useSupabase) {
      const { data: remoteSessions, error: sessionsError } = await supabaseAdmin
        .from('sessions')
        .select(
          'id, drive_folder_id, client_name, session_date, max_selections, status, cover_image_url, created_at, selections ( id )'
        )
        .eq('photographer_id', photographerEmail);

      if (sessionsError) {
        console.error('Erro ao buscar sessões existentes no Supabase:', sessionsError);
        return NextResponse.json(
          {
            error:
              'Não foi possível acessar o banco de dados Supabase para sincronizar com segurança.',
          },
          { status: 500 }
        );
      }

      existingSessions = (remoteSessions || []) as ExistingSessionRow[];

      const sessionIds = existingSessions.map((s) => s.id);
      const existingPhotos = await fetchAllPhotosForSessions(sessionIds);
      for (const p of existingPhotos) {
        if (!existingPhotosBySession.has(p.session_id)) {
          existingPhotosBySession.set(p.session_id, new Set());
        }
        existingPhotosBySession.get(p.session_id)!.add(p.drive_file_id);

        if (!filenamesBySession.has(p.session_id)) {
          filenamesBySession.set(p.session_id, new Set());
        }
        if (p.filename) {
          filenamesBySession.get(p.session_id)!.add(normalizeText(p.filename));
        }

        photoCountBySession.set(
          p.session_id,
          (photoCountBySession.get(p.session_id) || 0) + 1
        );
      }
    } else {
      existingSessions = localDb.sessions
        .filter((s) => !s.photographer_id || s.photographer_id === photographerEmail)
        .map((s) => ({
          id: s.id,
          drive_folder_id: s.drive_folder_id || null,
          client_name: s.client_name,
          session_date: s.session_date,
          max_selections: s.max_selections,
          status: s.status,
          cover_image_url: s.cover_image_url,
          created_at: s.created_at,
          selections: localDb.selections
            .filter((sel) => sel.session_id === s.id)
            .map((sel) => ({ id: sel.id })),
        }));

      for (const p of localDb.photos) {
        if (!existingPhotosBySession.has(p.session_id)) {
          existingPhotosBySession.set(p.session_id, new Set());
        }
        existingPhotosBySession.get(p.session_id)!.add(p.drive_file_id);

        if (!filenamesBySession.has(p.session_id)) {
          filenamesBySession.set(p.session_id, new Set());
        }
        if (p.filename) {
          filenamesBySession.get(p.session_id)!.add(normalizeText(p.filename));
        }

        photoCountBySession.set(
          p.session_id,
          (photoCountBySession.get(p.session_id) || 0) + 1
        );
      }
    }

    // 3. Deduplicar sessões vazias criadas por sincronizações anteriores (mesmo folder_id ou pasta duplicada com as mesmas fotos)
    const sessionsGroupedByFolder = new Map<string, ExistingSessionRow[]>();
    for (const s of existingSessions) {
      if (!s.drive_folder_id) continue;
      const list = sessionsGroupedByFolder.get(s.drive_folder_id) || [];
      list.push(s);
      sessionsGroupedByFolder.set(s.drive_folder_id, list);
    }

    const sessionByFolderId = new Map<string, ExistingSessionRow>();
    const duplicateIdsToDelete: string[] = [];
    const ignoredDuplicateFolderIds = new Set<string>();

    for (const [folderId, group] of sessionsGroupedByFolder.entries()) {
      if (group.length === 1) {
        sessionByFolderId.set(folderId, group[0]);
        continue;
      }

      const sorted = [...group].sort((a, b) =>
        rankSessionsForCanonical(a, b, photoCountBySession)
      );
      const canonical = sorted[0];
      sessionByFolderId.set(folderId, canonical);

      for (const extra of sorted.slice(1)) {
        const isSyncGhostDuplicate =
          (extra.selections?.length || 0) === 0 &&
          extra.status !== 'closed' &&
          (extra.max_selections || 0) === 0;

        if (isSyncGhostDuplicate) {
          duplicateIdsToDelete.push(extra.id);
        }
      }
    }

    // Detectar também duplicatas vindas de pastas órfãs no Drive (mesmo cliente + mesmas fotos, mas drive_folder_id diferente)
    const duplicateIdSet = new Set(duplicateIdsToDelete);
    const remainingSessions = existingSessions.filter(
      (s) => !duplicateIdSet.has(s.id)
    );
    const realSessionsByClient = new Map<string, ExistingSessionRow[]>();
    for (const s of remainingSessions) {
      const isReal =
        (s.max_selections || 0) > 0 ||
        (s.selections?.length || 0) > 0 ||
        s.status === 'closed';
      if (!isReal) continue;
      const key = normalizeText(s.client_name);
      const list = realSessionsByClient.get(key) || [];
      list.push(s);
      realSessionsByClient.set(key, list);
    }

    for (const s of remainingSessions) {
      const isSyncGhost =
        (s.selections?.length || 0) === 0 &&
        s.status !== 'closed' &&
        (s.max_selections || 0) === 0;
      if (!isSyncGhost) continue;

      const sameNameReals = realSessionsByClient.get(normalizeText(s.client_name));
      if (!sameNameReals || sameNameReals.length === 0) continue;

      const ghostFilenames = Array.from(filenamesBySession.get(s.id) || []);
      const matchesExistingRealSession =
        ghostFilenames.length === 0 ||
        sameNameReals.some((real) =>
          hasHighFilenameOverlap(
            ghostFilenames,
            filenamesBySession.get(real.id) || new Set()
          )
        );

      if (matchesExistingRealSession) {
        duplicateIdsToDelete.push(s.id);
        duplicateIdSet.add(s.id);
        if (s.drive_folder_id) {
          sessionByFolderId.delete(s.drive_folder_id);
          ignoredDuplicateFolderIds.add(s.drive_folder_id);
        }
      }
    }

    let removedDuplicatesCount = 0;
    if (duplicateIdsToDelete.length > 0) {
      if (useSupabase) {
        const { error: deleteDupesError } = await supabaseAdmin
          .from('sessions')
          .delete()
          .in('id', duplicateIdsToDelete);

        if (deleteDupesError) {
          console.warn('Erro ao remover sessões duplicadas:', deleteDupesError);
        } else {
          removedDuplicatesCount = duplicateIdsToDelete.length;
        }
      } else {
        removedDuplicatesCount = duplicateIdsToDelete.length;
      }

      const dupeSet = new Set(duplicateIdsToDelete);
      localDb.sessions = localDb.sessions.filter((s) => !dupeSet.has(s.id));
      localDb.photos = localDb.photos.filter((p) => !dupeSet.has(p.session_id));
      localDb.selections = localDb.selections.filter(
        (sel) => !dupeSet.has(sel.session_id)
      );
    }

    // 4. Conectar com o Google Drive e listar todas as pastas da raiz "FotoSelecao"
    const drive = getDriveClient(accessToken);
    const parentFolderId = await getOrCreateParentFolder(drive);
    const driveFolders = await listAllDriveFolders(drive, parentFolderId);

    // Índice de sessões ativas por nome de cliente para evitar recriar sessões de pastas órfãs/duplicadas no Drive
    const sessionsByClientName = new Map<string, ExistingSessionRow[]>();
    for (const s of existingSessions) {
      if (duplicateIdSet.has(s.id)) continue;
      const key = normalizeText(s.client_name);
      const list = sessionsByClientName.get(key) || [];
      list.push(s);
      sessionsByClientName.set(key, list);
    }

    const cachedFolderFiles = new Map<string, DriveImageItem[]>();

    // 5. Criar apenas sessões que realmente não existem no banco (preservando as existentes intactas)
    let createdSessionsCount = 0;
    const newSessionsToInsert: DbSession[] = [];

    for (const folder of driveFolders) {
      if (
        sessionByFolderId.has(folder.id) ||
        ignoredDuplicateFolderIds.has(folder.id)
      ) {
        continue;
      }

      const clientName = extractClientNameFromFolder(folder.name);
      const sameClientSessions =
        sessionsByClientName.get(normalizeText(clientName)) || [];

      if (sameClientSessions.length > 0) {
        const folderImages = await listAllDriveImagesInFolder(drive, folder.id);
        cachedFolderFiles.set(folder.id, folderImages);

        const folderFilenames = folderImages.map((img) => img.name);
        const isOrphanDuplicateFolder =
          folderImages.length === 0 ||
          sameClientSessions.some((existing) =>
            hasHighFilenameOverlap(
              folderFilenames,
              filenamesBySession.get(existing.id) || new Set()
            )
          );

        if (isOrphanDuplicateFolder) {
          ignoredDuplicateFolderIds.add(folder.id);
          continue;
        }
      }

      const sessionDate = folder.createdTime
        ? folder.createdTime.split('T')[0]
        : new Date().toISOString().split('T')[0];

      const newSession: DbSession = {
        id: crypto.randomUUID(),
        client_name: clientName,
        session_date: sessionDate,
        max_selections: 0,
        drive_folder_id: folder.id,
        photographer_id: photographerEmail,
        photographer_name: photographerName,
        status: 'active',
      };

      newSessionsToInsert.push(newSession);
      const insertedShape: ExistingSessionRow = {
        ...newSession,
        drive_folder_id: folder.id,
        selections: [],
      };
      sessionByFolderId.set(folder.id, insertedShape);
      existingPhotosBySession.set(newSession.id, new Set());
      filenamesBySession.set(newSession.id, new Set());

      const clientKey = normalizeText(clientName);
      sessionsByClientName.set(clientKey, [
        ...(sessionsByClientName.get(clientKey) || []),
        insertedShape,
      ]);
    }

    if (newSessionsToInsert.length > 0) {
      if (useSupabase) {
        const { data: insertedSessions, error: insertSessionsError } =
          await supabaseAdmin
            .from('sessions')
            .insert(newSessionsToInsert)
            .select('id, drive_folder_id, client_name, session_date, max_selections, status, created_at');

        if (insertSessionsError) {
          console.error('Erro ao inserir novas sessões no Supabase:', insertSessionsError);
          throw new Error(
            `Erro ao salvar sessões restauradas no banco: ${insertSessionsError.message}`
          );
        }

        for (const inserted of insertedSessions || []) {
          if (inserted.drive_folder_id) {
            sessionByFolderId.set(inserted.drive_folder_id, {
              ...(inserted as ExistingSessionRow),
              selections: [],
            });
          }
          localDb.sessions.push(inserted as DbSession);
        }
        createdSessionsCount = insertedSessions?.length || newSessionsToInsert.length;
      } else {
        localDb.sessions.push(...newSessionsToInsert);
        createdSessionsCount = newSessionsToInsert.length;
      }
    }

    // 6. Listar fotos das pastas em paralelo (concorrência limitada) e inserir apenas as fotos novas
    const folderResults = await runWithConcurrency(
      driveFolders.filter((folder) => !ignoredDuplicateFolderIds.has(folder.id)),
      5,
      async (folder) => {
        const targetSession = sessionByFolderId.get(folder.id);
        if (!targetSession) {
          return {
            id: '',
            folderName: folder.name,
            syncedPhotos: 0,
          };
        }

        const driveFiles =
          cachedFolderFiles.get(folder.id) ??
          (await listAllDriveImagesInFolder(drive, folder.id));
        const existingDriveIds =
          existingPhotosBySession.get(targetSession.id) || new Set<string>();

        const missingFiles = driveFiles.filter(
          (file) => !existingDriveIds.has(file.id)
        );

        if (missingFiles.length === 0) {
          return {
            id: targetSession.id,
            folderName: folder.name,
            syncedPhotos: 0,
          };
        }

        // Garantir permissão pública apenas para fotos novas que ainda não tenham permissão anyone
        const filesNeedingPermission = missingFiles.filter(
          (file) => !hasPublicDrivePermission(file)
        );

        if (filesNeedingPermission.length > 0) {
          await runWithConcurrency(filesNeedingPermission, 6, async (file) => {
            try {
              await drive.permissions.create({
                fileId: file.id,
                requestBody: {
                  role: 'reader',
                  type: 'anyone',
                },
              });
            } catch (permError) {
              console.warn(
                `Erro ao definir permissão pública para o arquivo ${file.name}:`,
                permError
              );
            }
          });
        }

        const photosToInsert: DbPhoto[] = missingFiles.map((file) => ({
          id: crypto.randomUUID(),
          session_id: targetSession.id,
          filename: file.name,
          drive_file_id: file.id,
          thumbnail_url: `https://drive.google.com/thumbnail?id=${file.id}&sz=w1200`,
        }));

        if (useSupabase) {
          const insertChunkSize = 500;
          for (let i = 0; i < photosToInsert.length; i += insertChunkSize) {
            const chunk = photosToInsert.slice(i, i + insertChunkSize);
            const { error: insertPhotosError } = await supabaseAdmin
              .from('photos')
              .insert(chunk);

            if (insertPhotosError) {
              console.error(
                `Erro ao inserir fotos da sessão ${targetSession.id}:`,
                insertPhotosError
              );
              throw new Error(
                `Erro ao salvar fotos restauradas: ${insertPhotosError.message}`
              );
            }
          }
        }

        for (const p of photosToInsert) {
          existingDriveIds.add(p.drive_file_id);
          localDb.photos.push(p);
        }

        return {
          id: targetSession.id,
          folderName: folder.name,
          syncedPhotos: photosToInsert.length,
        };
      }
    );

    const addedPhotosCount = folderResults.reduce(
      (sum, item) => sum + item.syncedPhotos,
      0
    );

    if (
      !useSupabase ||
      createdSessionsCount > 0 ||
      addedPhotosCount > 0 ||
      removedDuplicatesCount > 0
    ) {
      writeLocalDb(localDb);
    }

    return NextResponse.json({
      success: true,
      message: 'Sincronização realizada com sucesso!',
      createdSessionsCount,
      addedPhotosCount,
      removedDuplicatesCount,
      totalFoldersScanned: driveFolders.length,
      syncedSessions: folderResults,
    });
  } catch (error: unknown) {
    console.error('Erro no endpoint /api/sessions/sync:', error);
    const payload = getDriveApiErrorPayload(
      error,
      'Erro interno ao sincronizar.'
    );
    return NextResponse.json(
      { error: payload.error, code: payload.code },
      { status: payload.status }
    );
  }
}

