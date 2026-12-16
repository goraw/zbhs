import { File as NodeFile } from 'node:buffer';
if (!globalThis.File) Object.assign(globalThis, { File: NodeFile });
import bcrypt from 'bcryptjs';
import { prisma } from '../lib/prisma';
import { approveAction,materialize,careWindow } from '../lib/care-service';
import { dayInZone } from '../lib/care';
import { storeDocument } from '../lib/care-documents';
async function main(){
 if(!process.env.DATABASE_URL?.includes('care-test-preview'))throw new Error('Demo requires a synthetic care-test-preview database.');
 const admin=await prisma.user.upsert({where:{username:'care-demo'},create:{username:'care-demo',name:'Demo Provider',passwordHash:await bcrypt.hash('Local-care-demo-2026!',12),role:'SUPER_ADMIN'},update:{}});
 if(await prisma.careAction.count())return;
 const staff=await prisma.user.create({data:{name:'Demo Caregiver',username:'care-demo-staff',passwordHash:await bcrypt.hash('Local-care-demo-2026!',12),role:'STAFF'}});
 const resident=await prisma.client.create({data:{name:'Demo Resident (synthetic)',clientId:'DEMO-CARE-01',authorizationTier:'Synthetic only'}});
 await prisma.careClientAccess.create({data:{clientId:resident.id,userId:staff.id}});
 await prisma.careSettings.create({data:{id:'facility',timezone:'America/Los_Angeles',summaryTime:'21:00'}});
 const today=dayInZone(new Date(),'America/Los_Angeles');
 for(const [title,category,time,clientId,critical] of [['Prepare breakfast','MEALS','07:00',null,false],['Midday activities','ACTIVITY','12:00',null,false],['Personal care assistance','PERSONAL','08:00',resident.id,true],['Evening meal assistance','MEALS','18:00',resident.id,false]] as const){await approveAction(admin,{title,category,clientId,critical,localTime:time,frequency:'DAILY',instructions:'Synthetic preview only. Staff record the outcome and relevant observations.',timezone:'America/Los_Angeles',startDate:today});}
 const window=await careWindow(today,'America/Los_Angeles');await materialize(window.from,window.to);
 await storeDocument(admin,new File(['Synthetic assessment for demonstration only.\n\nAssist with bathing daily.\n\nSupport midday activities daily.\n\nFollow-up appointment requires date confirmation.'],'demo-assessment.txt',{type:'text/plain'}),{clientId:resident.id,title:'Demo assessment — synthetic example',kind:'ASSESSMENT',documentDate:today});
 console.log('Synthetic care preview ready. Login care-demo / Local-care-demo-2026!');
}
main().finally(()=>prisma.$disconnect());
