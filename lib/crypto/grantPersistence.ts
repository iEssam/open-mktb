import { codedError } from "../errors";
type Result={error:{code?:string;message:string}|null};
export async function insertMissingGrants<T>(rows:T[],insert:(rows:T[])=>PromiseLike<Result>):Promise<void> {
  if(!rows.length) return;
  const {error}=await insert(rows);
  if(!error) return;
  if(error.code!=="23505") throw codedError(error);
  for(const row of rows) {
    const one=await insert([row]);
    if(one.error && one.error.code!=="23505") throw new Error(one.error.message);
  }
}
