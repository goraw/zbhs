import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
export default async function CBHSPage() {
  await requireUser();
  redirect('/care?view=cbhs');
}
