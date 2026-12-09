import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import {createPageAppearance} from '../extension/workspaces/pdf-viewer/page-appearance.js';

test('the first reader paint follows the browser when the appearance hint is unavailable',()=>{
 const boot=readFileSync(new URL('../extension/workspaces/pdf-reader/boot.js',import.meta.url),'utf8');
 for(const systemDark of [true,false]){
  const dataset={view:'home'};
  runInNewContext(boot,{
   document:{documentElement:{dataset}},
   location:{search:'?source=https://example.test/file.pdf'},
   localStorage:{getItem(){throw Error('Storage unavailable');}},
   matchMedia:()=>({matches:systemDark})
  });
  assert.deepEqual(dataset,{view:'loading',dark:String(systemDark)});
 }
});

test('the MIME reader waits for its live appearance instead of painting from an old hint',async()=>{
 const boot=readFileSync(new URL('../extension/workspaces/pdf-reader/boot.js',import.meta.url),'utf8');
 const dataset={view:'loading',awaitAppearance:''};
 const {promise,resolve}=Promise.withResolvers();
 const context={
  document:{documentElement:{dataset}},
  chrome:{storage:{local:{get:key=>{assert.equal(key,'settings');return promise;}}}},
  localStorage:{getItem(){assert.fail('a MIME host must not read a possibly stale hint');}},
  matchMedia:()=>({matches:false})
 };
 const pending=runInNewContext(boot+"\nglobalThis[Symbol.for('cosmic-pdf.mime-initial-settings')]",context);
 assert.deepEqual(dataset,{view:'loading',awaitAppearance:''});
 const settings={appearance:'dark'};
 resolve({settings});
 assert.equal(await pending,settings);
 assert.deepEqual(dataset,{view:'loading',dark:'true'});
});

test('document defaults are inherited while overrides are explicit and local to each page',()=>{
 let globalDark=false;
 const node=()=>({dataset:{}});
 const root=node(),pages=[node(),node()],thumbnails={children:[node(),node()]};
 const appearance=createPageAppearance({root,getPage:n=>pages[n-1],thumbnails,getDark:()=>globalDark});
 appearance.apply();
 assert.equal(root.dataset.paperDark,'false');
 appearance.set(1,'dark');
 assert.equal(pages[0].dataset.paperDark,'true');
 assert.equal(thumbnails.children[0].dataset.paperDark,'true');
 assert.equal(pages[1].dataset.paperDark,undefined);
 globalDark=true;appearance.apply();
 appearance.set(2,'original');
 assert.equal(root.dataset.paperDark,'true');
 assert.equal(pages[1].dataset.paperDark,'false');
 assert.equal(appearance.dark(2),false);
 assert.equal(appearance.get(2),'original');
 const rebuiltThumbnail=node();
 appearance.applyOverride(rebuiltThumbnail,2);
 assert.equal(rebuiltThumbnail.dataset.paperDark,'false');
 appearance.set(2,'auto');
 assert.equal(appearance.dark(2),true);
 assert.equal(pages[1].dataset.paperDark,undefined);
 assert.equal(thumbnails.children[1].dataset.paperDark,undefined);
 for(const [page,mode]of [[0,'dark'],[NaN,'dark'],[2,'invalid'],[1.5,'light']])appearance.set(page,mode);
 assert.equal(appearance.get(2),'auto');
});
