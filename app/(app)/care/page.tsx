import { requireUser } from '@/lib/auth';
import { CareWorkspace } from '@/components/care-workspace';
export default async function CarePage(){await requireUser();return <CareWorkspace/>;}
