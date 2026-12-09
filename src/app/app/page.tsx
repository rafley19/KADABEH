import { redirect } from 'next/navigation';
import { getActiveSessionFromCookies } from '@/lib/auth/session';
import { PinAccessFlow } from '@/components/auth/PinAccessFlow';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const session = await getActiveSessionFromCookies();

  if (session) {
    if (session.sessionKind === 'owner_full') {
      redirect('/owner/dashboard');
    }
    redirect('/kasir');
  }

  return <PinAccessFlow />;
}
