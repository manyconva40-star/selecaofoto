import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { fetchSessionsForPhotographer } from '@/lib/db';
import DashboardList from '@/components/DashboardList';

export const revalidate = 0; // Evita cache para garantir dados sempre atualizados

export default async function DashboardPage() {
  const session = await getServerSession(authOptions);

  if (!session || !session.user || !session.user.email) {
    redirect('/login');
  }

  let sessions: any[] = [];
  let dbError: string | null = null;

  try {
    const result = await fetchSessionsForPhotographer(session.user.email);
    sessions = result.sessions;
    dbError = result.error;
  } catch (err: any) {
    console.error('Exceção ao carregar sessões:', err);
    dbError = err.message || 'Falha ao buscar sessões.';
  }

  const photographerName = session.user.name || 'Fotógrafo';
  const sessionAny = session as any;
  const driveAuthError =
    sessionAny.error === 'RefreshAccessTokenError'
      ? 'Sua sessão do Google expirou. Reconecte sua conta para criar novas sessões ou sincronizar com o Google Drive.'
      : sessionAny.hasDriveScope === false
      ? 'Permissão do Google Drive não concedida. Clique em "Reconectar Google Drive" e marque a caixinha de acesso ao Google Drive na tela de login.'
      : null;

  return (
    <DashboardList 
      initialSessions={sessions} 
      photographerName={photographerName} 
      dbError={dbError}
      driveAuthError={driveAuthError}
    />
  );
}


