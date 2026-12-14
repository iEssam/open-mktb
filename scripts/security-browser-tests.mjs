import {spawn,spawnSync} from 'node:child_process';
import {readFileSync,existsSync,writeFileSync,unlinkSync} from 'node:fs';
import {tmpdir,homedir} from 'node:os';
import {join} from 'node:path';
import {randomUUID,randomBytes} from 'node:crypto';
import assert from 'node:assert/strict';
import {createClient} from '@supabase/supabase-js';
import {chromium} from 'playwright';

import {fixture} from './self-host-fixture.mjs';

const selfHosted=process.argv.includes('--self-hosted');
function localConfig() {
  const state=JSON.parse(readFileSync(join(tmpdir(),'al-maktab-security-browser-state.json'),'utf8'));
  if(!state.id.startsWith('al-maktab-security-')) throw new Error('Only the isolated test stack is allowed');
  const status=spawnSync(process.env.SUPABASE_CLI_BIN || 'supabase',['status','--workdir',state.workdir,'-o','json'],{encoding:'utf8',windowsHide:true});
  if(status.status!==0) throw new Error('Start the isolated browser stack first');
  const config=JSON.parse(status.stdout);
  assert.equal(config.API_URL,'http://127.0.0.1:55431');
  return config;
}
const config=selfHosted ? fixture() : localConfig();
const admin=createClient(config.API_URL,config.SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
const password=randomBytes(24).toString('base64url'),run=randomUUID().slice(0,8);
const ownerEmail=`security-owner-${run}@example.test`,guestEmail=`security-guest-${run}@example.test`;
const guestName="Synthetic security guest "+run;
const users=[];
const projects=[];
let app,browser;
const appURL=config.origin ?? 'http://127.0.0.1:4317';
const testTsconfig='.security-test-tsconfig.json';
const passed=[];
const realtimeTasks=new WeakMap();
const pass=label=>{passed.push(label);console.log(`PASS ${label}`);};
async function checked(promise) {const result=await promise;if(result.error) throw new Error(`Local fixture operation failed (${result.error.code ?? result.error.status ?? 'provider'})`);return result.data;}
async function login(page,email) {
  await page.goto(`${appURL}/login?next=/security`);
  await page.locator('input[type=email]').fill(email);
  await page.locator('input[type=password]').fill(password);
  await page.getByRole('button',{name:'ادخل',exact:true}).click();
  await page.waitForURL(url=>['/security','/settings'].includes(url.pathname));
}
async function setup(page) {
  await page.getByRole('button',{name:'ابدأ الإعداد',exact:true}).click();
  await page.locator('ol[dir=ltr] li').first().waitFor();
  const words=await page.locator('ol[dir=ltr] li').evaluateAll(nodes=>nodes.map(n=>n.textContent.replace(/^\s*\d+\s*/,'').trim()));
  if(words.length!==24) throw new Error('Synthetic recovery phrase was not rendered');
  await page.getByRole('button',{name:'كتبتها، التالي',exact:true}).click();
  const fields=page.locator('input[id^="confirm-word-"]');
  for(let i=0;i<await fields.count();i++) {
    const field=fields.nth(i),position=Number((await field.getAttribute('id')).match(/\d+$/)[0]);
    await field.fill(words[position]);
  }
  await page.getByRole('button',{name:'تأكيد ومتابعة',exact:true}).click();
  await page.getByRole('button',{name:'تخطَّ الملف، سأحفظ الكلمات على ورق فقط',exact:true}).click();
  await page.getByRole('button',{name:'أؤكد أني كتبتها في مكان آمن',exact:true}).click();
  await page.getByRole('button',{name:'إنهاء',exact:true}).click();
  await page.getByRole('heading',{name:'هذا الجهاز موثوق',exact:true}).waitFor();
  return words.join(' ');
}
async function freshContext(locale='ar') {
  const context=await browser.newContext();
  await context.addCookies([{name:'mktb-locale',value:locale,url:appURL}]);
  context.on('page',page=>{
    realtimeTasks.set(page,0);
    page.on('websocket',socket=>socket.on('framereceived',frame=>{
      try {
        const raw=JSON.parse(String(frame.payload));
        const event=Array.isArray(raw)?{event:raw[3],payload:raw[4]}:raw;
        if(event.event==='postgres_changes' && event.payload?.data?.table==='tasks') realtimeTasks.set(page,(realtimeTasks.get(page) ?? 0)+1);
      }catch{}
    }));
  });
  await context.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(['http:','https:'].includes(url.protocol) && !['127.0.0.1','localhost'].includes(url.hostname)) return route.abort();
    return route.continue();
  });
  context.setDefaultTimeout(45000);
  return context;
}
async function setupCode(page) {
  const code=await page.locator('div[aria-label="رمز الإعداد"]').textContent();
  assert.ok(code?.startsWith("MKTB1."),"Expected a signed setup code");
  return code;
}
async function inviteToProject(inviter,invitee,projectId,guestId) {
  await inviter.goto(`${appURL}/projects/${projectId}?tab=members`);
  await inviter.getByRole('button',{name:'دعوة عضو',exact:true}).click();
  await inviter.getByRole('button').filter({hasText:guestName}).click();
  const invitationCode=inviter.getByLabel('رمز الدعوة',{exact:true});
  await inviter.waitForFunction(()=>document.querySelector('input[aria-label="رمز الدعوة"]')?.value.startsWith('MKTBI'));
  assert.equal((await checked(admin.from('project_members').select('user_id').eq('project_id',projectId).eq('user_id',guestId))).length,0);
  assert.equal((await checked(admin.from('project_key_grants').select('key_version').eq('project_id',projectId).eq('recipient_user_id',guestId))).length,0);
  await invitee.goto(`${appURL}/projects/${projectId}`);
  await invitee.getByLabel('رمز الدعوة',{exact:true}).fill(await invitationCode.inputValue());
  await invitee.getByRole('button',{name:'تحقق وقبول',exact:true}).click();
  const joinCode=invitee.getByLabel('رمز الانضمام',{exact:true});
  await invitee.waitForFunction(()=>document.querySelector('input[aria-label="رمز الانضمام"]')?.value.startsWith('MKTBJ'));
  await inviter.getByLabel('رمز الانضمام',{exact:true}).fill(await joinCode.inputValue());
  const [memberCommit]=await Promise.all([
    inviter.waitForResponse(r=>r.url().endsWith('/rpc/commit_project_transition') && r.request().method()==='POST'),
    inviter.getByRole('button',{name:'تحقق وأضِف',exact:true}).click(),
  ]);
  assert.equal(memberCommit.ok(),true);
}
async function runSuite() {
  const defaultWorkspace=await checked(admin.from('workspaces').select('id').eq('is_default',true).single());
  await checked(admin.from('invitations').insert({email:ownerEmail,workspace_id:defaultWorkspace.id,grant_admin:true}));
  const created=selfHosted ? config.createOwner(ownerEmail,password) : await checked(admin.auth.admin.createUser({email:ownerEmail,password,email_confirm:true}));
  users.push(created.user.id);
  await checked(admin.from('profiles').update({onboarded:true,active:true,is_admin:true,full_name:'Synthetic security owner'}).eq('id',created.user.id));
  if(!selfHosted) {
    const tsconfig=JSON.parse(readFileSync('tsconfig.json','utf8'));
    tsconfig.include=[...tsconfig.include.filter(p=>!p.startsWith('.next-security-test')),'.next-security-test/types/**/*.ts'];
    writeFileSync(testTsconfig,JSON.stringify(tsconfig,null,2));
    app=spawn(process.execPath,['node_modules/next/dist/bin/next','dev','--hostname','127.0.0.1','-p','4317'],{
      windowsHide:true,stdio:['ignore','pipe','pipe'],env:{...process.env,NEXT_PUBLIC_SUPABASE_URL:config.API_URL,NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:config.ANON_KEY,SUPABASE_SECRET_KEY:config.SERVICE_ROLE_KEY,NEXT_PUBLIC_SITE_URL:appURL,REQUIRE_AUTH:'1',NEXT_PUBLIC_DEMO_MODE:'0',NEXT_PUBLIC_ENABLE_EN:'1',OFFICE_TEST_DIST_DIR:'.next-security-test',OFFICE_TEST_TSCONFIG:testTsconfig,NEXT_TELEMETRY_DISABLED:'1'},
    });
    app.stdout.resume();app.stderr.resume();
    let ready=false;
    for(let i=0;i<120;i++) {try {if((await fetch(`${appURL}/login`,{signal:AbortSignal.timeout(1000)})).ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,500));}
    if(!ready) throw new Error('Isolated Next server did not start');
  }
  const cached=join(homedir(),'AppData','Local','ms-playwright','chromium-1234','chrome-win64','chrome.exe');
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH || (existsSync(cached)?cached:undefined)});
  if(!selfHosted) {
    const englishContext=await freshContext('en');
    try {
      const english=await englishContext.newPage();
      await english.goto(`${appURL}/login?next=/security`);
      await english.locator('input[type=email]').fill(ownerEmail);
      await english.locator('input[type=password]').fill(password);
      await english.getByRole('button',{name:'Sign in',exact:true}).click();
      await english.waitForURL(url=>['/security','/settings'].includes(url.pathname));
      assert.deepEqual(await english.locator('html').evaluate(el=>({lang:el.lang,dir:el.dir})),{lang:'en',dir:'ltr'});
      pass('English authenticated security page uses English and LTR');
      await english.getByRole('button',{name:/Synthetic security owner/}).click();
      await english.getByLabel('Language').selectOption('ar');
      await english.waitForFunction(()=>document.documentElement.lang==='ar');
      assert.equal((await checked(admin.from('profiles').select('locale').eq('id',created.user.id).single())).locale,'ar');
      await english.getByLabel('اللغة').selectOption('en');
      await english.waitForFunction(()=>document.documentElement.lang==='en');
      assert.equal((await checked(admin.from('profiles').select('locale').eq('id',created.user.id).single())).locale,'en');
      assert.equal((await englishContext.cookies(appURL)).find(c=>c.name==='mktb-locale')?.value,'en');
      await english.reload({waitUntil:'networkidle'});
      assert.deepEqual(await english.locator('html').evaluate(el=>({lang:el.lang,dir:el.dir})),{lang:'en',dir:'ltr'});
      const newSession=await browser.newContext({locale:'ar-SA'});
      try {
        await newSession.route('**/*',route=>{
          const url=new URL(route.request().url());
          return ['http:','https:'].includes(url.protocol) && !['127.0.0.1','localhost'].includes(url.hostname) ? route.abort() : route.continue();
        });
        const returning=await newSession.newPage();
        await login(returning,ownerEmail);
        await returning.waitForFunction(()=>document.documentElement.lang==='en');
        assert.equal(await returning.locator('html').getAttribute('dir'),'ltr');
      } finally { await newSession.close(); }
      pass('language preference persists to profile, cookie, reload and a new session');
    } finally { await englishContext.close(); }
  }
  const contextA=await freshContext(),contextB=await freshContext(),a=await contextA.newPage(),b=await contextB.newPage();
  await login(a,ownerEmail);
  const phrase=await setup(a);
  pass('browser A: initial device enrollment and recovery phrase confirmation');
  if(!selfHosted) {
    await a.getByRole('button',{name:'المساعدة والاسترداد',exact:true}).click();
    await a.getByRole('button',{name:/مشروع مقفل على هذا الجهاز/}).click();
    await a.getByLabel('رمز الإعداد',{exact:true}).fill('not-a-setup-code');
    await a.getByRole('button',{name:'تحقّق وافتح المشاريع',exact:true}).click();
    await a.getByText('هذا ليس رمز إعداد. انسخه كاملاً من جهازك الموثوق.',{exact:true}).waitFor();
    await a.getByRole('button',{name:/Synthetic security owner/}).click();
    await a.getByLabel('اللغة').selectOption('en');
    await a.waitForFunction(()=>document.documentElement.lang==='en');
    await a.getByText('This is not a setup code. Copy it in full from your trusted device.',{exact:true}).waitFor();
    assert.equal(await a.getByLabel('Setup code',{exact:true}).inputValue(),'not-a-setup-code');
    await a.getByLabel('Language').selectOption('ar');
    await a.waitForFunction(()=>document.documentElement.lang==='ar');
    await a.getByText('هذا ليس رمز إعداد. انسخه كاملاً من جهازك الموثوق.',{exact:true}).waitFor();
    await a.getByRole('button',{name:/Synthetic security owner/}).click();
    pass('security validation error follows language switches without losing input');
  }
  await a.goto(`${appURL}/projects`);
  await a.getByRole('button',{name:'مشروع جديد',exact:true}).click();
  await a.getByPlaceholder('اسم المشروع',{exact:true}).fill(`Synthetic secure project ${run}`);
  await a.locator('[role="tab"][id$="-tab-team"]').click();
  await a.getByRole('switch',{name:/تشفير تام للمهام/}).click();
  const projectCommit=a.waitForResponse(r=>r.url().endsWith('/rpc/commit_project_transition') && r.request().method()==='POST');
  await a.getByRole('button',{name:'أنشئ المشروع',exact:true}).click();
  assert.equal((await projectCommit).ok(),true);
  await a.waitForURL(/\/projects\/[a-f0-9-]{36}$/);
  const projectId=new URL(a.url()).pathname.split('/').at(-1);projects.push(projectId);
  await a.goto(`${appURL}/projects/${projectId}/planning`);
  const title=`Synthetic confidential task ${run}`;
  let nextTitle=`Synthetic confidential revision ${run}`;
  await a.getByPlaceholder('اقترح مهمة جديدة…').fill(title);
  const contentCommit=a.waitForResponse(r=>r.url().endsWith('/rpc/commit_workspace_records') && r.request().method()==='POST');
  await a.getByRole('button',{name:'إضافة',exact:true}).click();
  assert.equal((await contentCommit).ok(),true);
  const stored=await checked(admin.from('tasks').select('id,title,description').eq('project_id',projectId).single());
  assert.equal(stored.title.startsWith('e3.'),true);
  assert.equal(stored.title.includes(title),false);
  pass('browser A: atomic encrypted project and authenticated task creation');
  if(selfHosted && process.argv.includes('--maintenance')) {
    const {rehearse}=await import('./self-host-maintenance.mjs');
    return rehearse({page:a,email:ownerEmail,password,userId:created.user.id,projectId,title});
  }
  await a.goto(`${appURL}/security`);
  const {workspaces}=await (await a.request.get(`${appURL}/api/workspaces`)).json();
  const invitation=await a.request.post(`${appURL}/api/workspaces/${workspaces[0].id}/invitations`,{data:{email:guestEmail},headers:{Origin:appURL}});
  assert.equal(invitation.status(),200);
  const {link}=await invitation.json();
  if(new URL(link).origin!==appURL) throw new Error('Invitation must target the isolated application');
  const guest=await checked(admin.from('profiles').select('id').eq('email',guestEmail).single());users.push(guest.id);
  await b.goto(link);
  await b.getByRole('button',{name:'المتابعة',exact:true}).click();
  await b.waitForURL('**/auth/set-password');
  await b.locator('input[type=password]').nth(0).fill(password);
  await b.locator('input[type=password]').nth(1).fill(password);
  await b.getByRole('button',{name:'حفظ ومتابعة',exact:true}).click();
  await b.waitForURL('**/onboarding');
  await b.getByPlaceholder('مثال: ريم العتيبي').fill(guestName);
  await b.locator('button[type=submit]').click();
  await b.waitForURL(url=>url.pathname!=='/onboarding');
  await b.goto(`${appURL}/security`);
  await setup(b);
  pass('browser B: invitation, password setup, onboarding and independent encryption identity');
  await inviteToProject(a,b,projectId,guest.id);
  await b.goto(`${appURL}/projects/${projectId}/planning`);
  await b.getByText(title,{exact:true}).waitFor();
  pass('two browsers: encrypted invitation verifies both identities before membership and key access');
  const guestClient=createClient(config.API_URL,config.ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
  await checked(guestClient.auth.signInWithPassword({email:guestEmail,password}));
  await checked(admin.from('profiles').update({active:false}).eq('id',guest.id));
  assert.equal((await checked(guestClient.from('tasks').select('id').eq('project_id',projectId))).length,0);
  await checked(admin.from('profiles').update({active:true}).eq('id',guest.id));
  pass('issued Auth session loses direct API reads on account deactivation');
  await a.goto(`${appURL}/projects/${projectId}?tab=members`);
  await a.getByRole('button',{name:'إدارة '+guestName,exact:true}).click();
  const [removed]=await Promise.all([
    a.waitForResponse(r=>r.url().endsWith('/rpc/commit_project_transition') && r.request().method()==='POST'),
    a.getByRole('button',{name:'إزالة من المشروع',exact:true}).click(),
  ]);
  assert.equal(removed.ok(),true);
  assert.equal((await checked(guestClient.from('tasks').select('id').eq('project_id',projectId))).length,0);
  assert.equal((await checked(guestClient.from('project_key_grants').select('key_version').eq('project_id',projectId))).length,0);
  const rotated=await checked(admin.from('projects').select('key_version,rotation_required').eq('id',projectId).single());
  assert.equal(rotated.key_version,2);assert.equal(rotated.rotation_required,false);
  await guestClient.auth.signOut({scope:'local'});
  pass('membership removal atomically rotates keys and denies direct API content/grant reads');
  await inviteToProject(a,b,projectId,guest.id);
  await b.goto(`${appURL}/projects/${projectId}/planning`);
  await b.getByText(title,{exact:true}).waitFor();
  await a.goto(`${appURL}/projects/${projectId}?tab=members`);
  await a.getByRole('button',{name:'إدارة '+guestName,exact:true}).click();
  const [removedAgain]=await Promise.all([
    a.waitForResponse(r=>r.url().endsWith('/rpc/commit_project_transition') && r.request().method()==='POST'),
    a.getByRole('button',{name:'إزالة من المشروع',exact:true}).click(),
  ]);
  assert.equal(removedAgain.ok(),true);
  pass('two browsers: explicit rejoining restores authorized history; second removal rotates again');
  await a.goto(`${appURL}/security`);
  await contextB.close();
  const deviceContext=await freshContext(),device=await deviceContext.newPage();
  await login(device,ownerEmail);
  await device.getByRole('button',{name:'اطلب الموافقة من جهازي الآخر',exact:true}).click();
  await device.getByText('بانتظار موافقة جهازك الآخر',{exact:true}).waitFor();
  await a.reload();
  const matches=a.getByRole('button',{name:'نعم، الرمز مطابق',exact:true});
  await matches.waitFor();
  const requestCode=await device.getByLabel('رمز هذا الجهاز',{exact:true}).textContent();
  assert.ok(requestCode.length>10 && requestCode===await a.getByLabel('رمز الجهاز الجديد',{exact:true}).textContent());
  await matches.click();
  await a.getByLabel('عبارة الاسترداد',{exact:true}).fill(phrase);
  await a.getByRole('button',{name:'وافق',exact:true}).click();
  await device.getByLabel('رمز الإعداد',{exact:true}).fill(await setupCode(a));
  await device.getByRole('button',{name:'تحقّق وافتح المشاريع',exact:true}).click();
  await device.getByText('اكتمل إعداد هذا الجهاز',{exact:true}).waitFor();
  pass('two browsers: matched device approval and independent setup code transfer');
  await device.goto(`${appURL}/projects/${projectId}/planning`);
  await device.getByText(title,{exact:true}).waitFor();
  const previousEvents=realtimeTasks.get(device) ?? 0;
  await a.goto(`${appURL}/projects/${projectId}/planning`);
  await a.getByText(title,{exact:true}).click();
  await a.getByRole('heading',{name:title,exact:true}).click();
  const edit=a.locator(`input[value="${title}"]`);
  await edit.fill(nextTitle);
  const updated=a.waitForResponse(r=>r.url().endsWith('/rpc/commit_workspace_records') && r.request().method()==='POST');
  await edit.press('Enter');
  assert.equal((await updated).ok(),true);
  await device.getByText(nextTitle,{exact:true}).waitFor();
  assert.equal((realtimeTasks.get(device) ?? 0)>previousEvents,true);
  pass('two browsers: policy/content checkpoint transfer and encrypted Realtime synchronization');
  let acknowledgeLost;
  const lost=new Promise(resolve=>{acknowledgeLost=resolve;});
  const dropAcknowledgment=async route=>{
    const response=await route.fetch();
    assert.equal(response.ok(),true);
    await route.abort('failed');acknowledgeLost();
  };
  await a.route('**/rpc/commit_workspace_records',dropAcknowledgment,{times:1});
  await a.getByRole('heading',{name:nextTitle,exact:true}).click();
  const lostEdit=a.locator(`input[value="${nextTitle}"]`);
  nextTitle=`Synthetic recovered save ${run}`;
  await lostEdit.fill(nextTitle);await lostEdit.press('Enter');
  await lost;
  const beforeRecovery=(await checked(admin.from('tasks').select('revision').eq('project_id',projectId).single())).revision;
  await a.reload();
  await a.getByText(nextTitle,{exact:true}).waitFor();
  assert.equal((await checked(admin.from('tasks').select('revision').eq('project_id',projectId).single())).revision,beforeRecovery);
  await device.getByText(nextTitle,{exact:true}).waitFor();
  await a.getByText(nextTitle,{exact:true}).click();
  pass('browser reload: lost acknowledgment recovers the exact save without a second revision');
  const childTitle=`Synthetic protected child ${run}`;
  const childInput=a.getByPlaceholder('أضف خطوة…');
  await childInput.fill(childTitle);
  const [childAdded]=await Promise.all([
    a.waitForResponse(r=>r.url().endsWith('/rpc/commit_workspace_records') && r.request().method()==='POST'),
    childInput.press('Enter'),
  ]);
  assert.equal(childAdded.ok(),true);
  const childEdited=a.waitForResponse(r=>r.url().endsWith('/rpc/commit_workspace_records') && r.request().method()==='POST');
  await a.locator('button[aria-pressed][aria-label$="'+childTitle+'"]').click();
  assert.equal((await childEdited).ok(),true);
  const child=await checked(admin.from('subtasks').select('title,done').eq('task_id',stored.id).single());
  assert.equal(child.done,true);assert.equal(child.title.startsWith('e3.'),true);
  pass('browser: consecutive encrypted child insertion and edit preserve atomic collections');
  await device.getByText(nextTitle,{exact:true}).click();
  const deleteChild={name:'حذف المهمة الفرعية: '+childTitle,exact:true};
  const remoteChild=device.getByRole('button',deleteChild);
  await remoteChild.waitFor();
  const deletion=a.waitForResponse(r=>r.url().endsWith('/rpc/commit_workspace_records') && r.request().method()==='POST');
  await a.getByRole('button',deleteChild).click();
  assert.equal((await deletion).ok(),true);
  await remoteChild.waitFor({state:'detached'});
  assert.deepEqual(await checked(admin.from('subtasks').select('id').eq('task_id',stored.id)),[]);
  pass('two browsers: encrypted subtask deletion synchronizes');
  let release;const gate=new Promise(resolve=>{release=resolve;});let waiting=0;
  const barrierDeadline=setTimeout(()=>release(),15000);
  const barrier=async route=>{if(++waiting===2) release();await gate;await route.continue();};
  await a.route('**/rpc/commit_workspace_records',barrier);
  await device.route('**/rpc/commit_workspace_records',barrier);
  const races=[a,device].map((page,i)=>(async()=>{
    await page.getByRole('heading',{name:nextTitle,exact:true}).click();
    const field=page.locator(`input[value="${nextTitle}"]`);
    await field.fill(`${nextTitle} writer ${i}`);
    const response=page.waitForResponse(r=>r.url().endsWith('/rpc/commit_workspace_records') && r.request().method()==='POST');
    await field.press('Enter');return (await response).status();
  })());
  const statuses=await Promise.all(races).finally(()=>{clearTimeout(barrierDeadline);release();});
  assert.deepEqual(statuses.sort(),[200,409]);
  await a.unroute('**/rpc/commit_workspace_records',barrier);await device.unroute('**/rpc/commit_workspace_records',barrier);
  pass('two browsers: simultaneous encrypted edits produce one commit and one explicit conflict');
  await a.goto(`${appURL}/security`);
  await a.getByRole('button',{name:'ألغِ',exact:true}).click();
  await a.getByLabel('عبارة الاسترداد للإلغاء',{exact:true}).fill(phrase);
  const rotation=a.waitForResponse(r=>r.url().endsWith('/rpc/commit_project_transition') && r.request().method()==='POST');
  await a.getByRole('button',{name:'ألغِ الجهاز',exact:true}).click();
  assert.equal((await rotation).ok(),true);
  await a.getByRole('button',{name:'ألغِ الجهاز',exact:true}).waitFor({state:'detached'});
  await device.goto(appURL+'/security');
  if(new URL(device.url()).pathname==='/login') await login(device,ownerEmail);
  await device.getByText('أُلغي هذا الجهاز',{exact:true}).waitFor();
  pass('two browsers: authenticated device revocation and rotation');
  await a.reload();
  await a.getByRole('button',{name:'المساعدة والاسترداد',exact:true}).click();
  await a.locator('#task-add button').first().click();
  await a.getByRole('button',{name:'أنشئ رمز إعداد',exact:true}).click();
  const latest=await setupCode(a);
  await deviceContext.close();
  const recoveryContext=await freshContext(),recovery=await recoveryContext.newPage();
  await login(recovery,ownerEmail);
  await recovery.locator('details').filter({has:recovery.getByPlaceholder('الكلمات الأربع والعشرون بالترتيب')}).locator('summary').click();
  await recovery.getByPlaceholder('الكلمات الأربع والعشرون بالترتيب').fill(phrase);
  await recovery.getByLabel('رمز الإعداد أو بصمة قائمة الأجهزة',{exact:true}).fill(latest);
  await recovery.getByRole('button',{name:'استرجع بالعبارة',exact:true}).click();
  await recovery.getByRole('heading',{name:'هذا الجهاز موثوق',exact:true}).waitFor();
  pass('fresh browser: recovery with independent directory and project checkpoints');
  await recovery.goto(`${appURL}/projects/${projectId}/planning`);
  await recovery.getByText(new RegExp(`^Synthetic recovered save ${run} writer [01]$`)).waitFor();
  pass('fresh browser: verified policy/content transfer restores historical content after revocation and rotation');
  console.log(`${passed.length} real-browser scenarios passed.`);
}
try {
  await runSuite();
} catch(error) {
  console.error(`Browser suite failed after: ${passed.at(-1) ?? 'local fixture setup'} (${error.name}): ${String(error.message).split('\n')[0].replace(/https?:\/\/\S+/g,'[redacted URL]')}`);
  for(const context of browser?.contexts() ?? []) for(const page of context.pages()) {
    console.error('Synthetic browser location:',new URL(page.url()).pathname);
    console.error('Application alerts:',(await page.getByRole('alert').allTextContents().catch(()=>[])).map(s=>s.slice(0,250)));
    console.error('Visible headings:',await page.locator('h1,h2,h3').allTextContents().catch(()=>[]));
    console.error('Visible buttons:',(await page.getByRole('button').allTextContents().catch(()=>[])).slice(-14));
  }
  process.exitCode=1;
} finally {
  await browser?.close();
  if(app) {if(process.platform==='win32') spawnSync('taskkill',['/PID',String(app.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});else app.kill();}
  if(!selfHosted) {
    if(existsSync(testTsconfig)) unlinkSync(testTsconfig);
    for(const id of projects) await checked(admin.from('projects').delete().eq('id',id));
    for(const id of users.reverse()) await checked(admin.auth.admin.deleteUser(id));
    await checked(admin.from('invitations').delete().in('email',[ownerEmail,guestEmail]));
  }
}
