import { randomUUID } from 'node:crypto';
import { prisma } from './prisma';
import { materialize } from './care-service';
import { addDays,dayInZone,localInstant } from './care';

export async function sweepCare(now=new Date()){
 const settings=await prisma.careSettings.upsert({where:{id:'facility'},create:{id:'facility'},update:{}});
 const cursor=settings.lastSweepAt||new Date(+now-86400000);const from=new Date(Math.min(+cursor,+now));const until=new Date(Math.min(+now,+from+7*86400000));
 // Persist progress only after a full interval succeeds. A retry upserts the same keys.
 await materialize(from,new Date(+until+1));
 await prisma.careSettings.update({where:{id:'facility'},data:{lastSweepAt:until}});
 if(+until<+now)return {overdue:0,catchUpRemaining:true};
 const overdue=await prisma.careOccurrence.findMany({where:{windowEnd:{lt:now},status:{in:['PENDING','REFUSED','NOT_PERFORMED','ESCALATED']},action:{active:true,critical:true}},select:{id:true}});
 for(const task of overdue){const key=`critical:${task.id}`;await prisma.careNotification.upsert({where:{key},create:{key,kind:'CRITICAL',occurrenceId:task.id,subject:'Zagol: critical care requires review',body:'A critical scheduled care task is overdue or has an unresolved exception. Sign in to the care board to review and acknowledge the task.'},update:{}});}
 const day=dayInZone(now,settings.timezone),cutoff=localInstant(day,settings.summaryTime,settings.timezone);
 if(now>=cutoff){const start=localInstant(addDays(day,-1),settings.summaryTime,settings.timezone);const tasks=await prisma.careOccurrence.groupBy({by:['status'],where:{dueAt:{gte:start,lt:cutoff}},_count:true});const docs=await prisma.careDocument.count({where:{status:{in:['PROCESSING','EXTRACTING','NEEDS_TEXT']}}});const pendingReviews=await prisma.careSuggestion.count({where:{status:'PENDING'}});const key=`summary:facility:${day}`;
  const completed=await prisma.careOccurrence.findMany({where:{dueAt:{gte:start,lt:cutoff},status:'COMPLETED'},select:{action:{select:{category:true}}}});const categories:Record<string,number>={};for(const item of completed)categories[item.action.category]=(categories[item.action.category]||0)+1;
  await prisma.careNotification.upsert({where:{key},create:{key,kind:'DAILY_SUMMARY',subject:'Zagol: daily care summary',body:`Reporting window: ${start.toISOString()} to ${cutoff.toISOString()} (${settings.timezone}).\n${tasks.map(t=>`${t.status}: ${t._count}`).join('\n')||'No scheduled care in this window.'}\nCompleted by category: ${Object.entries(categories).map(([category,count])=>`${category}: ${count}`).join(', ')||'None'}.\nDocuments awaiting readable text/processing: ${docs}. Suggestions awaiting provider review: ${pendingReviews}.\nSign in for resident-specific details.`},update:{}});
 }
 return {overdue:overdue.length,catchUpRemaining:+until<+now};
}

export async function deliverCareNotifications(){
 const settings=await prisma.careSettings.findUnique({where:{id:'facility'}});
 if(!settings?.emailEnabled||!settings.adminEmail)return {sent:0,disabled:true};
 const endpoint=process.env.CARE_MAIL_WEBHOOK,token=process.env.CARE_MAIL_WEBHOOK_TOKEN;
 if(!endpoint||!token||new URL(endpoint).protocol!=='https:')throw new Error('Configure an approved HTTPS email relay and its token before enabling delivery.');
 // A crash or timeout may mean delivery succeeded. Never resend automatically.
 await prisma.careNotification.updateMany({where:{status:'SENDING',leaseUntil:{lt:new Date()}},data:{status:'REVIEW',lastError:'Delivery outcome unknown after worker interruption. Reconcile at email provider before retrying.'}});
 const pending=await prisma.careNotification.findMany({where:{status:'PENDING',availableAt:{lte:new Date()}},orderBy:{createdAt:'asc'},take:20});let sent=0;
 for(const notification of pending){
  const leaseToken=randomUUID();const claimed=await prisma.careNotification.updateMany({where:{id:notification.id,status:'PENDING'},data:{status:'SENDING',attempts:{increment:1},leaseUntil:new Date(Date.now()+300000),leaseToken}});if(!claimed.count)continue;
  if(notification.occurrenceId){const task=await prisma.careOccurrence.findUnique({where:{id:notification.occurrenceId},include:{action:{select:{active:true}}}});if(!task?.action.active||['COMPLETED','CANCELLED','NOT_APPLICABLE'].includes(task.status)){await prisma.careNotification.update({where:{id:notification.id},data:{status:'CANCELLED'}});continue;}}
  try{
   const response=await fetch(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`,'Idempotency-Key':notification.key},body:JSON.stringify({to:settings.adminEmail,subject:notification.subject,text:notification.body+`\n${process.env.NEXTAUTH_URL||''}/care`,idempotencyKey:notification.key})});
   if(!response.ok){await prisma.careNotification.update({where:{id:notification.id},data:{status:notification.attempts>=4?'FAILED':'PENDING',lastError:`Email relay returned HTTP ${response.status}.`,availableAt:new Date(Date.now()+Math.min(3600000,60000*2**notification.attempts))}});continue;}
   await prisma.careNotification.updateMany({where:{id:notification.id,leaseToken,status:'SENDING'},data:{status:'SENT',sentAt:new Date(),lastError:''}});sent++;
  }catch{await prisma.careNotification.updateMany({where:{id:notification.id,leaseToken},data:{status:'REVIEW',lastError:'Email response unknown. Reconcile with provider; not automatically resent.'}});}
 }
 return {sent,disabled:false};
}
