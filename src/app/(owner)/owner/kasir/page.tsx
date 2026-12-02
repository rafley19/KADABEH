import { redirect } from 'next/navigation';
import { getActiveSessionFromCookies } from '@/lib/auth/session';
import { PosTerminal } from '@/components/pos/PosTerminal';

export const dynamic = 'force-dynamic';

export default async function OwnerDirectPosPage() {
  const session = await getActiveSessionFromCookies();
  if (!session || session.sessionKind !== 'owner_full') {
    redirect('/');
  }

  return (
    <PosTerminal
      picName={`${session.authenticatorName} (Owner)`}
      branchName={session.branchName || 'Cabang Utama'}
      isOwnerPanel
    />
  );
}
