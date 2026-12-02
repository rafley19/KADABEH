import { redirect } from 'next/navigation';
import { getActiveSessionFromCookies } from '@/lib/auth/session';
import { OwnerShell } from '@/components/layout/OwnerShell';

export const dynamic = 'force-dynamic';

export default async function OwnerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getActiveSessionFromCookies();

  if (!session) {
    redirect('/');
  }

  // Strictly block owner_cashier and employee_cashier from accessing Owner pages
  if (session.sessionKind !== 'owner_full') {
    redirect('/kasir');
  }

  return <OwnerShell session={session}>{children}</OwnerShell>;
}
