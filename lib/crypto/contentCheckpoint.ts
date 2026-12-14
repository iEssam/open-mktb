import { CryptoError } from "./cryptoErrors";
import { envelopeRevision, envelopeVersion } from "./aead";
import { utf8 } from "./bytes";

export interface ContentHead {
  projectId:string; table:string; rowId:string; field:string;
  parentTaskId?:string;
  revision:number; keyVersion:number; digest:string;
}
export class DeletedContentError extends Error {}
export function assertObservedRecordsPresent(heads:ContentHead[],rows:Record<string,{id:unknown}[]>):void {
  const deleted=new Set(heads.filter(h=>h.field==="__deleted").map(h=>JSON.stringify([h.table,h.rowId])));
  for(const table of ["tasks","sprints","subtasks","task_links","comments","activity","nudges"]) {
    if(!rows[table]) continue;
    const present=new Set(rows[table].map(r=>r.id));
    if(heads.some(h=>h.table===table && h.field!=="__deleted" && !present.has(h.rowId) && !deleted.has(JSON.stringify([table,h.rowId])) && !(h.parentTaskId && deleted.has(JSON.stringify(["tasks",h.parentTaskId]))))) throw new CryptoError("missingEncryptedRecord", "Previously verified encrypted record is missing without an authenticated deletion");
  }
}
export const contentHeadId=(head:Pick<ContentHead,"projectId"|"table"|"rowId"|"field">)=>JSON.stringify([head.projectId,head.table,head.rowId,head.field]);
async function hash(text:string):Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",utf8(text))),b=>b.toString(16).padStart(2,"0")).join("");
}
export async function contentHead(projectId:string,table:string,rowId:string,field:string,envelope:string,parentTaskId?:string):Promise<ContentHead> {
  return {projectId,table,rowId,field,...(parentTaskId ? {parentTaskId}:{}),revision:envelopeRevision(envelope),keyVersion:envelopeVersion(envelope),digest:await hash(envelope)};
}
export function advanceContentHead(previous:ContentHead|null,next:ContentHead):ContentHead {
  if(!Number.isSafeInteger(next.revision) || next.revision<0 || !Number.isSafeInteger(next.keyVersion) || next.keyVersion<1 || !/^[a-f0-9]{64}$/.test(next.digest)) throw new CryptoError("invalidContentCheckpoint", "Invalid content checkpoint");
  if(previous) {
    if(previous.parentTaskId && previous.parentTaskId!==next.parentTaskId) throw new CryptoError("contentParentChanged", "Previously observed record parent changed");
    if(contentHeadId(previous)!==contentHeadId(next) || next.revision<previous.revision || next.keyVersion<previous.keyVersion) throw new CryptoError("contentRollback", "Encrypted content rollback detected");
    if(next.revision===previous.revision && next.digest!==previous.digest) throw new CryptoError("contentConflict", "Conflicting encrypted content at the same revision");
  }
  return next;
}
export interface ContentCheckpoint {
  schema:1; projectId:string; policySignature:string; heads:ContentHead[];
}
const checkpointText=(checkpoint:ContentCheckpoint)=>JSON.stringify(["office-content-checkpoint-v1",checkpoint.projectId,checkpoint.policySignature,
  [...checkpoint.heads].sort((a,b)=>contentHeadId(a)<contentHeadId(b) ? -1 : contentHeadId(a)>contentHeadId(b) ? 1 : 0).map(h=>[h.projectId,h.table,h.rowId,h.field,h.revision,h.keyVersion,h.digest,h.parentTaskId ?? null])]);
export const contentCheckpointFingerprint=(checkpoint:ContentCheckpoint)=>hash(checkpointText(checkpoint));
export async function verifyTransferredContentCheckpoint(checkpoint:ContentCheckpoint,projectId:string,policySignature:string,independentDigest:string):Promise<void> {
  if(checkpoint.schema!==1 || checkpoint.projectId!==projectId || checkpoint.policySignature!==policySignature || !Array.isArray(checkpoint.heads) || checkpoint.heads.length>100000) throw new CryptoError("contentCheckpointScope", "Content checkpoint scope mismatch");
  const seen=new Set<string>();
  for(const head of checkpoint.heads) {
    if(head.projectId!==projectId || seen.has(contentHeadId(head))) throw new CryptoError("invalidContentEntries", "Invalid content checkpoint entries");
    advanceContentHead(null,head);seen.add(contentHeadId(head));
  }
  if(await contentCheckpointFingerprint(checkpoint)!==independentDigest.replace(/\s/g,"").toLowerCase()) throw new CryptoError("contentFingerprintMismatch", "Content checkpoint fingerprint mismatch");
}
