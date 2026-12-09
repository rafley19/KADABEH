import { redirect } from 'next/navigation';
import { getActiveSessionFromCookies } from '@/lib/auth/session';
import { CashierShell } from '@/components/layout/CashierShell';

export const dynamic = 'force-dynamic';

export default async function CashierLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getActiveSessionFromCookies();

  if (!session) {
    redirect('/');
  }

  if (session.sessionKind === 'owner_full') {
    redirect('/owner/dashboard');
  }

  if (!session.cashierSessionId) {
    redirect('/');
  }

  return <CashierShell session={session}>{children}</CashierShell>;
}
