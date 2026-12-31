// Read-only HTML acceptance checks. No site scripts or network requests execute.
// Rendered dimensions, focus and receiver behavior need the separate browser/tests review.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {JSDOM} from 'jsdom';

const root=fileURLToPath(new URL('../',import.meta.url));
const text=node=>node?.textContent.replace(/\s+/g,' ').trim()||'';
const coreIds=['request-name','request-phone','request-vehicle'];
const pageNames = () => ['', 'blog/'].flatMap(dir => fs.readdirSync(path.join(root,dir))
  .filter(name => name.endsWith('.html') && !name.startsWith('googlefc')).map(file => dir + file));
const withText = new Set([
  'walnut-blasting-fort-myers','ac-repair-fort-myers','check-engine-light-diagnosis-fort-myers',
  'auto-repair-alva-buckingham','auto-repair-bonita-springs','auto-repair-estero-san-carlos-park',
  'auto-repair-fort-myers-beach-iona','auto-repair-pine-island','engine-repair-cape-coral',
  'transmission-repair-cape-coral','diesel-repair-lehigh-acres',
].map(slug=>slug+'.html'));

export function checkCleanPage(name,html){
  const dom=new JSDOM(html),d=dom.window.document;
  try {
    const hero=d.querySelector('.service-hero');
    const photoGalleryPage=['workshop.html','paint-correction-detailing-fort-myers.html'].includes(name);
    if(hero&&!photoGalleryPage){
      assert.equal(hero.querySelectorAll('h1').length,1,`${name}: one service heading`);
      assert.ok(hero.classList.contains('compact-hero'),`${name}: use the compact service opening`);
      assert.equal(hero.querySelectorAll('.service-hero__stats').length,0,`${name}: remove repetitive service sales stats`);
      const processPoints=name==='walnut-blasting-fort-myers.html'?4:3;
      assert.equal(hero.querySelectorAll('.service-proof-list li').length,processPoints,`${name}: concise service process points`);
      assert.ok(text(hero.querySelector('.service-hero__desc')),`${name}: keep a useful service description`);
      const actions=[...hero.querySelectorAll('.service-hero__actions a')];
      const textBesideCall=withText.has(name)?'Text Tony':name==='no-start-diagnosis-fort-myers.html'?'Text the shop':'';
      assert.equal(actions.length,textBesideCall?3:2,`${name}: ${textBesideCall?'request, call, and text':'two service actions'}`);
      const requestLabel=name==='oil-change-fort-myers.html'?'Request the labor discount and oil quote':
        name==='module-programming-fort-myers.html'?'Check my module':
        name==='brake-repair-fort-myers.html'?'Request a brake estimate':
        name==='walnut-blasting-fort-myers.html'?'Request walnut blasting':
        ['auto-diagnostics-fort-myers.html','check-engine-light-diagnosis-fort-myers.html'].includes(name)?'Request a diagnosis':'Request Repair';
      assert.equal(text(actions[0]),requestLabel,`${name}: service request is the first action`);
      assert.match(text(actions[1]),/^Call(?: [\u2014-] AI intake| \(239\) 397-2048| (?:the shop|Tony) \(239\) 397-2048)?$/,`${name}: clear alternative call label`);
      assert.equal(actions[1].getAttribute('href'),'tel:+12393972048',`${name}: published call number`);
      if(textBesideCall){
        assert.equal(text(actions[2]),textBesideCall,`${name}: text action beside call`);
        assert.equal(actions[2].getAttribute('href'),'sms:+12393972048?&body=Hi%20Tony%2C%20I%27d%20like%20help%20with%20my%20vehicle%3A%20',`${name}: published text number`);
        assert.match(actions[2].className,name==='check-engine-light-diagnosis-fort-myers.html'?/home-start__schedule-link/:/btn--outline/,`${name}: text action uses the homepage text link or the outline button`);
      }
    }
    if(hero&&photoGalleryPage){
      assert.equal(hero.querySelectorAll('h1').length,1,`${name}: one workshop heading`);
      assert.ok(text(hero.querySelector('.service-hero__desc')),`${name}: keep a useful workshop description`);
      if(name==='workshop.html'){
        assert.match(text(hero.querySelector('.service-hero__desc')),/temporary workshop/i,`${name}: describe the current workshop`);
        assert.match(text(hero.querySelector('.service-hero__desc')),/mobile repairs from a service van/i,`${name}: include mobile repairs from the equipped van`);
        assert.doesNotMatch(text(hero.querySelector('.service-hero__desc')),/fully equipped|all repairs|all work is done/i,`${name}: do not promise every job can be accommodated`);
      }
      const actions=[...hero.querySelectorAll('.service-hero__actions a')];
      assert.ok(actions.length>=2,`${name}: Call/Text CTAs present`);
      assert.ok(actions.some(a=>a.getAttribute('href')==='tel:+12393972048'),`${name}: published call number`);
      if(name==='workshop.html')assert.ok(actions.some(a=>a.getAttribute('href')==='sms:+12393972048?&body=Hi%20Tony%2C%20I%27d%20like%20help%20with%20my%20vehicle%3A%20'),`${name}: published text number`);
      else assert.ok(actions.some(a=>a.getAttribute('href')==='/request-a-repair?service=detailing'),`${name}: photo-based service request`);
    }
    const bar=d.querySelector('.mobile-contact-bar');
    if(bar&&name!=='careers.html'){
      const actions=[...bar.querySelectorAll('a,button')];
      assert.equal(actions.length,2,`${name}: two mobile contact actions`);
      assert.deepEqual(actions.map(text),['Call Tony','Request a repair'],name+': consistent mobile actions');
      assert.equal(actions[0].getAttribute('href'),'tel:+12393972048',name+': mobile call number');
      const href=actions[1].getAttribute('href');
      const dedicatedRequest={'diesel-repair-fort-myers.html':'diesel','ac-repair-fort-myers.html':'ac','transmission-repair-fort-myers.html':'transmission','no-start-diagnosis-fort-myers.html':'no-start','engine-repair-fort-myers.html':'engine','check-engine-light-diagnosis-fort-myers.html':'diagnostics','module-programming-fort-myers.html':'programming','auto-diagnostics-fort-myers.html':'diagnostics','brake-repair-fort-myers.html':'brakes','blog/brake-job-cost-fort-myers.html':'brakes'};
      if(name==='index.html'){
        assert.equal(href,'#contact',name+': mobile intake opens the form');
        assert.ok(d.querySelector('.home-start__intro a[href="sms:+12393972048?&body=Hi%20Tony%2C%20I%27d%20like%20help%20with%20my%20vehicle%3A%20"]'),name+': direct text option remains available');
      } else if(dedicatedRequest[name]){
        assert.equal(href,'/request-a-repair?service='+dedicatedRequest[name],name+': mobile request keeps the service');
      } else {
        assert.match(href,/^\/(?:#contact|request-a-repair(?:\?service=[a-z-]+)?)$/,name+': request opens a repair form');
        const heroLink=hero?.querySelector('.service-hero__actions a[href^="/request-a-repair?service="]');
        if(heroLink)assert.equal(href,heroLink.getAttribute('href').split('&')[0],name+': sticky and hero services agree');
      }
    }
    const form=d.getElementById('bookingForm');
    if(['index.html','request-a-repair.html'].includes(name))assert.ok(form,name+': callback form is present');
    if(form){
      for(const id of coreIds){
        const field=d.getElementById(id);
        assert.ok(field&&form.contains(field),`${name}: missing ${id}`);
        assert.ok(!field.closest('details') && (!field.closest('[hidden]') || field.closest('[hidden]')===form),`${name}: ${id} stays available without expanding more details`);
        assert.ok(d.querySelector(`label[for="${id}"]`),`${name}: ${id} has a visible label`);
      }
      assert.equal(d.getElementById('request-phone').type,'tel',`${name}: phone keyboard`);
      assert.ok(d.getElementById('request-phone').required,`${name}: collect a callback number`);
      assert.deepEqual([...form.querySelectorAll('[required]')].map(f=>f.id),coreIds,name+': three callback fields required');
      const service=d.getElementById('request-service');
      assert.ok(service&&form.contains(service)&&(service.type==='hidden'||service.closest('[hidden],details')),`${name}: service is optional or inferred, not another first-screen question`);
      assert.ok(!service.required,`${name}: a customer need not diagnose the service required`);
      const optional=form.querySelector('details#request-options');
      assert.ok(optional && !optional.open,name+': details start collapsed');
      assert.match(text(optional.querySelector('summary')),/callback time.*optional/i,name+': explain optional timing');
      for(const id of ['request-notes','request-vin','request-callback-at']){
        const field=d.getElementById(id);
        assert.ok(field && optional.contains(field) && !field.required,name+': optional field '+id);
        assert.ok(field.labels?.length,name+': label for '+id);
      }
      assert.deepEqual([...optional.querySelectorAll('input[name="callback_preference"]')].map(x=>x.value),
        ['asap','today','tomorrow','next_week','specific'],name+': callback choices');
      assert.equal(optional.querySelector('input[name="callback_preference"]:checked')?.value,'asap',name+': default callback');
      assert.equal(text(form.querySelector('button#request-submit[type="submit"]')),'Send request',name+': clear submit label');
      assert.match(text(d.getElementById('request-review-note')),/morning call list.*depends on availability/i,name+': callback expectations');
      if(name==='index.html'){
        assert.ok(d.querySelector('.home-start__actions .btn[href="#contact"]'),name+': hero callback link');
        assert.match(text(d.getElementById('callback-window')),/Tony confirms appointments by phone/i,name+': appointment expectations');
      }
      assert.equal(d.querySelectorAll('section#new-shop,section#big-jobs,section#same-day-service').length,0,`${name}: consolidate repeated homepage callout sections`);
    }
    return {file:name,serviceHero:Boolean(hero),repairForm:Boolean(form),mobileActions:bar?bar.querySelectorAll('a,button').length:0};
  } finally { dom.window.close(); }
}

export function checkLocalLinks(){
  const pages=new Map(pageNames().map(name=>[name,new JSDOM(fs.readFileSync(path.join(root,name),'utf8'))]));
  let links=0;
  try {
    for(const [name,dom] of pages){
      for(const anchor of dom.window.document.querySelectorAll('a[href]')){
        const href=anchor.getAttribute('href');
        if(!href||/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(href))continue;
        const url=new URL(href,`https://local.invalid/${name==='index.html'?'':name}`);
        let target=decodeURIComponent(url.pathname).replace(/^\//,'');
        if(!target||target.endsWith('/'))target+='index.html';
        if(!path.extname(target))target+='.html';
        assert.ok(fs.existsSync(path.join(root,target)),`${name}: missing link ${href}`);
        if(url.hash&&pages.has(target))assert.ok(pages.get(target).window.document.getElementById(decodeURIComponent(url.hash.slice(1))),`${name}: missing fragment ${href}`);
        links++;
      }
    }
  } finally { for(const dom of pages.values())dom.window.close(); }
  return links;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
  const pages=[],failures=[];
  for(const name of pageNames()){
    try { pages.push(checkCleanPage(name,fs.readFileSync(path.join(root,name),'utf8'))); }
    catch(error){failures.push(error.message);}
  }
  let links=0;try{links=checkLocalLinks();}catch(error){failures.push(error.message);}
  console.log(JSON.stringify({pages:pages.length,compactServiceHeroes:pages.filter(page=>page.serviceHero).length,repairForms:pages.filter(page=>page.repairForm).length,localLinksAndFragments:links,scriptsExecuted:false,networkRequests:0,failures},null,2));
  if(failures.length)process.exitCode=1;
}

