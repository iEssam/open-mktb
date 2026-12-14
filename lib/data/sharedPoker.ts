import { supabaseBrowser } from "../supabase/client";
import { securityOperationJournal } from "../crypto/keystore";
import { isDefinitiveRejection } from "../crypto/operationErrors";
import { withSessionOperations } from "../crypto/operationRecovery";
import { codeOf, reasonOf } from "../errors";
import type { SupabaseClient } from "@supabase/supabase-js";

export interface PokerSnapshot {
  id:string; task_id:string; project_id:string; status:"voting"|"revealed"|"closed"|"cancelled";
  round:number; revision:number; can_control:boolean;
  participants:{userId:string;hasVoted:boolean;value:number|null}[];
}
export interface PokerRequest { operation_id:string;task_id:string;action:string;payload:Record<string,unknown> }
const client=()=>supabaseBrowser() as unknown as SupabaseClient;
const pokerOperations = withSessionOperations(securityOperationJournal);
export const clearPokerSessionOperations = pokerOperations.clearSession;
export type PokerErrorCode = "sessionChanged" | "taskChanged" | "confirmEarly" | "alreadyRevealed" | "revealFirst" | "invalidVote" | "controlRequired" | "readOnly" | "taskUnavailable" | "sessionUnavailable" | "inactive" | "network" | "generic" | "offline" | "recovered" | "accountChanged";
const REASONS: Record<string, PokerErrorCode> = {
  session_changed: "sessionChanged", task_changed: "taskChanged", confirm_early: "confirmEarly", already_revealed: "alreadyRevealed",
  reveal_first: "revealFirst", invalid_vote: "invalidVote", control_required: "controlRequired", read_only: "readOnly",
  task_unavailable: "taskUnavailable", session_unavailable: "sessionUnavailable", inactive: "inactive",
};
export class PokerError extends Error {
  constructor(public readonly code: PokerErrorCode, message: string) { super(message); this.name = "PokerError"; }
}
export function pokerErrorCode(error: unknown): PokerErrorCode {
  const reason = reasonOf(error);
  if (reason && Object.hasOwn(REASONS, reason)) return REASONS[reason];
  return codeOf(error) ? "generic" : "network";
}
function serverError(error: { message: string; code?: string | null; details?: string | null }): PokerError {
  return new PokerError(pokerErrorCode(error), error.message);
}
export async function settlePoker(owner:string,request:PokerRequest):Promise<PokerSnapshot> {
  const {data,error}=await client().rpc("poker_command",request);
  if(error) {
    if(isDefinitiveRejection(error)) await pokerOperations.remove(owner,"poker",request.task_id);
    throw serverError(error);
  }
  if((await client().auth.getSession()).data.session?.user.id!==owner) throw new PokerError("accountChanged", "Session changed");
  await pokerOperations.remove(owner,"poker",request.task_id);
  return data as PokerSnapshot;
}
export async function pokerCommand(owner:string,taskId:string,action:string,snapshot:PokerSnapshot|null,extra:Record<string,unknown>={}):Promise<PokerSnapshot> {
  if(!navigator.onLine) throw new PokerError("offline", "Network connection required");
  const pending=await pokerOperations.load<PokerRequest>(owner,"poker",taskId);
  if(pending) {
    const recovered = await settlePoker(owner,pending);
    if (action === "open") return recovered;
    throw new PokerError("recovered", "Previous operation recovered");
  }
  const payload:Record<string,unknown>={sessionId:snapshot?.id,round:snapshot?.round,revision:snapshot?.revision,...extra};
  if(action==="approve") {
    const {data,error}=await client().from("tasks").select("revision").eq("id",taskId).single();
    if(error) throw serverError(error);
    payload.taskRevision=data.revision;
  }
  const request:PokerRequest={operation_id:crypto.randomUUID(),task_id:taskId,action,payload};
  await pokerOperations.save(owner,"poker",taskId,request,true);
  return settlePoker(owner,request);
}
export async function pokerSnapshot(id:string):Promise<PokerSnapshot> {
  const {data,error}=await client().rpc("poker_snapshot",{session_id:id});
  if(error) throw serverError(error);return data as PokerSnapshot;
}
