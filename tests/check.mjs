// 새 크롬 프로필로 처음부터 끝까지 눌러 보고, 그동안의 네트워크 요청을 모두 적음.
// 실행: node tests/check.mjs <사람 전신 사진.jpg> [화면 그림을 둘 폴더]   (Node 22 이상, 크롬 필요. 사진은 이 레포에 없음)
// 공개된 주소를 보려면 환경 변수 SITE에 주소를 넣음
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import http from 'node:http'; import os from 'node:os'; import path from 'node:path';
const ROOT = path.resolve(import.meta.dirname, '..'), PHOTO = path.resolve(process.argv[2]), OUT = process.argv[3], SUB = '/fit-check-web/';
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', sleep = ms => new Promise(r => setTimeout(r, ms));
const TYPE = { '.html':'text/html; charset=utf-8', '.jpg':'image/jpeg', '.ico':'image/x-icon' };
const srv = http.createServer((q, r) => {   // GitHub Pages처럼 하위 경로로 엶
  const u = q.url.split('?')[0], f = path.join(ROOT, u === SUB ? 'index.html' : u.slice(SUB.length));
  if(!u.startsWith(SUB) || !fs.existsSync(f) || !fs.statSync(f).isFile()){ r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type':TYPE[path.extname(f)] || 'text/plain' }); r.end(fs.readFileSync(f)); }).listen(0, '127.0.0.1');
await new Promise(r => srv.on('listening', r)); const URL0 = process.env.SITE || `http://127.0.0.1:${srv.address().port}${SUB}`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcw-')), ch = spawn(CHROME, ['--headless=new','--remote-debugging-port=0','--user-data-dir=' + dir,'--no-first-run','--window-size=1400,900','about:blank'], { stdio:'ignore' });
let port; for(let i = 0; i < 80 && !port; i++){ await sleep(150); try{ port = fs.readFileSync(path.join(dir, 'DevToolsActivePort'), 'utf8').split('\n')[0]; }catch{} }
let bad = 0; const ok = (c, what, x = '') => { if(!c) bad++; console.log(c ? '통과' : '실패', what, x); };
async function page({ w, h, touch, block }){
  const b = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(), ws = new WebSocket(b.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  let id = 0, sid; const W = {}, reqs = [], errs = [], dialogs = [];
  const raw = (method, params = {}, s) => new Promise(r => { W[++id] = r; ws.send(JSON.stringify({ id, method, params, sessionId:s })); }), cmd = (m, p) => raw(m, p, sid);
  ws.onmessage = e => { const m = JSON.parse(e.data), p = m.params; if(m.id) return W[m.id]?.(m.result ?? m); if(m.sessionId !== sid) return;
    if(m.method === 'Network.requestWillBeSent') reqs.push({ id:p.requestId, url:p.request.url, method:p.request.method, body:!!p.request.hasPostData, len:p.request.url.length });
    if(m.method === 'Network.loadingFinished'){ const r = reqs.find(x => x.id === p.requestId); if(r) r.bytes = p.encodedDataLength; }
    if(m.method === 'Network.webSocketCreated') reqs.push({ url:p.url, method:'WS', body:true });
    if(m.method === 'Runtime.exceptionThrown') errs.push(p.exceptionDetails.exception?.description || p.exceptionDetails.text);
    if(m.method === 'Log.entryAdded' && p.entry.level === 'error') errs.push(p.entry.text + ' ' + (p.entry.url || ''));
    if(m.method === 'Page.javascriptDialogOpening'){ dialogs.push(p.message); cmd('Page.handleJavaScriptDialog', { accept:true }); } };
  const { browserContextId } = await raw('Target.createBrowserContext'), { targetId } = await raw('Target.createTarget', { url:'about:blank', browserContextId });   // 저장된 것이 없는 새 창
  sid = (await raw('Target.attachToTarget', { targetId, flatten:true })).sessionId;
  for(const d of ['Page','Runtime','Network','Log','DOM']) await cmd(d + '.enable');
  await cmd('Emulation.setDeviceMetricsOverride', { width:w, height:h, deviceScaleFactor:touch ? 2 : 1, mobile:!!touch }); if(touch) await cmd('Emulation.setTouchEmulationEnabled', { enabled:true, maxTouchPoints:5 });
  if(block) await cmd('Network.setBlockedURLs', { urls:['*cdn.jsdelivr.net*','*storage.googleapis.com*'] });
  const ev = async x => { const r = await cmd('Runtime.evaluate', { expression:x, awaitPromise:true, returnByValue:true }); if(r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description); return r.result.value; };
  const until = async (x, ms = 60000) => { const t = Date.now(); while(Date.now() - t < ms){ if(await ev(x)) return Date.now() - t; await sleep(50); } return null; };
  const file = async (sel, f) => { const root = (await cmd('DOM.getDocument')).root.nodeId, n = await cmd('DOM.querySelector', { nodeId:root, selector:sel }); await cmd('DOM.setFileInputFiles', { nodeId:n.nodeId, files:[f] }); };
  const at = async sel => { await ev(`document.querySelector('${sel}').scrollIntoView({block:'center'})`); await sleep(150); return ev(`(()=>{const r=document.querySelector('${sel}').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2,r.width,r.height]})()`); };
  const tap = async (x, y) => { if(touch){ await cmd('Input.dispatchTouchEvent', { type:'touchStart', touchPoints:[{ x, y }] }); await cmd('Input.dispatchTouchEvent', { type:'touchEnd', touchPoints:[] }); } else for(const type of ['mousePressed','mouseReleased']) await cmd('Input.dispatchMouseEvent', { type, x, y, button:'left', clickCount:1 }); await sleep(120); };
  const click = async sel => { const [x, y] = await at(sel); await tap(x, y); };
  const type = async (sel, t) => { await click(sel); await cmd('Input.insertText', { text:t }); };
  const shot = async n => { if(OUT) fs.writeFileSync(path.join(OUT, n + '.png'), Buffer.from((await cmd('Page.captureScreenshot', { format:'png' })).data, 'base64')); };
  await cmd('Page.navigate', { url:URL0 }); await sleep(900);
  return { cmd, ev, until, file, at, tap, click, type, shot, reqs, errs, dialogs, close:() => ws.close() };
}
const RECO = "document.querySelector('.reco .big')?.textContent||''", TABLE = '사이즈\t총장\t어깨너비\t가슴단면\t소매길이\nS\t66\t44\t50\t58\nM\t68\t46\t53\t60\nL\t70\t48\t56\t62';
const outside = P => P.reqs.filter(r => !r.url.startsWith(URL0) && !/^(data|blob):/.test(r.url));
async function fill(P){ for(const [s, v] of [['[data-k=height]','172'],['[data-b=chest]','97'],['[data-b=waist]','80']]){ await P.ev(`$('meSec').open=true`); await P.type(s, v); } await P.ev(`openStep('sizeSec')`); await P.type('#pasteBox', TABLE); await P.click('#pasteAuto'); await sleep(300); }
async function wide(){
  const P = await page({ w:1400, h:860 }); await P.shot('1-처음'); ok(!outside(P).length, '첫 화면은 외부 접속 없음');
  const t = Date.now(); await P.click('#demoBtn'); await P.until(RECO, 9000); ok((await P.ev(RECO)).startsWith('M'), '예시 상의 추천', `${await P.ev(RECO)} ${Date.now() - t}ms`); await sleep(500); await P.shot('2-예시-상의');
  ok(!outside(P).length, '예시를 봐도 외부 접속 없음'); await P.ev(`openStep('clothSec')`); await P.click('#tabs [data-cat=pants]'); await sleep(400); ok((await P.ev(RECO)).startsWith('32'), '예시 바지 추천', await P.ev(RECO)); await P.shot('3-예시-바지');
  const n = P.reqs.length; await P.ev(`openStep('meSec')`); await P.file('#photo', PHOTO); const ms = await P.until("!S.demo&&!!S.photo&&ptsDone()&&!$('autoPts').disabled", 120000); ok(ms != null, '사진을 올리면 기준점 자동 찍기', `${ms}ms ${await P.ev("$('autoMsg').textContent")}`);
  ok(await P.ev("!S.demo&&!S.height&&!S.body.chest&&!hasVals(C())"), '예시의 치수와 옷이 남지 않음'); await fill(P); ok(/추천 사이즈/.test(await P.ev(RECO)), '내 사진·치수·표로 추천', await P.ev(RECO));
  await P.ev(`openStep('clothSec')`); await P.file('#gFile', path.join(ROOT, 'examples/tee.jpg')); await sleep(600); await P.click('#gAuto'); await P.until("!$('gAuto').disabled", 60000); console.log('  오려내기:', await P.ev("$('gAutoMsg').textContent"));
  const o = outside(P), hosts = {}; for(const r of o){ const h = new URL(r.url).host; (hosts[h] ??= [0, 0]); hosts[h][0]++; hosts[h][1] += r.bytes || 0; }
  ok(P.reqs.every(r => r.method === 'GET' && !r.body), `요청 ${P.reqs.length}개 모두 본문 없는 GET`); ok(o.every(r => r.len < 200 && !r.url.includes('?')), '외부 주소에 값이 붙지 않음'); ok(Object.keys(hosts).every(h => ['cdn.jsdelivr.net','storage.googleapis.com'].includes(h)), '외부 접속은 모델 서버 두 곳뿐');
  for(const [h, [k, b]] of Object.entries(hosts)) console.log(`  ${h}: ${k}개 ${(b/1e6).toFixed(1)}MB`); for(const r of o) console.log('   ', r.url, ((r.bytes || 0)/1e6).toFixed(2) + 'MB');
  ok(await P.ev("fetch('https://example.com/',{mode:'no-cors'}).then(()=>false,()=>true)"), '페이지가 다른 주소로 접속하는 것이 막힘'); P.errs.splice(0, P.errs.length, ...P.errs.filter(e => !/example\.com/.test(e)));
  await sleep(500); await P.cmd('Page.reload'); await sleep(1500); ok(/추천 사이즈/.test(await P.ev(RECO)), '새로고침해도 남아 있음'); await P.ev(`openStep('setSec');$('setSec').open=true;$('wipe').closest('details').open=true`); await P.click('#wipe'); await sleep(600); await P.cmd('Page.reload'); await sleep(1000); ok(await P.ev("!S.photo&&!S.height&&!!$('demoBtn')"), '모두 지우기'); ok(!P.errs.length, '화면 오류 없음', P.errs.join(' | ').slice(0, 600)); P.close();
}
async function phone(){
  const P = await page({ w:390, h:844, touch:true }); await P.shot('4-폰-처음'); const t = Date.now(); await P.click('#demoBtn'); await P.until(RECO, 9000); await sleep(900); await P.shot('5-폰-예시');
  const seen = await P.ev("(()=>{const r=document.querySelector('.reco .big').getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight})()"); ok(seen, '폰: 예시를 누르면 추천이 바로 보임', `${Date.now() - t}ms`); ok(await P.ev('document.documentElement.scrollWidth<=innerWidth'), '폰: 가로로 넘치지 않음', await P.ev('document.documentElement.scrollWidth'));
  await P.click('#mineBtn'); await sleep(300); await P.file('#photo', PHOTO); ok(await P.until("!S.demo&&!!S.photo&&ptsDone()&&!$('autoPts').disabled", 120000) != null, '폰: 기준점 자동 찍기'); await fill(P); ok(/추천 사이즈/.test(await P.ev(RECO)), '폰: 추천', await P.ev(RECO)); await P.shot('6-폰-표'); ok(await P.ev('document.documentElement.scrollWidth<=innerWidth'), '폰: 표를 넣어도 넘치지 않음', await P.ev('document.documentElement.scrollWidth'));
  await P.at('#cv'); const q = await P.ev("(()=>{const r=cv.getBoundingClientRect(),p=S.pts.waist;return [r.x+p.x*fit,r.y+p.y*fit,p.y,scrollY,r.x+8,r.y+r.height*.6]})()");
  const drag = async (x, y, dy) => { await P.cmd('Input.dispatchTouchEvent', { type:'touchStart', touchPoints:[{ x, y }] }); for(let i = 1; i <= 6; i++){ await P.cmd('Input.dispatchTouchEvent', { type:'touchMove', touchPoints:[{ x, y:y + dy*i/6 }] }); await sleep(30); } await P.cmd('Input.dispatchTouchEvent', { type:'touchEnd', touchPoints:[] }); await sleep(400); };
  await drag(q[0], q[1], -20); const a = await P.ev('[S.pts.waist.y,scrollY]'); ok(a[0] < q[2] && a[1] === q[3], '폰: 점을 끌면 점만 움직임', a.join()); await drag(q[4], q[5], -120); const b = await P.ev('[S.pts.waist.y,scrollY]'); ok(b[0] === a[0] && b[1] > a[1], '폰: 사진 위를 밀면 화면이 움직임', b.join());
  ok(!P.errs.length, '폰: 화면 오류 없음', P.errs.join(' | ').slice(0, 400)); P.close();
}
async function offline(){
  for(const touch of [false, true]){ const n = touch ? '폰, ' : '', P = await page({ w:touch ? 390 : 1400, h:touch ? 844 : 860, touch, block:true }); await P.file('#photo', PHOTO); await P.until('pickIdx===0', 40000); const m = await P.ev("$('autoMsg').textContent"); ok(/직접 찍으면/.test(m), n + '모델을 못 받으면 안내', m); await sleep(400); await P.shot(touch ? '8-폰-모델없음' : '7-모델없음');
    const C = { head:[.5,.06], foot:[.5,.95], shL:[.38,.23], shR:[.62,.23], neck:[.55,.2], wrist:[.3,.52], waist:[.5,.46], crotch:[.5,.55] }; for(const k of Object.keys(C)){ const r = await P.ev('(()=>{const r=cv.getBoundingClientRect();return [r.x,r.y,r.width,r.height]})()'); await P.tap(r[0] + r[2]*C[k][0], r[1] + r[3]*C[k][1]); }
    ok(await P.ev('ptsDone()'), n + '직접 8점 찍기'); await fill(P); ok(/추천 사이즈|맞는 사이즈/.test(await P.ev(RECO)), n + '모델 없이 추천까지', await P.ev(RECO)); await P.ev(`openStep('clothSec')`); await P.file('#gFile', path.join(ROOT, 'examples/tee.jpg')); await sleep(500); await P.click('#gAuto'); await P.until("!$('gAuto').disabled", 30000); ok(/받지 못했어요/.test(await P.ev("$('gAutoMsg').textContent")), n + '오려내기 모델이 없을 때 안내'); P.close(); }
}
try{ await Promise.all([wide(), phone(), offline()]); }catch(e){ bad++; console.log('오류', e.stack); }
console.log(bad ? `문제 ${bad}개` : '모두 통과'); ch.kill(); srv.close(); await sleep(700); try{ fs.rmSync(dir, { recursive:true, force:true }); }catch{} process.exit(bad ? 1 : 0);
