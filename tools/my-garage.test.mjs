// Synthetic browser only. No external resources, providers or live requests.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash, randomBytes, randomUUID} from 'node:crypto';
import fs from 'node:fs';
import {JSDOM, VirtualConsole} from 'jsdom';
import axe from 'axe-core';
import {assertNoPrivateAddress} from './private-address.mjs';

const read = file => fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const origin = 'https://fixingfortmyers.com';
const api = 'https://garage-api.fixingfortmyers.com/garage/';
const key = 'pt-garage-claim-v1';
const config = read('my-garage-config.js');
const enabled = config.replace('const enabled = false', 'const enabled = true');
const pseudoClaim = () => ({requestId:randomUUID(),secret:randomBytes(32).toString('base64url'),expiresAt:Date.now()+60000});
const reply = (body = {}, status = 200) => ({ok:status < 300,status,json:async () => ({ok:status < 300,...body})});
const signedOut = () => ({account:null,googleClientId:'synthetic.apps.googleusercontent.com',nonce:randomUUID()});
const account = () => ({
  account:{id:'synthetic',name:'Test Driver'},
  vehicles:[{id:'one',label:'Synthetic Sedan',mileage:10200},{id:'two',label:'Synthetic Van',mileage:null}],
  requests:[{id:'test-request',vehicleId:'one',vehicle:'Synthetic Sedan',concern:'<b>Tire check</b>',status:'Request received',receivedAt:'2026-10-22T12:00:00Z'}],
  history:[
    {id:'past',vehicleId:'one',date:'2025-10-01',mileage:7100,summary:'Oil change',source:'customer'},
    {id:'other',vehicleId:'two',date:'2026-09-02',mileage:null,summary:'Cooling system',source:'customer'},
    {id:'recent',vehicleId:'one',date:'2026-01-12',mileage:9200,summary:'Tires <img src=x>',source:'shop'}
  ]
});
const message = (body,role='staff') => ({id:randomUUID(),operationId:randomUUID(),role,body,createdAt:'2026-10-22T13:00:00Z'});
async function settle() {
  for (let i=0;i<8;i++) await new Promise(setImmediate);
}
async function until(condition) {
  for (let i=0; i<100 && !condition(); i++) await new Promise(resolve=>setTimeout(resolve,5));
  assert.ok(condition(), 'Expected browser state');
}
function browser(t,{page='my-garage.html',host=origin,flag=enabled,claim,handle=()=>reply(signedOut()),provider=true}={}) {
  const errors = [], calls = [], ids = [], logs = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError',e=>{if (!/Not implemented: navigation/i.test(e.message)) errors.push(e.message);});
  for (const name of ['log','info','warn','error']) virtualConsole.on(name,(...args)=>logs.push(args));
  const dom = new JSDOM(read(page),{url:host+'/'+page.replace('.html',''),runScripts:'outside-only',pretendToBeVisual:true,virtualConsole});
  const w = dom.window, d = w.document, $ = id => d.getElementById(id);
  t.after(()=>{w.close();assert.deepEqual(errors,[]);});
  w.TextEncoder = TextEncoder;
  Object.defineProperty(w.crypto,'subtle',{configurable:true,value:crypto.subtle});
  let poll;
  w.setInterval = fn => {poll = fn;return 1;};
  if (provider) w.google = {accounts:{id:{
    initialize:options=>ids.push(options),renderButton:node=>{node.textContent='Synthetic sign-in';}
  }}};
  if (claim) w.sessionStorage.setItem(key,JSON.stringify(claim));
  w.fetch = async (url,options) => {
    const call = {...options,url,path:url.replace(api,''),body:options.body ? JSON.parse(options.body) : null};
    calls.push(call);
    return handle(call);
  };
  w.PT_CONTACT_CONFIG = {requestEndpoint:'https://receiver.invalid/hooks/lead/webform'};
  if (flag) w.eval(flag);
  w.eval(read(page==='my-garage.html' ? 'my-garage.js' : 'request-form-v1.js'));
  function input(id,value,type='input') {
    $(id).value=value;
    $(id).dispatchEvent(new w.Event(type,{bubbles:true}));
  }
  function submit(id) {$(id).dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));}
  function guest() {
    input('request-name','Synthetic visitor');
    input('request-phone','2395550100');
    input('request-vehicle','Synthetic sedan');
    submit('bookingForm');
  }
  return {w,d,$,calls,ids,logs,poll:()=>poll?.(),input,submit,guest};
}

test('disabled, missing, insecure and preview configurations never query the API or Google',async t=>{
  for (const options of [{flag:config},{flag:''},{host:'https://preview.fixingfortmyers.com'},
    {host:'https://fixingfortmyers.com.example.invalid'},{host:origin+':8443'},{host:'http://fixingfortmyers.com'}]) {
    const x=browser(t,options);
    await settle();
    assert.equal(x.calls.length,0);
    assert.equal(x.ids.length,0);
    assert.equal(x.$('garage').hidden,true);
    assert.equal(x.$('garage-unavailable').hidden,false);
    assert.ok(x.d.querySelector('a[href="/request-a-repair#contact"]'));
  }
  const html=read('my-garage.html');
  assert.match(html,/name="robots" content="noindex/);
  assert.match(html,/name="referrer" content="no-referrer"/);
  assert.match(html,/default-src 'none'/);
  assert.doesNotMatch(html,/site\.js|analytics|googletagmanager|bay-one|whatsapp/i);
  for (const file of ['my-garage.html','my-garage-config.js','my-garage.js','my-garage.css','tools/my-garage.test.mjs']) {
    assertNoPrivateAddress(assert, read(file), file);
  }
});

for (const page of ['index.html','request-a-repair.html']) {
  test(page+' keeps ordinary guest receipt and payload when off or hashing is unavailable',async t=>{
    for (const flag of [config,enabled]) {
      const x=browser(t,{page,flag,handle:()=>reply({received:true,id:randomUUID()})});
      assert.equal(x.$('garage-link').hidden,flag===config);
      Object.defineProperty(x.w.crypto,'subtle',{value:undefined});
      x.guest();
      await settle();
      assert.equal(x.calls.length,1);
      assert.equal(x.calls[0].credentials,'omit');
      assert.equal(x.calls[0].body.garageClaimHash,undefined);
      assert.equal(x.$('request-done').hidden,false);
      assert.equal(x.$('request-garage'),null);
      assert.equal(x.w.sessionStorage.length,0);
    }
  });
  test(page+' sends only a stable digest on retry and offers a same-tab handoff after a valid receipt',async t=>{
    let count=0;
    const id=randomUUID(),events=[];
    const x=browser(t,{page,handle:()=>++count===1?reply({},503):reply({received:true,id})});
    x.w.PT_TRACK=(...args)=>events.push(args);
    x.guest();
    await until(()=>x.$('request-submit').textContent==='Retry request');
    assert.equal(x.$('request-garage'),null);
    const before=x.w.localStorage.getItem('pt-repair-draft-v1');
    x.submit('bookingForm');
    await until(()=>!!x.$('request-garage'));
    const [first,second]=x.calls;
    assert.equal(x.calls.length,2);
    assert.equal(first.url,'https://receiver.invalid/hooks/lead/webform');
    assert.equal(first.credentials,'omit');
    assert.equal(first.headers['Idempotency-Key'],second.headers['Idempotency-Key']);
    assert.deepEqual(first.body,second.body);
    assert.match(first.body.garageClaimHash,/^[0-9a-f]{64}$/);
    assert.equal(x.w.sessionStorage.length,0);
    assert.equal(x.$('request-done').querySelector('a').protocol,'tel:');
    x.$('request-garage').click();
    const item=JSON.parse(x.w.sessionStorage.getItem(key));
    assert.deepEqual(Object.keys(item).sort(),['expiresAt','requestId','secret']);
    assert.equal(item.requestId,id);
    assert.ok(item.expiresAt<=Date.now()+1800000);
    assert.equal(Buffer.from(item.secret,'base64url').length,32);
    assert.equal(createHash('sha256').update(item.secret).digest('hex'),first.body.garageClaimHash);
    for (const output of [before,JSON.stringify(events),JSON.stringify(x.calls),JSON.stringify(x.logs),x.d.body.innerHTML,x.w.location.href]) {
      assert.ok(!output.includes(item.secret));
    }
    assert.ok(!before.includes(first.body.garageClaimHash));
    assert.ok(!JSON.stringify(events).includes(id));
    assert.equal(x.w.localStorage.length,0);
  });
}

test('Google callback uses the server nonce and a fresh session read, then explicit claim and logout',async t=>{
  const initial=signedOut(),claim=pseudoClaim(),user=account();
  let loggedIn=false;
  const x=browser(t,{claim,host:'https://www.fixingfortmyers.com',handle:call=>{
    if (call.path==='session') return reply(loggedIn?user:initial);
    if (call.path==='google') loggedIn=true;
    if (call.path==='logout') loggedIn=false;
    if (call.path==='claim') user.requests.push({...user.requests[0],id:claim.requestId,vehicleId:'two'});
    return reply({messages:[]});
  }});
  await settle();
  assert.equal(x.ids[0].client_id,initial.googleClientId);
  assert.equal(x.ids[0].nonce,initial.nonce);
  assert.equal(x.ids[0].auto_select,false);
  assert.equal(x.$('sign-in-claim').hidden,false);
  const credential=randomUUID();
  x.ids[0].callback({credential});
  await settle();
  assert.deepEqual(x.calls.slice(0,3).map(c=>c.path),['session','google','session']);
  assert.deepEqual(x.calls[1].body,{credential});
  assert.ok(!JSON.stringify(x.w.sessionStorage).includes(credential));
  assert.equal(x.w.localStorage.length,0);
  assert.equal(x.$('claim').hidden,false);
  assert.ok(!x.calls.some(c=>c.path==='claim'));
  x.input('claim-vehicle','two','change');
  x.submit('claim-form');
  x.submit('claim-form');
  await settle();
  assert.deepEqual(x.calls.filter(c=>c.path==='claim').map(c=>c.body),[{requestId:claim.requestId,secret:claim.secret,vehicleId:'two'}]);
  assert.equal(x.$('vehicle').value,'two');
  assert.equal(x.$('request').value,claim.requestId);
  assert.equal(x.w.sessionStorage.getItem(key),null);
  assert.equal(x.$('claim').hidden,true);
  x.$('sign-out').click();
  await settle();
  assert.deepEqual(x.calls.slice(-2).map(c=>c.path),['logout','session']);
  assert.equal(x.$('garage').hidden,true);
  assert.doesNotMatch(x.d.body.textContent,/Test Driver|Synthetic Sedan|Tire check/);
  assert.equal(x.ids.length,2);
  assert.deepEqual(x.logs,[]);
  for (const call of x.calls) {
    assert.ok(call.url.startsWith(api));
    assert.equal(call.credentials,'include');
    assert.equal(call.cache,'no-store');
    assert.equal(call.redirect,'error');
    assert.equal(call.referrerPolicy,'no-referrer');
    if (call.method==='POST') assert.equal(call.headers['Content-Type'],'application/json');
    assert.ok(!call.url.includes(claim.secret));
  }
});

test('invalid proofs expire without linking and rejected claims preserve the saved guest receipt',async t=>{
  const expired={...pseudoClaim(),expiresAt:Date.now()-1};
  for (const claim of [expired,{...pseudoClaim(),secret:'short'},{...pseudoClaim(),expiresAt:Date.now()+3600000}]) {
    const x=browser(t,{claim,handle:c=>reply(c.path==='session'?account():{messages:[]})});
    await settle();
    assert.equal(x.$('claim').hidden,true);
    assert.equal(x.w.sessionStorage.length,0);
    assert.ok(!x.calls.some(c=>c.method==='POST'));
  }
  const x=browser(t,{claim:pseudoClaim(),handle:c=>c.path==='claim'?reply({error:'PRIVATE'},410):reply(c.path==='session'?account():{messages:[]})});
  await settle();
  x.submit('claim-form');
  await settle();
  assert.equal(x.calls.find(c=>c.path==='claim').body.vehicleId,undefined);
  assert.match(x.$('garage-status').textContent,/still saved/);
  assert.doesNotMatch(x.d.body.textContent,/PRIVATE/);
  assert.equal(x.w.sessionStorage.length,0);
});

test('vehicle selection scopes history and repairs, and a new service is re-read with its source',async t=>{
  const user=account();
  const x=browser(t,{handle:c=>{
    if (c.path==='session') return reply(user);
    if (c.path==='vehicles') {
      const vehicle={...c.body,id:'new'};
      user.vehicles.push(vehicle);
      return reply({vehicle});
    }
    if (c.path==='history') user.history.push({...c.body,source:'customer',id:randomUUID()});
    return reply({messages:[]});
  }});
  await settle();
  const list=x.$('history-list');
  assert.equal(list.children.length,2);
  assert.ok(x.$('repairs').compareDocumentPosition(x.$('history')) & x.w.Node.DOCUMENT_POSITION_FOLLOWING);
  assert.doesNotMatch(x.$('request').options[0].text,/Synthetic Sedan/);
  assert.match(list.firstChild.textContent,/Tires <img src=x>Perfect Timing/);
  assert.match(list.lastChild.textContent,/Oil changeAdded by you/);
  assert.equal(list.querySelector('img'),null);
  assert.equal(x.$('concern').querySelector('b'),null);
  assert.equal(x.$('mileage').textContent,'10,200 mi');
  x.input('vehicle','two','change');
  assert.match(list.textContent,/Cooling system/);
  assert.doesNotMatch(list.textContent,/Oil change/);
  assert.equal(x.$('conversation').hidden,true);
  x.input('vehicle-label','Synthetic EV');
  x.input('vehicle-mileage','0');
  x.submit('vehicle-form');
  await settle();
  assert.equal(x.$('vehicle').value,'new');
  assert.deepEqual(x.calls.find(c=>c.path==='vehicles').body,{label:'Synthetic EV',mileage:0});
  x.input('history-date','2026-10-14');
  x.input('history-summary','Rotate tires');
  x.submit('history-form');
  await settle();
  assert.deepEqual(x.calls.find(c=>c.path==='history').body,{vehicleId:'new',date:'2026-10-14',summary:'Rotate tires',mileage:null});
  assert.match(list.textContent,/Rotate tiresAdded by you/);
  assert.equal(x.calls.filter(c=>c.path==='session').length,3);
  assert.deepEqual(x.logs,[]);
});

test('mechanic replies are plain text, retries reuse the operation ID, and polling stops while hidden',async t=>{
  const user=account(),messages=[message('Synthetic <script>Keep me as text</script>')];
  let failed=false;
  const x=browser(t,{handle:c=>{
    if(c.path==='session') return reply(user);
    if(c.method==='GET') return reply({messages});
    if(!failed) {failed=true;throw new Error('PRIVATE');}
    const sent={...message(c.body.body,'customer'),operationId:c.body.operationId};
    messages.push(sent);
    return reply({message:sent});
  }});
  await settle();
  const list=x.$('messages');
  assert.match(list.textContent,/Mechanic.*Synthetic <script>/);
  assert.equal(list.querySelector('script'),null);
  x.input('reply-body','   ');
  x.submit('reply-form');
  x.input('reply-body','x'.repeat(2001));
  x.submit('reply-form');
  assert.ok(!x.calls.some(c=>c.method==='POST'));
  x.input('reply-body','Can you check the tires?');
  x.submit('reply-form');
  x.submit('reply-form');
  await settle();
  assert.match(x.$('reply-status').textContent,/unconfirmed/);
  assert.equal(x.$('reply-body').value,'Can you check the tires?');
  assert.doesNotMatch(x.d.body.textContent,/PRIVATE/);
  x.submit('reply-form');
  await settle();
  const posts=x.calls.filter(c=>c.method==='POST');
  assert.equal(posts.length,2);
  assert.equal(posts[0].path,'requests/test-request/messages');
  assert.deepEqual(posts[0].body,posts[1].body);
  assert.deepEqual(Object.keys(posts[1].body).sort(),['body','operationId']);
  assert.match(posts[1].body.operationId,/^[0-9a-f-]{36}$/);
  assert.equal(x.$('reply-body').value,'');
  assert.equal(list.children.length,2);
  assert.match(list.lastChild.textContent,/You.*Can you check/);
  assert.equal(x.w.sessionStorage.length,0);
  assert.equal(x.w.localStorage.length,0);
  const calls=x.calls.length;
  Object.defineProperty(x.d,'hidden',{configurable:true,value:true});
  x.d.dispatchEvent(new x.w.Event('visibilitychange'));
  messages.push(message('Will do.'));
  await x.poll();
  assert.equal(x.calls.length,calls);
  Object.defineProperty(x.d,'hidden',{value:false});
  x.d.dispatchEvent(new x.w.Event('visibilitychange'));
  await settle();
  assert.equal(list.children.length,3);
  assert.match(list.lastChild.textContent,/Will do/);
  assert.deepEqual(x.logs,[]);
});

test('a delayed response cannot cross conversations, and unsent drafts follow the selected request',async t=>{
  const user=account();
  user.requests.push({...user.requests[0],id:'second',concern:'Lights'});
  let finish;
  const x=browser(t,{handle:c=>{
    if (c.path==='session') return reply(user);
    if (c.path.includes('test-request')) return new Promise(resolve=>{finish=resolve;});
    return reply({messages:[message('Second thread')]});
  }});
  await settle();
  x.input('reply-body','Draft for the first thread');
  x.input('request','second','change');
  await settle();
  finish(reply({messages:[message('Stale first thread')]}));
  await settle();
  assert.equal(x.$('reply-body').value,'');
  assert.match(x.$('messages').textContent,/Second thread/);
  assert.doesNotMatch(x.$('messages').textContent,/Stale/);
  x.input('request','test-request','change');
  assert.equal(x.$('reply-body').value,'Draft for the first thread');
  finish(reply({messages:[]}));
  await settle();
});

test('a message saved after a lost reply reconciles on refresh with no duplicate send',async t=>{
  const messages=[];
  const x=browser(t,{handle:c=>{
    if (c.path==='session') return reply(account());
    if (c.method==='POST') {
      messages.push({...message(c.body.body,'customer'),operationId:c.body.operationId});
      return reply({},503);
    }
    return reply({messages});
  }});
  await settle();
  x.input('reply-body','Synthetic message');
  x.submit('reply-form');
  await settle();
  x.$('refresh-messages').click();
  await settle();
  assert.equal(x.$('reply-body').value,'');
  assert.equal(x.$('reply-status').textContent,'Message sent.');
  assert.equal(x.$('messages').children.length,1);
  assert.equal(x.calls.filter(c=>c.method==='POST').length,1);
});

test('missing sign-in settings, failed sign-in and refused session reads offer safe recovery',async t=>{
  for (const failure of [reply({account:null}),reply({account:null,googleClientId:signedOut().googleClientId}),reply({error:'PRIVATE'},503)]) {
    const x=browser(t,{provider:false,handle:()=>failure});
    await settle();
    assert.equal(x.$('retry-session').hidden,false);
    assert.equal(x.d.querySelector('script[src*="accounts.google.com"]'),null);
    assert.doesNotMatch(x.d.body.textContent,/PRIVATE/);
  }
  const x=browser(t,{handle:c=>c.path==='google'?reply({error:'PRIVATE'},401):reply(signedOut())});
  await settle();
  x.ids[0].callback({credential:randomUUID()});
  await settle();
  assert.equal(x.$('retry-session').hidden,false);
  assert.equal(x.$('garage').hidden,true);
  x.$('retry-session').click();
  await settle();
  assert.notEqual(x.ids[1].nonce,x.ids[0].nonce);
  x.ids[0].callback({credential:randomUUID()});
  assert.equal(x.calls.length,3,'stale Google callback ignored');
  assert.deepEqual(x.logs,[]);
});

test('only the Google library uses an origin-only cross-site referrer, and a blocked script falls back to guest',async t=>{
  const x=browser(t,{provider:false});
  await settle();
  const script=x.d.querySelector('script[src="https://accounts.google.com/gsi/client"]');
  assert.equal(script.referrerPolicy,'strict-origin-when-cross-origin');
  assert.equal(x.calls[0].referrerPolicy,'no-referrer');
  script.dispatchEvent(new x.w.Event('error'));
  await settle();
  assert.equal(x.$('retry-session').hidden,false);
  assert.equal(x.$('welcome').hidden,false);
  assert.equal(x.calls.length,1);
});

test('expired sessions clear private content before offering sign-in, including a draft',async t=>{
  let expired=false;
  const x=browser(t,{handle:c=>{
    if (c.path==='session') return reply(expired?signedOut():account());
    return expired ? reply({error:'PRIVATE'},401) : reply({messages:[message('Private conversation')]});
  }});
  await settle();
  x.input('reply-body','Unsent details');
  expired=true;
  x.$('refresh-messages').click();
  await settle();
  assert.equal(x.$('garage').hidden,true);
  assert.equal(x.$('sign-in').hidden,false);
  assert.match(x.$('garage-status').textContent,/session ended/);
  assert.doesNotMatch(x.d.body.textContent,/Private conversation|Test Driver|Synthetic Sedan|PRIVATE/);
  assert.equal(x.$('reply-body').value,'');
  assert.deepEqual(x.logs,[]);
});

test('Garage fallback, sign-in and populated account states pass structural accessibility checks',async t=>{
  for (const options of [{flag:config},{},{claim:pseudoClaim(),handle:c=>reply(c.path==='session'?account():{messages:[message('Hello')]})}]) {
    const x=browser(t,options);
    await settle();
    x.w.eval(axe.source);
    const result=await x.w.axe.run(x.d,{rules:{'color-contrast':{enabled:false}}});
    assert.deepEqual(Array.from(result.violations,v=>[v.id,v.nodes.map(n=>n.target)]),[]);
  }
});
