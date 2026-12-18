import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
export default async function ClientsPage() {
  await requireUser();
  redirect('/care?view=residents');
}
