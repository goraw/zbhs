import { File as NodeFile } from 'node:buffer';
if (!globalThis.File) Object.assign(globalThis, { File: NodeFile });
import assert from 'node:assert/strict';
import { prisma } from '../lib/prisma';
import { approveAction,materialize,recordOutcome,stopAction,requestAsNeeded,clientScope } from '../lib/care-service';
import { sweepCare,deliverCareNotifications } from '../lib/care-worker';
import { storeDocument,processPendingDocuments } from '../lib/care-documents';
async function main(){
 assert.ok(process.env.DATABASE_URL?.includes('care-test-'),'Use a fresh synthetic care-test-* database.');
 const admin=await prisma.user.create({data:{name:'Synthetic Admin',username:'care-admin',passwordHash:'unused',role:'SUPER_ADMIN'}}),staff=await prisma.user.create({data:{name:'Synthetic Staff',username:'care-staff',passwordHash:'unused',role:'STAFF'}}),other=await prisma.user.create({data:{name:'Synthetic Other',username:'care-other',passwordHash:'unused',role:'STAFF'}});
 const resident=await prisma.client.create({data:{name:'Synthetic Resident',clientId:'CARE-TEST-1',authorizationTier:'TEST'}}),privateClient=await prisma.client.create({data:{name:'Other synthetic resident',clientId:'CARE-TEST-2',authorizationTier:'TEST'}});
 await prisma.careClientAccess.create({data:{clientId:resident.id,userId:staff.id}});
 assert.equal(await prisma.client.count({where:clientScope(staff)}),1);
 const doc=await storeDocument(staff,new File(['Assist with bathing daily.\n\nMedication instructions need review.'],'assessment.txt',{type:'text/plain'}),{clientId:resident.id,title:'Synthetic assessment',kind:'ASSESSMENT',documentDate:'2026-12-15'});
 await assert.rejects(storeDocument(other,new File(['A private resident document'],'private.txt'),{clientId:resident.id,title:'Private',kind:'PCP',documentDate:'2026-12-15'}),/assigned/);
 assert.equal(await prisma.careSuggestion.count({where:{documentId:doc}}),0);await processPendingDocuments(1);assert.equal(await prisma.careSuggestion.count({where:{documentId:doc}}),2);assert.equal(await prisma.careAction.count(),0);
 const now=new Date();const input={clientId:resident.id,title:'Synthetic personal care',instructions:'Reviewed synthetic instructions only.',category:'PERSONAL',frequency:'DAILY',localTime:'00:00',timezone:'UTC',startDate:now.toISOString().slice(0,10),critical:true,assignedTo:staff.id};
 await assert.rejects(approveAction(staff,input),/Administrator/);
 const suggestion=await prisma.careSuggestion.findFirstOrThrow({where:{documentId:doc,template:'PERSONAL'}});
 const action=await approveAction(admin,{...input,documentId:doc,suggestionId:suggestion.id});
 await assert.rejects(approveAction(admin,{...input,documentId:doc,suggestionId:suggestion.id}),/already/);
 await assert.rejects(approveAction(admin,{...input,clientId:privateClient.id,assignedTo:null,documentId:doc}),/document/);
 const from=new Date(now.toISOString().slice(0,10)+'T00:00:00Z'),to=new Date(+from+86400000);
 await materialize(from,to);await materialize(from,to);assert.equal(await prisma.careOccurrence.count({where:{actionId:action.id}}),1);
 const task=await prisma.careOccurrence.findFirstOrThrow({where:{actionId:action.id}});
 await assert.rejects(recordOutcome(other,{id:task.id,version:1,outcome:'COMPLETED',note:'',occurredAt:now.toISOString()}),/access/);
 await assert.rejects(recordOutcome(staff,{id:task.id,version:1,outcome:'NOT_APPLICABLE',note:'No longer required',occurredAt:now.toISOString()}),/administrator/);
 await recordOutcome(staff,{id:task.id,version:1,outcome:'REFUSED',note:'Resident declined synthetic care',occurredAt:now.toISOString()});
 await assert.rejects(recordOutcome(staff,{id:task.id,version:1,outcome:'COMPLETED',note:'',occurredAt:now.toISOString()}),/administrator/);
 await recordOutcome(admin,{id:task.id,version:2,outcome:'COMPLETED',note:'Reviewed correction after confirmation.',occurredAt:now.toISOString()});
 assert.equal(await prisma.careOutcome.count({where:{occurrenceId:task.id}}),2);
 await assert.rejects(recordOutcome(admin,{id:task.id,version:2,outcome:'COMPLETED',note:'Stale correction rejected.',occurredAt:now.toISOString()}),/updated/);
 const prn=await approveAction(admin,{...input,title:'Synthetic PRN action',category:'OTHER',frequency:'AS_NEEDED',critical:false});await requestAsNeeded(staff,prn.id);await assert.rejects(requestAsNeeded(staff,prn.id),/open occurrence/);
 await stopAction(admin,prn.id);assert.equal((await prisma.careOccurrence.findFirstOrThrow({where:{actionId:prn.id}})).status,'CANCELLED');
 await prisma.careSettings.create({data:{id:'facility',timezone:'UTC',summaryTime:'00:00'}});
 await sweepCare(now);await sweepCare(now);assert.equal(await prisma.careNotification.count({where:{kind:'DAILY_SUMMARY'}}),1);
 assert.equal((await deliverCareNotifications()).disabled,true);
 process.env.CARE_MAIL_WEBHOOK='https://example.invalid/email';process.env.CARE_MAIL_WEBHOOK_TOKEN='synthetic-test-secret';await prisma.careSettings.update({where:{id:'facility'},data:{emailEnabled:true,adminEmail:'admin@example.invalid'}});
 const savedFetch=globalThis.fetch;let deliveries=0;globalThis.fetch=(async()=>{deliveries++;return new Response('{}',{status:200});}) as typeof fetch;
 try{await deliverCareNotifications();await deliverCareNotifications();assert.equal(deliveries,1);}finally{globalThis.fetch=savedFetch;}
 const failed=await prisma.careNotification.create({data:{key:'ambiguous',kind:'CRITICAL',subject:'Test',body:'Synthetic'}});globalThis.fetch=(async()=>{throw Error('simulated timeout');}) as typeof fetch;
 try{await deliverCareNotifications();assert.equal((await prisma.careNotification.findUniqueOrThrow({where:{id:failed.id}})).status,'REVIEW');}finally{globalThis.fetch=savedFetch;}
 assert.equal(await prisma.cBHSEntry.count(),0);assert.equal(await prisma.dailyCareNote.count(),0);
 console.log('PASS: private documents, suggestions await approval, active plans, client isolation, recurring deduplication, immutable corrections, critical guards, PRN, notification idempotency and ambiguous-delivery review.');
}
main().finally(()=>prisma.$disconnect());
