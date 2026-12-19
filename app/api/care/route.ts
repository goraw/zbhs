import { NextRequest,NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { activeActor,admin,actionScope,clientScope,checkClient,approveAction,recordOutcome,stopAction,requestAsNeeded,materialize,careWindow,audit } from '@/lib/care-service';
import { dateSchema,zoneSchema,timeSchema,dayInZone,suggestionsFromText } from '@/lib/care';
import { storeDocument,documentBytes,rescanDocumentSuggestions } from '@/lib/care-documents';
import { sweepCare } from '@/lib/care-worker';
import { z } from 'zod';
import { handoffScope,createHandoff,acknowledgeHandoff,resolveHandoff,saveCareProfile } from '@/lib/care-handoff';
import { saveResident } from '@/lib/care-residents';
export const runtime='nodejs';export const dynamic='force-dynamic';
async function actor(){const user=await getCurrentUser();return user?activeActor(user.id):null;}
const json=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{'Cache-Control':'no-store'}});
export async function GET(request:NextRequest){try{
 const user=await actor();if(!user)return json({error:'Sign in first.'},401);
 const documentId=request.nextUrl.searchParams.get('download');
 if(documentId){const document=await prisma.careDocument.findFirst({where:{id:documentId,client:clientScope(user)}});if(!document)return json({error:'Not found.'},404);const bytes=await documentBytes(document.storageKey);await prisma.$transaction(tx=>audit(tx,user,'DOWNLOAD_CARE_DOCUMENT',document.id));return new NextResponse(new Uint8Array(bytes),{headers:{'Content-Type':document.mime,'Content-Disposition':`attachment; filename="care-document.${document.storageKey.split('.').at(-1)}"`,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});}
 const settings=await prisma.careSettings.upsert({where:{id:'facility'},create:{id:'facility'},update:{}});
 const day=dateSchema.parse(request.nextUrl.searchParams.get('date')||dayInZone(new Date(),settings.timezone));
 const documentClient=request.nextUrl.searchParams.get('documentClient')||'';
 if(documentClient)await prisma.$transaction(tx=>checkClient(tx,user,documentClient));
 const {from,to}=await careWindow(day,settings.timezone);await materialize(from,to);
 const [clients,staff,actions,occurrences,documents,notifications,handoffs]=await Promise.all([
  prisma.client.findMany({where:clientScope(user),select:{id:true,name:true,clientId:true,dob:true,medicaidId:true,authorizationTier:true,updatedAt:true,careProfile:true,careAssignments:{select:{userId:true}}},orderBy:{name:'asc'}}),
  user.role==='SUPER_ADMIN'?prisma.user.findMany({where:{isActive:true},select:{id:true,name:true,role:true}}):Promise.resolve([]),
  prisma.careAction.findMany({where:actionScope(user),include:{client:{select:{name:true}}},orderBy:{createdAt:'desc'}}),
  prisma.careOccurrence.findMany({where:{dueAt:{gte:from,lt:to},action:actionScope(user)},include:{action:{include:{client:{select:{name:true}}}},outcomes:{include:{staff:{select:{name:true}}},orderBy:{recordedAt:'desc'}}},orderBy:{dueAt:'asc'}}),
  prisma.careDocument.findMany({where:{client:clientScope(user),...(documentClient?{clientId:documentClient}:{})},select:{id:true,title:true,kind:true,documentDate:true,receivedAt:true,status:true,extractionNote:true,originalName:true,clientId:true,client:{select:{name:true}},suggestions:true},orderBy:[{documentDate:'desc'},{receivedAt:'desc'}],take:200}),
  user.role==='SUPER_ADMIN'?prisma.careNotification.findMany({orderBy:{createdAt:'desc'},take:100}):Promise.resolve([]),
  prisma.careHandoff.findMany({where:{AND:[handoffScope(user),{OR:[{date:day},{followUp:true,resolvedAt:null,date:{lte:day}}]}]},include:{client:{select:{name:true}},staff:{select:{name:true}},acknowledgements:{include:{user:{select:{name:true}}}}},orderBy:{createdAt:'desc'},take:200})
 ]);
 return json({user:{id:user.id,name:user.name,role:user.role},date:day,settings:user.role==='SUPER_ADMIN'?settings:{timezone:settings.timezone},clients,staff,actions,occurrences,documents,notifications,handoffs});
}catch{return json({error:'Unable to load care records. Check your access and selected date.'},400);}}
export async function POST(request:NextRequest){try{
 const user=await actor();if(!user)return json({error:'Sign in first.'},401);
 const allowed=new URL(process.env.NEXTAUTH_URL||request.nextUrl.origin).origin;if(request.headers.get('origin')!==allowed)return json({error:'Invalid request origin.'},403);
 if(Number(request.headers.get('content-length')||0)>11*1024*1024)return json({error:'Upload limit is 10 MB.'},413);
 if(request.headers.get('content-type')?.startsWith('multipart/form-data')){const form=await request.formData();const file=form.get('file');if(!file||typeof file==='string')throw new Error('Choose a document.');const id=await storeDocument(user,file,{clientId:String(form.get('clientId')||''),kind:String(form.get('kind')||''),documentDate:String(form.get('documentDate')||'')});return json({ok:true,id});}
 const body=await request.json();const op=body.op;
 if(op==='approve'){await approveAction(user,body.action);}
 else if(op==='rescan'){await rescanDocumentSuggestions(user,z.string().parse(body.id));}
 else if(op==='resident'){const resident=await saveResident(user,body.resident);return json({ok:true,id:resident.id});}
 else if(op==='handoff'){await createHandoff(user,body.note);}
 else if(op==='handoffAcknowledge'){await acknowledgeHandoff(user,z.string().parse(body.id));}
 else if(op==='handoffResolve'){await resolveHandoff(user,z.string().parse(body.id));}
 else if(op==='careProfile'){await saveCareProfile(user,body.profile);}
 else if(op==='outcome'){const data=z.object({id:z.string(),version:z.number().int().min(1),outcome:z.string(),note:z.string().max(4000),occurredAt:z.string()}).parse(body);await recordOutcome(user,data);}
 else if(op==='stop'){admin(user);await stopAction(user,z.string().parse(body.id));}
 else if(op==='asNeeded'){await requestAsNeeded(user,z.string().parse(body.id));}
 else if(op==='review'){admin(user);const data=z.object({id:z.string(),decision:z.enum(['REJECTED'])}).parse(body);await prisma.$transaction(async tx=>{const changed=await tx.careSuggestion.updateMany({where:{id:data.id,status:'PENDING'},data:{status:data.decision,reviewedBy:user.id,reviewedAt:new Date()}});if(!changed.count)throw new Error('Suggestion already reviewed.');await audit(tx,user,'REJECT_CARE_SUGGESTION',data.id);});}
 else if(op==='transcript'){admin(user);const data=z.object({id:z.string(),text:z.string().trim().min(20).max(200000)}).parse(body);await prisma.$transaction(async tx=>{const doc=await tx.careDocument.findUniqueOrThrow({where:{id:data.id}});await checkClient(tx,user,doc.clientId);if(await tx.careSuggestion.count({where:{documentId:doc.id,status:'APPROVED'}}))throw new Error('Approved instructions already reference this document. Upload a new version instead.');await tx.careSuggestion.deleteMany({where:{documentId:doc.id}});await tx.careDocument.update({where:{id:doc.id},data:{text:data.text,status:'REVIEW_READY',extractionNote:'Provider-supplied verified transcript. Check the original before approving actions.'}});await tx.careSuggestion.createMany({data:suggestionsFromText(data.text).map(s=>({...s,documentId:doc.id}))});await audit(tx,user,'UPDATE_CARE_TRANSCRIPT',doc.id);});}
 else if(op==='assign'){admin(user);const data=z.object({clientId:z.string(),userIds:z.array(z.string()).max(100)}).parse(body);await prisma.$transaction(async tx=>{await checkClient(tx,user,data.clientId);const unique=[...new Set(data.userIds)];if(await tx.user.count({where:{id:{in:unique},isActive:true}})!==unique.length)throw new Error('Choose active staff only.');await tx.careClientAccess.deleteMany({where:{clientId:data.clientId}});await tx.careClientAccess.createMany({data:unique.map(userId=>({clientId:data.clientId,userId}))});await audit(tx,user,'ASSIGN_CARE_ACCESS',data.clientId);});}
 else if(op==='settings'){admin(user);const data=z.object({timezone:zoneSchema,summaryTime:timeSchema,adminEmail:z.union([z.literal(''),z.string().email().max(254)]),emailEnabled:z.boolean()}).parse(body);if(data.emailEnabled&&(!data.adminEmail||!process.env.CARE_MAIL_WEBHOOK||!process.env.CARE_MAIL_WEBHOOK_TOKEN))throw new Error('Configure the approved email relay and administrator address before enabling delivery.');await prisma.$transaction(async tx=>{await tx.careSettings.upsert({where:{id:'facility'},create:{id:'facility',...data},update:data});await audit(tx,user,'UPDATE_CARE_SETTINGS','facility');});}
 else if(op==='sweep'){admin(user);await sweepCare();}
 else if(op==='acknowledge'){admin(user);const id=z.string().parse(body.id);await prisma.$transaction(async tx=>{const changed=await tx.careNotification.updateMany({where:{id,kind:'CRITICAL',status:{notIn:['SENDING','ACKNOWLEDGED','CANCELLED']}},data:{status:'ACKNOWLEDGED'}});if(!changed.count)throw new Error('Alert is unavailable or currently being delivered. Refresh and try again.');await audit(tx,user,'ACKNOWLEDGE_CARE_ALERT',id);});}
 else throw new Error('Unknown care operation.');
 return json({ok:true});
}catch(error){return json({error:error instanceof z.ZodError?error.issues.map(i=>i.message).join(' '):error instanceof Error&&error.name==='Error'?error.message:'Unable to save care record. Refresh and check your input.'},400);}}
