"use client";
import {useEffect,useRef,useState} from "react";
import {useTranslations} from "next-intl";
import {motion} from "motion/react";
import {RefreshCw,RotateCcw,X} from "lucide-react";
import {Avatar,Button,PlateNumber,cx} from "@/components/ui";
import { LoadingStatus } from "@/components/ui/LoadingFeedback";
import {firstName} from "@/lib/format";
import {FlipCard} from "./FlipCard";
import {useMe,useStore} from "@/lib/store";
import {POINTS,type Points} from "@/lib/types";
import {supabaseBrowser} from "@/lib/supabase/client";
import {PokerError,pokerCommand,pokerSnapshot,type PokerErrorCode,type PokerSnapshot} from "@/lib/data/sharedPoker";

export function SharedPoker({taskId}:{taskId:string}) {
  const t=useTranslations("poker");
  const errorText=useTranslations("pokerErrors");
  const errorCode=(error:unknown):PokerErrorCode=>error instanceof PokerError ? error.code : "generic";
  const me=useMe()!;
  const task=useStore(s=>s.tasks.find(t=>t.id===taskId));
  const members=useStore(s=>s.members),close=useStore(s=>s.closePoker);
  const [snapshot,setSnapshot]=useState<PokerSnapshot|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState<PokerErrorCode|"connectionError"|null>(null),[chosen,setChosen]=useState<Points|null>(null),[early,setEarly]=useState(false);
  const latest=useRef<PokerSnapshot|null>(null),alive=useRef(false),inFlight=useRef(false),generation=useRef(0);
  const apply=(value:PokerSnapshot,epoch:number)=>{if(alive.current&&generation.current===epoch&&!(latest.current?.id===value.id&&latest.current.revision>value.revision)){latest.current=value;setSnapshot(value);}};
  const refresh=async()=>{const epoch=generation.current;if(!latest.current)return;try{apply(await pokerSnapshot(latest.current.id),epoch);}catch(e){if(alive.current&&generation.current===epoch)setError(errorCode(e));}};
  const command=async(action:string,extra:Record<string,unknown>={})=>{
    if(inFlight.current)return;const epoch=generation.current;inFlight.current=true;setBusy(true);setError(null);
    try{apply(await pokerCommand(me.id,taskId,action,latest.current,extra),epoch);}
    catch(e){if(alive.current&&generation.current===epoch){setError(errorCode(e));await refresh();}}
    finally{if(generation.current===epoch){inFlight.current=false;if(alive.current){setBusy(false);void refresh();}}}
  };
  const reload=()=>latest.current ? refresh() : command("open");
  useEffect(()=>{
    const epoch=++generation.current;alive.current=true;inFlight.current=false;latest.current=null;setSnapshot(null);setBusy(false);setError(null);
    const sb=supabaseBrowser();
    const channel=sb.channel(`poker-${taskId}-${crypto.randomUUID()}`).on("postgres_changes",{event:"*",schema:"public",table:"poker_sessions",filter:`task_id=eq.${taskId}`},()=>void refresh()).subscribe(status=>{
      if(!alive.current||generation.current!==epoch)return;
      if(status==="SUBSCRIBED") void reload();
      if(status==="CHANNEL_ERROR")setError("connectionError");
    });
    const focus=()=>void reload();window.addEventListener("focus",focus);window.addEventListener("online",focus);
    return()=>{alive.current=false;generation.current++;void sb.removeChannel(channel);window.removeEventListener("focus",focus);window.removeEventListener("online",focus);};
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[taskId,me.id]);
  const revealed=snapshot?.status==="revealed"||snapshot?.status==="closed",ended=snapshot?.status==="closed"||snapshot?.status==="cancelled";
  const participants=snapshot?.participants??[];
  const mine=participants.find(p=>p.userId===me.id);
  const voted=participants.filter(p=>p.hasVoted).length;
  const values=participants.map(p=>p.value).filter((v):v is number=>v!=null);
  const counts=values.reduce<Record<number,number>>((a,v)=>((a[v]=(a[v]??0)+1),a),{});
  const suggested=(Object.entries(counts).sort((a,b)=>b[1]-a[1]||Number(b[0])-Number(a[0]))[0]?.[0]??null) as string|null;
  const finalPick=chosen??(suggested?Number(suggested) as Points:null);
  const spread=values.length?POINTS.indexOf(Math.max(...values) as Points)-POINTS.indexOf(Math.min(...values) as Points):0;
  const name=(id:string)=>id===me.id?t("you"):firstName(members.find(m=>m.id===id)?.name??t("member"));
  const lo=participants.find(p=>p.value!=null&&p.value===Math.min(...values)),hi=participants.find(p=>p.value!=null&&p.value===Math.max(...values));
  useEffect(()=>{if(!revealed)setChosen(null);},[revealed,snapshot?.round]);
  return <div>
    <div className="flex items-start justify-between gap-4">
      <div>
        <div className="eyebrow text-muted">{t("title")} · {task?.key}</div>
        <h2 className="mt-1 text-26 display">{task?.title}</h2>
        {task?.description && <p className="mt-2 whitespace-pre-line text-14 leading-7 text-muted">{task.description}</p>}
        <p className="mt-2 text-14 text-muted">{ended?(snapshot?.status==="closed"?t("sessionCompleted"):t("sessionCanceled")):revealed?t("discuss"):t("secretVote")}</p>
      </div>
      <button onClick={()=>close(null)} className="rounded-full p-2 text-muted hover:bg-surface-2 hover:text-text" aria-label={t("close")}><X size={20}/></button>
    </div>

    <div className="mt-6 rounded-28 p-5" style={{background:"var(--green)"}}>
      {snapshot?<div className="flex flex-wrap justify-center gap-4">
        {participants.map(p=>{const member=members.find(m=>m.id===p.userId);return <div key={p.userId} className="flex flex-col items-center gap-2">
          <FlipCard value={(p.value??undefined) as Points|undefined} voted={p.hasVoted} revealed={revealed} mine={p.userId===me.id}/>
          <div className="flex items-center gap-1.5 text-12 font-medium text-white">{member&&<Avatar member={member} size={20}/>} {name(p.userId)}</div>
        </div>;})}
      </div>:<div className="flex h-[118px] items-center justify-center text-14 text-white/80" role="status">{error?t("openFailed"):t("opening")}</div>}
      {snapshot&&<div className="mt-4 text-center text-13 font-medium text-white/85" aria-live="polite">
        {participants.length===0?t("noVoters"):revealed?t("revealed"):voted===participants.length?t("allVoted"):t("voted", {count:voted,total:participants.length})}
      </div>}
    </div>

    {snapshot&&!ended&&!revealed&&<>
      <div className="mt-6 text-13 font-medium text-muted">{mine?t("chooseCard"):(snapshot.can_control?t("managerOnly"):t("observerOnly"))}</div>
      {mine&&<div className="mt-3 flex flex-wrap items-end gap-2">
        {POINTS.map(p=><motion.button key={p} whileHover={{y:-6,rotate:-6}} whileTap={{scale:0.92}} disabled={busy} onClick={()=>void command("vote",{points:p})} aria-label={t("weight", {n:p})} aria-pressed={mine.value===p}
          className={cx("rounded-full transition disabled:cursor-wait",mine.value!=null&&mine.value!==p&&"opacity-50 hover:opacity-100")}>
          <PlateNumber value={p} size={64} active={mine.value===p}/>
        </motion.button>)}
      </div>}
      {snapshot.can_control&&<div className="mt-6 flex flex-wrap items-center gap-2">
        <Button variant="solid" disabled={busy||voted===0} onClick={()=>{if(participants.some(p=>!p.hasVoted))setEarly(true);else void command("reveal");}}>{t("reveal")}</Button>
        <Button variant="ghost" disabled={busy} onClick={()=>void command("cancel")}>{t("cancelSession")}</Button>
      </div>}
      {early&&<motion.div initial={{opacity:0,y:6}} animate={{opacity:1,y:0}} role="alertdialog" aria-label={t("earlyReveal")} className="mt-4 rounded-14 p-4 text-14" style={{background:"color-mix(in oklab, var(--yellow) 18%, var(--surface))"}}>
        <p>{t.rich("earlyQuestion", {n:participants.length-voted,strong:(chunks)=><b className="font-medium">{chunks}</b>})}</p>
        <div className="mt-3 flex flex-wrap gap-2"><Button variant="solid" onClick={()=>{setEarly(false);void command("reveal",{allowEarly:true});}}>{t("revealAvailable")}</Button><Button variant="ghost" onClick={()=>setEarly(false)}>{t("wait")}</Button></div>
      </motion.div>}
    </>}

    {snapshot&&!ended&&revealed&&<motion.div initial={{opacity:0,y:8}} animate={{opacity:1,y:0}} transition={{delay:0.5}} className="mt-6 space-y-4">
      {spread>=2&&lo&&hi?<div className="rounded-14 p-4 text-14 leading-7" style={{background:"color-mix(in oklab, var(--yellow) 18%, var(--surface))"}}>
        {t.rich("difference", {high:name(hi.userId),highValue:hi.value ?? 0,low:name(lo.userId),lowValue:lo.value ?? 0,strong:(chunks)=><b className="font-medium">{chunks}</b>})}
      </div>:values.length>0?<div className="rounded-14 p-4 text-14" style={{background:"color-mix(in oklab, var(--green) 16%, var(--surface))"}}>{t.rich("agreement", {strong:(chunks)=><b className="font-medium">{chunks}</b>})}</div>:null}
      {snapshot.can_control?<>
        <div className="text-13 font-medium text-muted">{t("approveWeight")}</div>
        <div className="flex flex-wrap items-center gap-1.5">
          {POINTS.map(p=><button key={p} onClick={()=>setChosen(p)} aria-label={t("weight", {n:p})} aria-pressed={finalPick===p} className={cx("relative rounded-full transition hover:-translate-y-0.5",finalPick!==p&&!counts[p]&&"opacity-40 hover:opacity-100")}>
            <PlateNumber value={p} size={52} active={finalPick===p}/>
            {!!counts[p]&&<span className="num absolute -end-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-text px-1 text-11 font-bold text-bg">×{counts[p]}</span>}
          </button>)}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="solid" disabled={busy||!finalPick} onClick={()=>finalPick&&void command("approve",{points:finalPick})}>{t("approveValue", {n:finalPick ?? 0})}</Button>
          <Button variant="soft" disabled={busy} onClick={()=>void command("restart")}><RotateCcw size={15}/> {t("anotherRound")}</Button>
        </div>
      </>:<p className="text-14 text-muted">{t("waitingApproval")}</p>}
    </motion.div>}

    {error&&<div role="alert" className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-14 p-4 text-14" style={{background:"color-mix(in oklab, var(--red) 12%, var(--surface))"}}>
      <span>{error === "connectionError" ? t(error) : errorText(error)}</span><Button variant="ghost" disabled={busy} onClick={()=>void reload()}><RefreshCw size={15}/> {t("refresh")}</Button>
    </div>}
    <p className="mt-6 text-12 text-muted">{busy ? <LoadingStatus label={t("saving")} /> : ended ? t("canClose") : t("closeKeepsSession")}</p>
  </div>;
}
