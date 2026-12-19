import { requireUser } from '@/lib/auth';
import { CareWorkspace } from '@/components/care-workspace';
export default async function CarePage({searchParams}:{searchParams:Promise<{view?:string;resident?:string;section?:string}>}){
 await requireUser();
 const {view,resident,section}=await searchParams;
 const initialView=['board','schedule','cbhs','residents','handoff','documents','plans','reports','settings'].includes(view||'')?view!:'board';
 return <CareWorkspace initialView={initialView} initialResident={resident||''} initialResidentSection={section==='documents'?'documents':'plan'}/>;
}
