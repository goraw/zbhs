import { randomUUID,createHash } from 'node:crypto';
import { mkdir,writeFile,readFile,unlink,mkdtemp,readdir,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { prisma } from './prisma';
import { checkClient,audit,admin,type Actor } from './care-service';
import { dateSchema,suggestionsFromText } from './care';
const exec=promisify(execFile);
// Document converters do not inherit authentication or email credentials.
const converterEnv=()=>({NODE_ENV:process.env.NODE_ENV||'production',PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,LANG:'C.UTF-8',OMP_THREAD_LIMIT:'1',TEMP:tmpdir(),TMP:tmpdir(),TMPDIR:tmpdir()});
export const documentRoot=()=>path.resolve(process.env.CARE_DOCUMENT_DIR||'private/care-documents');
export async function documentBytes(key:string){if(!/^[a-f0-9-]{36}\.(pdf|png|jpg|txt)$/.test(key))throw new Error('Invalid document key.');return readFile(path.join(documentRoot(),key));}
export async function extractDocument(key:string,mime:string){
 const file=path.join(documentRoot(),key);
 if(mime==='text/plain')return {text:(await documentBytes(key)).toString('utf8').slice(0,200000),note:'Text extracted from the original file.'};
 try{
  const result=mime==='application/pdf'?await exec(process.env.CARE_PDFTOTEXT||'pdftotext',['-layout',file,'-'],{timeout:30000,maxBuffer:2*1024*1024,env:converterEnv()}):await exec(process.env.CARE_TESSERACT||'tesseract',[file,'stdout','-l',process.env.CARE_OCR_LANGUAGE||'eng'],{timeout:45000,maxBuffer:2*1024*1024,env:converterEnv()});
  if(result.stdout.trim().length>20)return {text:result.stdout.slice(0,200000),note:mime==='application/pdf'?'Local PDF text extraction. Verify every page; mixed text/scanned documents may require a verified transcript.':'Local OCR. Verify every proposed instruction against the original.'};
 }catch{/* Missing local tools and unreadable scans remain in review, never activate tasks. */}
 if(mime==='application/pdf'){
  let temporary:string|undefined;
  try{
   const info=await exec(process.env.CARE_PDFINFO||'pdfinfo',[file],{timeout:15000,maxBuffer:100000,env:converterEnv()});const count=Number(info.stdout.match(/^Pages:\s+(\d+)/m)?.[1]);
   if(!count||count>20)return {text:'',note:'Scanned PDF requires a verified transcript: automatic OCR is limited to 20 pages per file.'};
   temporary=await mkdtemp(path.join(tmpdir(),'zagol-care-ocr-'));await exec(process.env.CARE_PDFTOPPM||'pdftoppm',['-r','120','-png',file,path.join(temporary,'page')],{timeout:60000,maxBuffer:100000,env:converterEnv()});
   const pages=(await readdir(temporary)).filter(n=>/^page-\d+\.png$/.test(n)).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));const text:string[]=[];
   for(const page of pages){const result=await exec(process.env.CARE_TESSERACT||'tesseract',[path.join(temporary,page),'stdout','-l',process.env.CARE_OCR_LANGUAGE||'eng'],{timeout:45000,maxBuffer:2*1024*1024,env:converterEnv()});text.push(result.stdout);}
   if(text.join('').trim().length>20)return {text:text.join('\f').slice(0,200000),note:'Local scanned-PDF OCR. Verify instructions and page references against the original.'};
  }catch{/* The original stays available even without local OCR tools. */}
  finally{if(temporary&&path.dirname(temporary)===path.resolve(tmpdir()))await rm(temporary,{recursive:true,force:true});}
 }
 return {text:'',note:'Automatic extraction unavailable or no readable text. Add a verified transcript or configure local Poppler/Tesseract tools. No care task was activated.'};
}
export async function storeDocument(actor:Actor,file:File,fields:{clientId:string;title?:string;kind:string;documentDate:string}){
 if(!file.size||file.size>10*1024*1024)throw new Error('Choose a file up to 10 MB.');dateSchema.parse(fields.documentDate);
 const title=fields.title?.trim()||fields.kind.replaceAll('_',' ');
 if(title.length>160||!['ASSESSMENT','PCP','PRESCRIPTION','AFTER_VISIT','DOCTOR_NOTE','FAX','OTHER'].includes(fields.kind))throw new Error('Choose a valid document type.');
 await prisma.$transaction(tx=>checkClient(tx,actor,fields.clientId));
 const bytes=Buffer.from(await file.arrayBuffer());let ext='',mime='';
 if(bytes.subarray(0,5).toString()==='%PDF-'){ext='pdf';mime='application/pdf';}
 else if(bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))){ext='png';mime='image/png';}
 else if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255){ext='jpg';mime='image/jpeg';}
 else if(file.name.toLowerCase().endsWith('.txt')&&!bytes.includes(0)){ext='txt';mime='text/plain';}
 else throw new Error('Supported files: PDF, PNG, JPEG and plain text.');
 const hash=createHash('sha256').update(bytes).digest('hex');if(await prisma.careDocument.findFirst({where:{clientId:fields.clientId,sha256:hash}}))throw new Error('This exact document is already filed for this resident. Review the existing copy.');
 const key=`${randomUUID()}.${ext}`;await mkdir(documentRoot(),{recursive:true,mode:0o700});await writeFile(path.join(documentRoot(),key),bytes,{flag:'wx',mode:0o600});
 let id:string;
 try{const doc=await prisma.$transaction(async tx=>{await checkClient(tx,actor,fields.clientId);const record=await tx.careDocument.create({data:{...fields,title,uploadedBy:actor.id,storageKey:key,originalName:path.basename(file.name).slice(0,200),mime,size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')}});await audit(tx,actor,'UPLOAD_CARE_DOCUMENT',record.id);return record;});id=doc.id;}catch(e){await unlink(path.join(documentRoot(),key));throw e;}
 return id;
}

// Claim one document at a time. Expired claims recover after a worker interruption.
// Transcripts entered during extraction win over a late background result.
export async function processPendingDocuments(limit=1){
 const expired=new Date(Date.now()-30*60000);
 const eligible={OR:[{status:'PROCESSING'},{status:'EXTRACTING',extractionStartedAt:{lt:expired}}]};
 const pending=await prisma.careDocument.findMany({where:eligible,orderBy:{receivedAt:'asc'},take:Math.min(limit,3)});let processed=0;
 for(const doc of pending){
  const started=new Date();const claim=await prisma.careDocument.updateMany({where:{id:doc.id,...eligible},data:{status:'EXTRACTING',extractionStartedAt:started,extractionNote:'Local extraction in progress. No care instruction is active until reviewed.'}});if(!claim.count)continue;
  let extraction:{text:string;note:string};
  try{extraction=await extractDocument(doc.storageKey,doc.mime);}catch{extraction={text:'',note:'Unable to read the protected original. Restore the file or upload a new copy; no care action was activated.'};}
  await prisma.$transaction(async tx=>{const updated=await tx.careDocument.updateMany({where:{id:doc.id,status:'EXTRACTING',extractionStartedAt:started},data:{text:extraction.text,extractionNote:extraction.note,status:extraction.text?'REVIEW_READY':'NEEDS_TEXT'}});if(updated.count&&extraction.text)await tx.careSuggestion.createMany({data:suggestionsFromText(extraction.text).map(s=>({...s,documentId:doc.id}))});});processed++;
 }
 return processed;
}

// Refresh only unreviewed suggestions. Source text, reviewed decisions and care
// actions stay intact, including documents already referenced by approved care.
export async function rescanDocumentSuggestions(actor:Actor,id:string){
 admin(actor);
 await prisma.$transaction(async tx=>{
  const doc=await tx.careDocument.findUniqueOrThrow({where:{id},include:{suggestions:true}});
  await checkClient(tx,actor,doc.clientId);
  if(['PROCESSING','EXTRACTING'].includes(doc.status))throw new Error('Wait for document text extraction to finish.');
  if(!doc.text.trim())throw new Error('Add text verified against the original document before scanning.');
  const reviewed=doc.suggestions.filter(s=>s.status!=='PENDING');
  const candidates=suggestionsFromText(doc.text).filter(s=>!reviewed.some(r=>r.template===s.template&&r.excerpt===s.excerpt));
  await tx.careSuggestion.deleteMany({where:{documentId:id,status:'PENDING'}});
  await tx.careSuggestion.createMany({data:candidates.map(s=>({...s,documentId:id}))});
  await audit(tx,actor,'RESCAN_RESIDENT_INSTRUCTIONS',id);
 });
}
