import { sweepCare,deliverCareNotifications } from '../lib/care-worker';
import { prisma } from '../lib/prisma';
import { processPendingDocuments } from '../lib/care-documents';
async function main(){let result;do{result=await sweepCare();}while(result.catchUpRemaining);await deliverCareNotifications();await processPendingDocuments(1);console.log('Care scheduling, notification and document run completed.');}
main().catch(()=>{console.error('Care worker failed. Check configuration and the notification review queue.');process.exitCode=1;}).finally(()=>prisma.$disconnect());
