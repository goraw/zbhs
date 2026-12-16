import { sweepCare,deliverCareNotifications } from '../lib/care-worker';
import { prisma } from '../lib/prisma';
import { processPendingDocuments } from '../lib/care-documents';
async function main(){
 if(process.argv.includes('--documents')){await processPendingDocuments(1);console.log('Private care document run completed.');return;}
 let result;do{result=await sweepCare();}while(result.catchUpRemaining);
 await deliverCareNotifications();console.log('Care scheduling and notification run completed.');
}
main().catch(()=>{console.error('Care worker failed. Check configuration and the notification review queue.');process.exitCode=1;}).finally(()=>prisma.$disconnect());
