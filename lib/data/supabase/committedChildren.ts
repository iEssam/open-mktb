type Row=Record<string,unknown>;
type ChildTable="subtasks"|"task_links";
type Snapshot={tasks:Row[];subtasks:Row[];task_links:Row[]};
type Collection={revision:number;subtasks:Row[];task_links:Row[]};

export class CommittedChildren {
  private acknowledged=new Map<string,Collection>();
  clear() {this.acknowledged.clear();}

  rows(table:ChildTable,taskId:string,remote:Snapshot):Row[] {
    const local=this.acknowledged.get(taskId);
    const remoteRevision=Number(remote.tasks.find(r=>r.id===taskId)?.revision ?? 0);
    return local && local.revision>=remoteRevision ? local[table] : remote[table].filter(r=>r.task_id===taskId);
  }

  acknowledge(steps:Row[],remote:Snapshot):void {
    for(const step of steps.filter(s=>s.table==="tasks")) {
      const row=step.row as Row|undefined,taskId=String(step.id ?? row?.id);
      if(step.action==="delete") {this.acknowledged.delete(taskId);continue;}
      const collection:Collection={revision:Number(row?.revision ?? 1),subtasks:[],task_links:[]};
      for(const table of ["subtasks","task_links"] as const) {
        const records=new Map(this.rows(table,taskId,remote).map(r=>[r.id,{id:r.id,task_id:taskId,revision:r.revision}]));
        for(const child of steps.filter(s=>s.table===table)) {
          const patch=child.row as Row|undefined,id=child.id ?? patch?.id;
          if(child.action==="delete") records.delete(id);
          else if(patch?.task_id===taskId || records.has(id)) {
            records.set(id,{id,task_id:taskId,revision:patch?.revision ?? 1});
          }
        }
        collection[table]=[...records.values()];
      }
      this.acknowledged.set(taskId,collection);
    }
  }
}
