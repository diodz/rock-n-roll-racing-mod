// Rebuild the private 6x texture set from the original square illustrations.
// Validate every source against the actual editor before publishing any file.
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {parseTeam} from '../web/family/editor-presets.js';
import {portraitId} from '../web/portraits.js';
import {portraitKey,teamKey,validPortrait} from '../server/family/assets.mjs';

const {chromium}=createRequire(import.meta.url)('playwright');
const root=new URL('../',import.meta.url);
const target=new URL('.local/family/',root);
const {drivers}=parseTeam(await readFile(new URL(teamKey,target),'utf8'));
const args=process.argv.slice(2);
if(args.length && (args.length!==2 || args[0]!=='--driver' || !args[1].trim()))
  throw Error('Usage: node scripts/portrait-masters.mjs [--driver NAME]');
const selected=args.length?drivers.filter(d=>d.name===args[1].trim().toUpperCase()):drivers;
assert.ok(selected.length,'Driver not found in the private Family roster.');
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome'});
const textures=new Map();
try{
  const page=await browser.newPage();
  // An isolated browser context runs the same importer as the character editor.
  // No network or local server is involved.
  await page.route('**/*',route=>{
    const {origin,pathname}=new URL(route.request().url());
    if(origin!=='http://127.0.0.1')return route.abort();
    if(pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><main></main>'});
    if(!['/creator.js','/characters.js'].includes(pathname))return route.abort();
    return route.fulfill({path:fileURLToPath(new URL('web'+pathname,root)),contentType:'text/javascript'});
  });
  await page.goto('http://127.0.0.1/');
  await page.evaluate(async()=>{
    const {createCreator}=await import('./creator.js');
    window.list=[];
    document.querySelector('main').append(createCreator({drivers:list,planets:[],changed:()=>{}}));
  });
  for(const {name,portrait,hd} of selected){
    assert.match(name,/^[A-Z0-9][A-Z0-9 .'-]*$/);
    assert.ok(hd,'This driver needs an indexed HD portrait first.');
    const source=new URL('.local/family-drivers/portraits/'+name.toLowerCase()+'.png',root);
    const input=page.getByLabel('Upload portrait',{exact:true});
    await page.getByRole('button',{name:'Add driver'}).click();
    await input.evaluate(field=>field.addEventListener('change',()=>{window.source=field.files[0];},{once:true}));
    await input.setInputFiles(fileURLToPath(source));
    await page.waitForFunction(()=>window.list.at(-1).hd || document.querySelector('.cc-error')?.textContent);
    const exact=await page.evaluate(({portrait,hd})=>{
      const d=list.at(-1);
      return d.portrait===portrait && d.hd===hd;
    },{portrait,hd});
    assert.ok(exact,name+' does not match the installed preset. Check the source and crop.');
    // Export a single 384px game texture. Canvas encoding excludes camera
    // metadata and preserves the illustrated silhouette and full palette.
    const data=await page.evaluate(async()=>{
      const bitmap=await createImageBitmap(window.source);
      if(bitmap.width!==bitmap.height || bitmap.width<384)throw Error('Expected a square master at least 384px across.');
      const c=document.createElement('canvas');
      c.width=c.height=384;
      const ctx=c.getContext('2d');
      ctx.imageSmoothingQuality='high';
      ctx.drawImage(bitmap,0,0,384,384);
      bitmap.close();
      return c.toDataURL('image/png').split(',')[1];
    });
    const key=await portraitId(Buffer.from(portrait,'base64'),Buffer.from(hd,'base64'));
    const bytes=Buffer.from(data,'base64');
    assert.ok(validPortrait(bytes),'Invalid texture for '+name);
    textures.set(key,bytes);
    console.log(name,'384x384',bytes.length,'bytes');
    await page.getByRole('button',{name:'Done',exact:true}).click();
  }
}finally{await browser.close();}
await mkdir(new URL('portraits/',target),{recursive:true});
for(const [digest,bytes] of textures)
  await writeFile(new URL(portraitKey(digest),target),bytes);
console.log('Installed',textures.size,'private portrait textures.');
