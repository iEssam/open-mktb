import { CryptoError } from "./cryptoErrors";

interface Journal {
  list(owner:string):Promise<{kind:string;id:string}[]>;
  load<T>(owner:string,kind:string,id:string):Promise<T|null>;
  remove(owner:string,kind:string,id:string):Promise<void>;
}

export function withSessionOperations(
  journal: Pick<Journal, "load" | "remove"> & { save(owner: string, kind: string, id: string, request: unknown): Promise<void> },
  scopeKind = (kind: string) => kind,
) {
  const entries = new Map<string, unknown>();
  const keyOf = (owner: string, kind: string, id: string) => JSON.stringify([owner, scopeKind(kind), id]);
  return {
    clearSession: () => entries.clear(),
    async load<T>(owner: string, kind: string, id: string): Promise<T | null> {
      const key = keyOf(owner, kind, id);
      return entries.has(key) ? entries.get(key) as T : journal.load<T>(owner, kind, id);
    },
    async save(owner: string, kind: string, id: string, request: unknown, allowWithoutDevice: boolean) {
      const key = keyOf(owner, kind, id);
      try {
        await journal.save(owner, kind, id, request);
      } catch (error) {
        if (!allowWithoutDevice || !(error instanceof CryptoError) || error.code !== "recoveryDeviceKeyRequired") throw error;
        entries.set(key, request);
      }
    },
    async remove(owner: string, kind: string, id: string) {
      if (!entries.delete(keyOf(owner, kind, id))) await journal.remove(owner, kind, id);
    },
  };
}

export type SettledRecoveryFailure = { kind: string; id: string; error: unknown };

export async function recoverOperations(
  owner:string,
  journal:Journal,
  apply:(kind:string,id:string,request:unknown)=>Promise<void>,
):Promise<SettledRecoveryFailure[]> {
  const entries=await journal.list(owner);
  entries.sort((a,b)=>Number(b.kind==="project")-Number(a.kind==="project"));
  const settled:SettledRecoveryFailure[]=[];
  for(const {kind,id} of entries) {
    const request=await journal.load(owner,kind,id);
    if(!request) continue;
    try {
      await apply(kind,id,request);
    } catch(error) {
      if(await journal.load(owner,kind,id)) throw error;
      settled.push({kind,id,error});
      continue;
    }
    await journal.remove(owner,kind,id);
  }
  return settled;
}
