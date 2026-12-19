import { prisma } from './prisma';
import { actionSchema, dueTimes, addDays, dayInZone, localInstant } from './care';
import { instructionDetails } from './care-extraction';
import type { Prisma } from '@prisma/client';

export type Actor={id:string;role:string};
export function clientScope(actor:Actor){return actor.role==='SUPER_ADMIN'?{}:{careAssignments:{some:{userId:actor.id}}};}
export function actionScope(actor:Actor):Prisma.CareActionWhereInput{return actor.role==='SUPER_ADMIN'?{}:{OR:[{clientId:null},{client:clientScope(actor)}]};}
export async function activeActor(id:string){const user=await prisma.user.findUnique({where:{id},select:{id:true,name:true,role:true,isActive:true}});if(!user?.isActive)throw new Error('An active staff account is required.');return user;}
export function admin(actor:Actor){if(actor.role!=='SUPER_ADMIN')throw new Error('Administrator approval is required.');}
export async function checkClient(tx:Prisma.TransactionClient,actor:Actor,clientId:string){if(!await tx.client.findFirst({where:{id:clientId,...clientScope(actor)}}))throw new Error('Resident not found or not assigned to you.');}
export async function audit(tx:Prisma.TransactionClient,actor:Actor,action:string,id:string){await tx.auditLog.create({data:{userId:actor.id,action,details:`Care management record ${id}.`}});}
export async function approveAction(actor:Actor,input:unknown){admin(actor);const data=actionSchema.parse(input);
 const today=dayInZone(new Date(),data.timezone);
 if(instructionDetails(data.instructions).requiresDesignatedProvider&&!data.assignedTo)throw new Error('Choose the designated staff member and verify their authorization against the source before approval.');
 if(data.frequency==='ONCE'&&data.startDate<today)throw new Error('One-time care must be scheduled today or later. Use the existing notes workflow for historical care.');
 if(data.endDate&&data.endDate<today)throw new Error('The care action end date has already passed.');
 return prisma.$transaction(async tx=>{
  if(data.clientId)await checkClient(tx,actor,data.clientId);
  if(data.assignedTo){const staff=await tx.user.findFirst({where:{id:data.assignedTo,isActive:true}});if(!staff)throw new Error('Choose an active staff member.');if(data.clientId&&staff.role!=='SUPER_ADMIN'&&!await tx.careClientAccess.findUnique({where:{clientId_userId:{clientId:data.clientId,userId:data.assignedTo}}}))throw new Error('Assign this staff member to the resident first.');}
  if(data.documentId){const doc=await tx.careDocument.findUnique({where:{id:data.documentId}});if(!doc||doc.clientId!==data.clientId)throw new Error('Source document must belong to this resident.');}
  if(data.suggestionId){const suggestion=await tx.careSuggestion.findUnique({where:{id:data.suggestionId}});if(!suggestion||suggestion.documentId!==data.documentId||suggestion.status!=='PENDING')throw new Error('This suggestion has already been reviewed or is invalid.');if(['MONITORING','WOUND_CARE'].includes(suggestion.template)&&data.category!==suggestion.template)throw new Error('Keep the clinical category from this source instruction.');if(instructionDetails(suggestion.excerpt).requiresDesignatedProvider&&!data.assignedTo)throw new Error('Choose the designated staff member and verify their authorization against the source before approval.');const changed=await tx.careSuggestion.updateMany({where:{id:suggestion.id,status:'PENDING'},data:{status:'APPROVED',reviewedBy:actor.id,reviewedAt:new Date()}});if(!changed.count)throw new Error('Suggestion changed; reload.');}
  const {medicationConfirmed,specializedCareConfirmed,...values}=data;void medicationConfirmed;void specializedCareConfirmed;
  const action=await tx.careAction.create({data:{...values,clientId:data.clientId||null,documentId:data.documentId||null,suggestionId:data.suggestionId||null,assignedTo:data.assignedTo||null,approvedBy:actor.id}});
  await audit(tx,actor,'APPROVE_CARE_ACTION',action.id);return action;
 });
}
export async function materialize(from:Date,to:Date){
 if(to.getTime()-from.getTime()>8*86400000||to<=from)throw new Error('Task generation is limited to eight days per run.');
 const actions=await prisma.careAction.findMany({where:{active:true,frequency:{not:'AS_NEEDED'}}});
 for(const action of actions)for(const dueAt of dueTimes(action,from,to)){
  // Approval and occurrence generation are serialized with stopping an action.
  await prisma.$transaction(async tx=>{if(!await tx.careAction.findFirst({where:{id:action.id,active:true}}))return;await tx.careOccurrence.upsert({where:{actionId_dueAt:{actionId:action.id,dueAt}},create:{actionId:action.id,dueAt,windowEnd:new Date(dueAt.getTime()+action.graceMinutes*60000)},update:{}});});
 }
}
export async function recordOutcome(actor:Actor,input:{id:string;version:number;outcome:string;note:string;occurredAt:string}){
 if(!['COMPLETED','REFUSED','NOT_PERFORMED','NOT_APPLICABLE','ESCALATED'].includes(input.outcome))throw new Error('Invalid outcome.');
 if(input.note.length>4000||input.outcome!=='COMPLETED'&&input.note.trim().length<5)throw new Error('Provide an explanation for the exception.');
 const occurredAt=new Date(input.occurredAt);if(!Number.isFinite(+occurredAt)||+occurredAt>Date.now()+60000)throw new Error('Actual care time cannot be in the future.');
 return prisma.$transaction(async tx=>{
  const task=await tx.careOccurrence.findFirst({where:{id:input.id,action:actionScope(actor)},include:{action:true}});
  if(!task)throw new Error('Task not found or access denied.');
  if(task.status==='CANCELLED')throw new Error('This action has been stopped.');
  if(task.action.critical&&input.outcome==='NOT_APPLICABLE'&&actor.role!=='SUPER_ADMIN')throw new Error('An administrator must approve a critical task as not applicable.');
  if(actor.role!=='SUPER_ADMIN'&&task.action.assignedTo&&task.action.assignedTo!==actor.id)throw new Error('This task is assigned to another staff member.');
  if(actor.role!=='SUPER_ADMIN'&&task.status!=='PENDING')throw new Error('Only an administrator can correct a recorded outcome.');
  if(task.status!=='PENDING'&&input.note.trim().length<5)throw new Error('A correction reason is required.');
  if(+occurredAt<+task.dueAt-86400000||+task.dueAt>Date.now()+3600000)throw new Error('Select the correct scheduled occurrence.');
  const changed=await tx.careOccurrence.updateMany({where:{id:task.id,version:input.version},data:{status:input.outcome,version:{increment:1}}});if(!changed.count)throw new Error('Another staff member updated this task. Reload before recording.');
  await tx.careOutcome.create({data:{occurrenceId:task.id,staffId:actor.id,outcome:input.outcome,note:input.note.trim(),occurredAt,previousStatus:task.status,version:input.version+1}});
  if(input.outcome==='COMPLETED'||input.outcome==='NOT_APPLICABLE')await tx.careNotification.updateMany({where:{occurrenceId:task.id,status:'PENDING'},data:{status:'CANCELLED'}});
  await audit(tx,actor,task.status==='PENDING'?'RECORD_CARE_OUTCOME':'CORRECT_CARE_OUTCOME',task.id);
 });
}
export async function stopAction(actor:Actor,id:string){admin(actor);await prisma.$transaction(async tx=>{await tx.careAction.update({where:{id},data:{active:false,stoppedAt:new Date()}});await tx.careOccurrence.updateMany({where:{actionId:id,status:'PENDING'},data:{status:'CANCELLED',version:{increment:1}}});const tasks=await tx.careOccurrence.findMany({where:{actionId:id},select:{id:true}});await tx.careNotification.updateMany({where:{occurrenceId:{in:tasks.map(t=>t.id)},status:'PENDING'},data:{status:'CANCELLED'}});await audit(tx,actor,'STOP_CARE_ACTION',id);});}
export async function requestAsNeeded(actor:Actor,id:string){return prisma.$transaction(async tx=>{const action=await tx.careAction.findFirst({where:{id,active:true,frequency:'AS_NEEDED',...actionScope(actor)}});if(!action)throw new Error('As-needed action not found.');if(action.assignedTo&&action.assignedTo!==actor.id&&actor.role!=='SUPER_ADMIN')throw new Error('Assigned to another staff member.');const today=dayInZone(new Date(),action.timezone);if(today<action.startDate||action.endDate&&today>action.endDate)throw new Error('Action is outside its effective dates.');if(await tx.careOccurrence.findFirst({where:{actionId:id,status:'PENDING'}}))throw new Error('This action already has an open occurrence.');const dueAt=new Date();const task=await tx.careOccurrence.create({data:{actionId:id,dueAt,windowEnd:new Date(+dueAt+action.graceMinutes*60000)}});await audit(tx,actor,'REQUEST_AS_NEEDED_CARE',task.id);});}
export async function careWindow(day:string,zone:string){const from=localInstant(day,'00:00',zone),to=localInstant(addDays(day,1),'00:00',zone);return {from,to};}
