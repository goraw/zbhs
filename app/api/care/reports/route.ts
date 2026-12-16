import { NextRequest,NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { activeActor,actionScope,careWindow,audit,checkClient } from '@/lib/care-service';
import { dateSchema,dayInZone } from '@/lib/care';
export const dynamic='force-dynamic';
export async function GET(request:NextRequest){try{
 const session=await getCurrentUser();if(!session)return NextResponse.json({error:'Sign in first.'},{status:401});const actor=await activeActor(session.id);
 const settings=await prisma.careSettings.findUnique({where:{id:'facility'}}),zone=settings?.timezone||'America/Los_Angeles';const day=dayInZone(new Date(),zone);
 const first=dateSchema.parse(request.nextUrl.searchParams.get('from')||day),last=dateSchema.parse(request.nextUrl.searchParams.get('to')||day),client=request.nextUrl.searchParams.get('client');
 if(last<first||Date.parse(last)-Date.parse(first)>366*86400000)throw new Error('Choose a range up to 366 days.');
 if(client)await prisma.$transaction(tx=>checkClient(tx,actor,client));
 const from=(await careWindow(first,zone)).from,to=(await careWindow(last,zone)).to;
 const rows=await prisma.careOccurrence.findMany({where:{dueAt:{gte:from,lt:to},action:{...actionScope(actor),...(client?{clientId:client}:{})}},include:{action:{include:{client:{select:{name:true}}}},outcomes:{include:{staff:{select:{name:true}}},orderBy:{recordedAt:'desc'},take:1}},orderBy:{dueAt:'asc'},take:10001});
 if(rows.length>10000)throw new Error('More than 10,000 rows. Narrow the report range.');
 const now=new Date();const data=[['Zagol care outcome report',first,last,zone],['Resident / scope','Action','Category','Due','Window ends','Status','Staff','Actual care time','Recorded time','Observation / reason']];
 for(const row of rows){const o=row.outcomes[0];data.push([row.action.client?.name||'Facility-wide',row.action.title,row.action.category,row.dueAt.toISOString(),row.windowEnd.toISOString(),row.status==='PENDING'&&row.windowEnd<now?'OVERDUE':row.status,o?.staff.name||'',o?.occurredAt.toISOString()||'',o?.recordedAt.toISOString()||'',o?.note||'']);}
 const cell=(v:string)=>'"'+(/^[=+\-@\t\r]/.test(v)?"'"+v:v).replaceAll('"','""')+'"';
 await prisma.$transaction(tx=>audit(tx,actor,'EXPORT_CARE_REPORT',`${first}/${last}`));
 return new NextResponse('\uFEFF'+data.map(r=>r.map(cell).join(',')).join('\r\n'),{headers:{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':`attachment; filename="zagol-care-${first}-to-${last}.csv"`,'Cache-Control':'no-store'}});
}catch(e){return NextResponse.json({error:e instanceof Error?e.message:'Unable to generate report.'},{status:400});}}
