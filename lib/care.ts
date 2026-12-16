import { z } from 'zod';

export const templates = [
  { id: 'MEALS', title: 'Meal preparation / assistance', terms: /\b(meals?|breakfast|lunch|dinner|nutrition|food intake)\b/i },
  { id: 'MEDICATION', title: 'Medication administration', terms: /\b(medication|prescription|administer|tablets?|dosage)\b/i },
  { id: 'ACTIVITY', title: 'Activities and engagement', terms: /\b(activities|activity|recreation|engagement)\b/i },
  { id: 'PERSONAL', title: 'Personal care', terms: /\b(bath|bathing|shower|dressing|toileting|hygiene)\b/i },
  { id: 'MOBILITY', title: 'Mobility / positioning', terms: /\b(walk|walking|ambulation|reposition|transfer|mobility)\b/i },
  { id: 'APPOINTMENT', title: 'Appointment / follow-up', terms: /\b(appointment|follow.up|visit scheduled)\b/i },
  { id: 'OTHER', title: 'Other care / facility task', terms: /$^/ }
];
export function validDate(value: string) { return /^20\d{2}-\d{2}-\d{2}$/.test(value) && new Date(value+'T12:00:00Z').toISOString().slice(0,10)===value; }
export const dateSchema=z.string().refine(v=>{try{return validDate(v);}catch{return false;}},'Choose a valid date between 2000 and 2099.');
export const timeSchema=z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const zoneSchema=z.string().max(80).refine(v=>{try{new Intl.DateTimeFormat('en-US',{timeZone:v});return true;}catch{return false;}},'Invalid timezone');
export const actionSchema=z.object({clientId:z.string().nullable().optional(),documentId:z.string().nullable().optional(),suggestionId:z.string().nullable().optional(),title:z.string().trim().min(3).max(160),instructions:z.string().trim().min(5).max(4000),category:z.enum(['MEALS','MEDICATION','ACTIVITY','PERSONAL','MOBILITY','APPOINTMENT','OTHER']),frequency:z.enum(['HOURLY','DAILY','WEEKLY','MONTHLY','ONCE','AS_NEEDED']),intervalHours:z.coerce.number().int().min(1).max(24).default(1),localTime:timeSchema,timezone:zoneSchema,startDate:dateSchema,endDate:dateSchema.nullable().optional(),graceMinutes:z.coerce.number().int().min(0).max(1440).default(30),critical:z.boolean().default(false),assignedTo:z.string().nullable().optional(),medicationConfirmed:z.boolean().default(false)}).refine(d=>!d.endDate||d.endDate>=d.startDate,'End date must follow start date.').refine(d=>d.category!=='MEDICATION'||!!d.clientId&&!!d.documentId&&d.medicationConfirmed,'Medication tasks require a resident, source document and explicit reconciliation confirmation.');
export function dayInZone(at:Date,zone:string){ const p=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(at); const get=(k:string)=>p.find(x=>x.type===k)!.value;return `${get('year')}-${get('month')}-${get('day')}`; }
export function addDays(day:string,n:number){const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}
function localStamp(at:Date,zone:string){const parts=new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(at);const v=(k:string)=>parts.find(p=>p.type===k)!.value;return `${v('year')}-${v('month')}-${v('day')}T${v('hour')}:${v('minute')}`;}
// Choose the first instant in a repeated fall-back hour. Move a nonexistent spring
// time forward to the first valid local minute; keys remain deterministic on retry.
export function localInstant(day:string,time:string,zone:string):Date {
  const naive=Date.parse(`${day}T${time}:00Z`);
  for(let advance=0;advance<=120;advance++){
    const target=new Date(naive+advance*60000).toISOString().slice(0,16);const matches:number[]=[];
    for(const sample of [naive-86400000,naive,naive+86400000]){
      const formatted=localStamp(new Date(sample),zone);const offset=Date.parse(formatted+':00Z')-sample;
      const candidate=naive+advance*60000-offset;
      if(localStamp(new Date(candidate),zone)===target)matches.push(candidate);
    }
    if(matches.length)return new Date(Math.min(...matches));
  }
  throw new Error('Unable to resolve local schedule time.');
}
export type ScheduledAction={frequency:string;startDate:string;endDate:string|null;localTime:string;timezone:string;intervalHours:number;createdAt:Date};
export function dueTimes(action:ScheduledAction,from:Date,to:Date){
  if(action.frequency==='AS_NEEDED')return [];
  const earliest=[action.startDate,dayInZone(action.createdAt,action.timezone)].sort().at(-1)!;
  const startDay=dayInZone(from,action.timezone),endDay=dayInZone(to,action.timezone);
  const result:Date[]=[];
  for(let day=startDay;day<=endDay;day=addDays(day,1)){
    if(day<earliest||action.endDate&&day>action.endDate)continue;
    const start=new Date(action.startDate+'T12:00:00Z'),current=new Date(day+'T12:00:00Z');
    if(action.frequency==='ONCE'&&day!==action.startDate)continue;
    if(action.frequency==='WEEKLY'&&current.getUTCDay()!==start.getUTCDay())continue;
    // Month-end schedules clamp to the last day of shorter months.
    const last=new Date(Date.UTC(current.getUTCFullYear(),current.getUTCMonth()+1,0)).getUTCDate();
    if(action.frequency==='MONTHLY'&&current.getUTCDate()!==Math.min(start.getUTCDate(),last))continue;
    if(action.frequency==='HOURLY'){
      const anchor=localInstant(action.startDate,action.localTime,action.timezone).getTime(),step=action.intervalHours*3600000;
      const lo=Math.max(from.getTime(),localInstant(day,'00:00',action.timezone).getTime()),hi=Math.min(to.getTime(),localInstant(addDays(day,1),'00:00',action.timezone).getTime());
      for(let t=anchor+Math.max(0,Math.ceil((lo-anchor)/step))*step;t<hi;t+=step)result.push(new Date(t));
    }else{const due=localInstant(day,action.localTime,action.timezone);if(due>=from&&due<to)result.push(due);}
  }
  return result;
}
export function suggestionsFromText(text:string){
  const result:{template:string;excerpt:string;page:number|null;proposedFrequency:string|null}[]=[];
  const pages=text.split('\f');pages.forEach((page,index)=>{
    for(const excerpt of page.split(/\n\s*\n|(?<=[.!?])\s+/).map(s=>s.trim()).filter(Boolean)){
      for(const template of templates){if(!template.terms.test(excerpt))continue;
        const proposedFrequency=/\bhourly\b|every \d+ hours?\b/i.test(excerpt)?'HOURLY':/\bdaily\b|every day\b/i.test(excerpt)?'DAILY':/\bweekly\b|every week\b/i.test(excerpt)?'WEEKLY':/\bmonthly\b|every month\b/i.test(excerpt)?'MONTHLY':null;
        if(result.length<100&&!result.some(s=>s.template===template.id&&s.excerpt===excerpt.slice(0,1200)))result.push({template:template.id,excerpt:excerpt.slice(0,1200),page:pages.length>1?index+1:null,proposedFrequency});
      }
    }
  });return result;
}
