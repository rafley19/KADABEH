import { redirect } from 'next/navigation';
import { getActiveSessionFromCookies } from '@/lib/auth/session';
import { PosTerminal } from '@/components/pos/PosTerminal';

export const dynamic = 'force-dynamic';

export default async function CashierHomePage() {
  const session = await getActiveSessionFromCookies();
  if (!session || !session.cashierSessionId) {
    redirect('/');
  }

  return (
    <PosTerminal
      picName={session.picDisplayName || 'Kasir'}
      branchName={session.branchName || 'Cabang Utama'}
    />
  );
}
