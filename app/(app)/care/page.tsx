import { requireUser } from '@/lib/auth';
import { CareWorkspace } from '@/components/care-workspace';
export default async function CarePage({searchParams}:{searchParams:Promise<{view?:string}>}){
 await requireUser();
 const {view}=await searchParams;
 const initialView=['board','schedule','cbhs','residents','handoff','documents','plans','reports','settings'].includes(view||'')?view!:'board';
 return <CareWorkspace initialView={initialView}/>;
}
