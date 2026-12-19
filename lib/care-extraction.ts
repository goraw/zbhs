// Local, conservative instruction matching. Never infer care from a diagnosis,
// invent an order, or activate a task. The original block is the review evidence.
export type CareCandidate = { template:string; excerpt:string; page:number|null; proposedFrequency:string|null };
const restricted = /\b(designated|delegated|authorized|qualified|licensed|trained|registered nurse|\bRN\b|\bLPN\b|nurse only|only.{0,50}(?:caregiver|provider|nurse))\b/i;
const negative = /\b(do not|don't|must not|should not|not required|not needed|not indicated|no longer|discontinued|ceased|does not (?:need|require)|no (?:staff |caregiver |provider )?(?:assistance|help|monitoring|wound care|glucose checks?)(?: (?:is )?(?:needed|required))?|independent(?:ly)?|self[- ]manage|without (?:staff )?(?:help|assistance))\b/i;
const action = /\b(check|checks|checked|measure|measures|measured|monitor|monitoring|record|obtain|test|take|assist|assistance|supervise|provide|perform|prepare|serve|offer|walk|cleanse|clean|change|changes|apply|administer|give|remind|support|reposition|turn|transfer|escort|arrange|schedule|transport|notify|call|report|empty|replace|flush|inspect|observe)\b/i;
const specific = /\b(assist|assistance|supervis|one[- ]to[- ]one|1[: ]1|thickened|pureed|puréed|texture|fluid restriction|feeding|intake|swallow|dysphagia|cueing|prompting|hand[- ]over[- ]hand|standby|two[- ]person|2[- ]person|one[- ]person|1[- ]person|walker|wheelchair|gait belt|fall|reposition|transfer)\w*\b/i;
const rules = [
  { id:'MONITORING', subject:/\b(glucose|blood sugar|finger[- ]?stick|blood pressure|vital signs?|weight|oxygen saturation|pulse oximetry|temperature)\b/i },
  { id:'WOUND_CARE', subject:/\b(wound|bandage|(?:change|replace)\s+(?:the\s+)?dressing|dressing\s+changes?|skin tear|ulcer|pressure (?:sore|injury)|incision)\w*\b/i },
  { id:'MEDICATION', subject:/\b(medication|medicine|insulin|prescription|tablet|dosage|dose)\w*\b/i },
  { id:'PERSONAL', subject:/\b(bath|bathing|shower|dressing|toileting|hygiene|continence)\b/i },
  { id:'MOBILITY', subject:/\b(walk|walking|ambulation|reposition|transfer|mobility|walker|wheelchair|turning)\w*\b/i },
  { id:'MEALS', subject:/\b(meals?|feeding|hydration|fluid|food|nutrition|swallow|thickened|pureed|puréed)\w*\b/i },
  { id:'ACTIVITY', subject:/\b(activities|activity|recreation|engagement)\b/i },
  { id:'APPOINTMENT', subject:/\b(appointment|follow.up|doctor|physician)\b/i },
  { id:'OTHER', subject:/\b(catheter|ostomy|stoma|feeding tube|CPAP|seizure)\b/i },
];
export function instructionDetails(excerpt:string, template?:string) {
  const conditional=/\b(if|unless|when|as needed|PRN|hold|until|before|after)\b/i.test(excerpt);
  const multiple=/\b(twice|(?:two|three|four|five|six|\d+) times|B\.?I\.?D|T\.?I\.?D|Q\.?I\.?D)\b/i.test(excerpt);
  const hours=excerpt.match(/\bevery\s+(\d+)\s+hours?\b/i);
  const complexInterval=/\bevery\s+(?:[2-9]|\d{2,})\s+(?:days?|weeks?|months?)\b/i.test(excerpt);
  const hourly=!!hours || /\bhourly\b/i.test(excerpt);
  const intervalHours=hours?Number(hours[1]):hourly?1:null;
  const daily=/\bdaily\b|\bevery day\b|\bonce (?:a|per) day\b/i.test(excerpt);
  const weekly=/\bweekly\b|\bevery week\b/i.test(excerpt);
  const monthly=/\bmonthly\b|\bevery month\b/i.test(excerpt);
  const invalidInterval=intervalHours!==null&&(intervalHours<1||intervalHours>24);
  const ambiguousSchedule=[hourly,daily,weekly,monthly].filter(Boolean).length>1;
  const proposedFrequency=conditional||multiple||complexInterval||invalidInterval||ambiguousSchedule?null:hourly?'HOURLY':daily?'DAILY':weekly?'WEEKLY':monthly?'MONTHLY':null;
  const title=template==='MONITORING'?
    (/\b(glucose|blood sugar|finger[- ]?stick)\b/i.test(excerpt)?'Blood glucose measurement':/\bblood pressure\b/i.test(excerpt)?'Blood pressure measurement':'Resident health monitoring'):
    template==='WOUND_CARE'?'Resident wound care':null;
  return {title, proposedFrequency, intervalHours, requiresDesignatedProvider:restricted.test(excerpt),
    needsScheduleReview:conditional||multiple||complexInterval||invalidInterval||ambiguousSchedule,
    containsRestriction:negative.test(excerpt)};
}
export function suggestionsFromText(text:string):CareCandidate[] {
  const result:CareCandidate[]=[];
  const pages=text.split('\f');
  pages.forEach((page,index)=>{
    // Preserve adjacent qualifiers (e.g. "only the delegated nurse") in full.
    const blocks=page.split(/\n\s*\n|\n(?=\s*(?:[-•*]|\d+[.)])\s)/).map(s=>s.trim()).filter(Boolean);
    for(const excerpt of blocks){
      // Never truncate away a provider restriction or a conditional instruction.
      if(excerpt.length>4000)continue;
      const clauses=excerpt.replace(/\s*\n\s*/g,' ').split(/(?<=[.!?;])\s+|\b(?:but|however)\b/i).filter(Boolean);
      for(const rule of rules){
        const actionable=clauses.some(clause=>{
          if(!rule.subject.test(clause)||negative.test(clause))return false;
          if(/\b(all residents|facility[- ]wide|house routine|general guidelines|education only)\b/i.test(clause))return false;
          if(/\b(yesterday|previously|was (?:checked|measured|recorded)|were (?:checked|measured)|history of)\b/i.test(clause)&&! /\b(must|required|continue|daily|weekly|every)\b/i.test(clause))return false;
          if(!action.test(clause)){
            // Common care-plan table style: "Wound care: daily, delegated RN".
            if(!['MONITORING','WOUND_CARE'].includes(rule.id)||!/(?:\b(?:daily|weekly|hourly|every|twice)\b|\bby\b.*\b(?:caregiver|provider|nurse|RN|LPN)\b)/i.test(clause))return false;
          }
          if(['MEALS','ACTIVITY','PERSONAL','MOBILITY'].includes(rule.id)&&!specific.test(clause))return false;
          if(rule.id==='MEDICATION'&&!/\b(administer|give|assist|remind)\b/i.test(clause))return false;
          if(rule.id==='APPOINTMENT'&&!/\b(arrange|schedule|escort|transport|call|notify)\b/i.test(clause))return false;
          return true;
        });
        if(!actionable)continue;
        const details=instructionDetails(excerpt,rule.id);
        const key=excerpt.replace(/\s+/g,' ').toLowerCase();
        if(result.length<100&&!result.some(s=>s.template===rule.id&&s.excerpt.replace(/\s+/g,' ').toLowerCase()===key))
          result.push({template:rule.id,excerpt,page:pages.length>1?index+1:null,proposedFrequency:details.proposedFrequency});
      }
    }
  });
  return result;
}
