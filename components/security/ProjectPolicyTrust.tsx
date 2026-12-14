"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStore } from "@/lib/store";
import { acceptProjectPolicy, policyCheckpoint, prepareProjectPolicy, savePolicyCheckpoint } from "@/lib/crypto/runtime";
import { projectPolicyFingerprint, type ProjectPolicy } from "@/lib/crypto/projectPolicy";
import { RECHECK_GRANTS } from "@/lib/data/supabase";
import { Button, Card, inputCls } from "@/components/ui";
import { refreshKeys, rotateTrustedProject } from "@/lib/crypto/runtime";
import { contentHeadStore } from "@/lib/crypto/keystore";
import { contentCheckpointFingerprint, verifyTransferredContentCheckpoint, type ContentCheckpoint } from "@/lib/crypto/contentCheckpoint";
import { projectName } from "@/lib/projectName";
import { CryptoError } from "@/lib/crypto/cryptoErrors";

type PolicyErrorCode = "readError" | "untrustedPolicy" | "upgradeFirst" | "policyExists" | "contentNotTrusted" | "verifyPolicyFirst";
class PolicyError extends Error {
  constructor(readonly code: PolicyErrorCode) { super(code); }
}
const policyError = (error: unknown): Error => error instanceof PolicyError || error instanceof CryptoError ? error : new Error();

function usePolicyErrorMessage() {
  const t = useTranslations("policyTrust");
  const cryptoError = useTranslations("cryptoErrors");
  return (error: unknown) => error instanceof PolicyError ? t(error.code) : cryptoError(error instanceof CryptoError ? error.code : "unexpected");
}

export function ProjectPolicyTrust() {
  const t = useTranslations("policyTrust");
  const errorMessage = usePolicyErrorMessage();
  const common = useTranslations("common");
  const userId = useStore(s => s.currentUserId)!;
  const projects = useStore(s => s.projects);
  const members = useStore(s => s.members);
  const [codes, setCodes] = useState<Record<string,string>>({});
  const [entered, setEntered] = useState<Record<string,string>>({});
  const [error, setError] = useState<Error | null>(null);
  const [busy, setBusy] = useState(false);
  const [legacyConfirmed, setLegacyConfirmed] = useState<Record<string,boolean>>({});
  useEffect(() => {
    let live = true;
    void Promise.all(projects.filter(p => p.encrypted).map(async p => {
      const policy = policyCheckpoint(userId,p.id);
      return [p.id,policy ? await projectPolicyFingerprint(policy) : ""] as const;
    })).then(rows => { if(live) setCodes(Object.fromEntries(rows)); }).catch(() => { if (live) setError(new PolicyError("readError")); });
    return () => { live = false; };
  },[projects,userId]);
  const act = async (fn:()=>Promise<void>) => {
    setBusy(true); setError(null);
    try { await fn(); window.dispatchEvent(new Event(RECHECK_GRANTS)); window.location.reload(); }
    catch(e) { setError(policyError(e)); }
    finally { setBusy(false); }
  };
  return <Card className="space-y-4">
    <h3 className="font-medium">{t("title")}</h3>
    <p className="text-sm text-muted">{t("description")}</p>
    {error !== null && <p role="alert" className="text-red">{errorMessage(error)}</p>}
    {projects.filter(p => p.encrypted).map(p => <div key={p.id} className="space-y-2 border-t border-line pt-3">
      <div>{projectName(p, common("lockedProject"))} · {t("encrypted")}</div>
      {p.rotationRequired && <p role="status" className="text-sm text-red">{t("rotationRequired")}</p>}
      {codes[p.id] ? <>
        <div data-testid={`project-policy-${p.id}`} dir="ltr" className="break-all font-mono text-xs">{codes[p.id]}</div>
        {p.encrypted && !p.locked && p.supervisorIds.includes(userId) && <Button disabled={busy} onClick={()=>act(async()=>{
          await refreshKeys(userId);
          const trusted = policyCheckpoint(userId,p.id);
          if (!trusted || !trusted.supervisors.includes(userId)) throw new PolicyError("untrustedPolicy");
          await rotateTrustedProject(userId,p.id);
        })}>{t("rotateKey")}</Button>}
      </> : <>
        <input className={inputCls} dir="ltr" aria-label={t("policyFingerprint", { name: projectName(p, common("lockedProject")) })} placeholder={t("trustedFingerprint")} value={entered[p.id] ?? ""} onChange={e=>setEntered({...entered,[p.id]:e.target.value})}/>
        <Button disabled={busy || !entered[p.id]} onClick={()=>act(async()=>{
          const {data,error}=await (supabaseBrowser() as unknown as SupabaseClient).from("projects").select("security_manifest").eq("id",p.id).single();
          if(error || !data?.security_manifest) throw new PolicyError("upgradeFirst");
          await acceptProjectPolicy(userId,data.security_manifest as ProjectPolicy,entered[p.id]);
        })}>{t("verifyFingerprint")}</Button>
        {p.supervisorIds.includes(userId) && <>
          <ul className="text-sm">{p.memberIds.map(id=><li key={id}>{members.find(m=>m.id===id)?.name ?? id} · {p.supervisorIds.includes(id) ? t("supervisor") : t("member")} <span dir="ltr">({id})</span></li>)}</ul>
          <label className="flex gap-2 text-sm"><input type="checkbox" checked={!!legacyConfirmed[p.id]} onChange={e=>setLegacyConfirmed({...legacyConfirmed,[p.id]:e.target.checked})}/>{t("legacyConfirm", { members: p.memberIds.length, supervisors: p.supervisorIds.length })}</label>
          <Button disabled={busy || !legacyConfirmed[p.id]} onClick={()=>act(async()=>{
            const policy=await prepareProjectPolicy(userId,p,true);
            const {data,error}=await (supabaseBrowser() as unknown as SupabaseClient).from("projects").update({security_manifest:policy}).eq("id",p.id).is("security_manifest",null).select("id");
            if(error) throw error;
            if(!data?.length) throw new PolicyError("policyExists");
            savePolicyCheckpoint(userId,policy);
            await contentHeadStore.trust(userId,p.id);
          })}>{t("acceptLegacyPolicy")}</Button>
        </>}
      </>}
      {codes[p.id] && p.encrypted && <ContentCheckpointTransfer userId={userId} projectId={p.id}/>}
    </div>)}
  </Card>;
}

function ContentCheckpointTransfer({userId,projectId}:{userId:string;projectId:string}) {
  const t = useTranslations("policyTrust");
  const errorMessage = usePolicyErrorMessage();
  const legacyPolicy=policyCheckpoint(userId,projectId);
  const legacyBaseline=!!legacyPolicy && !legacyPolicy.authorities && legacyPolicy.supervisors.includes(userId);
  const [baselineConfirmed,setBaselineConfirmed]=useState(false);
  const [text,setText]=useState("");
  const [digest,setDigest]=useState("");
  const [error,setError]=useState<Error | null>(null);
  const [busy,setBusy]=useState(false);
  const run=async(fn:()=>Promise<void>)=>{setBusy(true);setError(null);try{await fn();}catch(e){setError(policyError(e));}finally{setBusy(false);}};
  return <div className="space-y-2">
    {legacyBaseline && <>
      <label className="flex gap-2 text-sm"><input type="checkbox" checked={baselineConfirmed} onChange={e=>setBaselineConfirmed(e.target.checked)}/>{t("baselineConfirm")}</label>
      <Button disabled={busy || !baselineConfirmed} onClick={()=>run(async()=>{
        await contentHeadStore.trust(userId,projectId);
        window.location.reload();
      })}>{t("acceptBaseline")}</Button>
    </>}
    <p className="text-sm text-muted">{t("transferHint")}</p>
    <Button disabled={busy} onClick={()=>run(async()=>{
      if(!await contentHeadStore.isTrusted(userId,projectId)) throw new PolicyError("contentNotTrusted");
      const policy=policyCheckpoint(userId,projectId);
      if(!policy) throw new PolicyError("untrustedPolicy");
      const checkpoint:ContentCheckpoint={schema:1,projectId,policySignature:policy.signature,heads:await contentHeadStore.list(userId,projectId)};
      setText(JSON.stringify(checkpoint));setDigest(await contentCheckpointFingerprint(checkpoint));
    })}>{t("copyCheckpoint")}</Button>
    <textarea dir="ltr" className={inputCls} rows={3} aria-label={t("contentCheckpoint")} value={text} onChange={e=>setText(e.target.value)}/>
    <input dir="ltr" className={inputCls} aria-label={t("independentFingerprint")} value={digest} onChange={e=>setDigest(e.target.value)}/>
    <Button disabled={busy || !text || !digest} onClick={()=>run(async()=>{
      const policy=policyCheckpoint(userId,projectId);
      if(!policy) throw new PolicyError("verifyPolicyFirst");
      const checkpoint=JSON.parse(text) as ContentCheckpoint;
      await verifyTransferredContentCheckpoint(checkpoint,projectId,policy.signature,digest);
      await contentHeadStore.advance(userId,checkpoint.heads);
      await contentHeadStore.trust(userId,projectId);
      window.dispatchEvent(new Event(RECHECK_GRANTS));window.location.reload();
    })}>{t("acceptCheckpoint")}</Button>
    {error !== null && <p role="alert" className="text-red">{errorMessage(error)}</p>}
  </div>;
}
