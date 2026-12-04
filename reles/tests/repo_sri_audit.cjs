/* Audit local assets pinned by HTML tags, JS loaders and asset manifests. */
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const root=execFileSync('git',['rev-parse','--show-toplevel'],{encoding:'utf8'}).trim();
const files=execFileSync('git',['ls-files','-z','--cached','--others','--exclude-standard'],{cwd:root,encoding:'utf8'})
  .split('\0').filter(p=>/\.(?:html?|[cm]?js)$/.test(p)&&!p.startsWith('supabase/.temp/'));
const token='sha(?:256|384|512)-[A-Za-z0-9+/]+={0,2}';
const digest=new Map(),refs=[],unmapped=[];
const worker=fs.readFileSync(path.join(root,'worker.js'),'utf8');
const retained=new Map([...worker.matchAll(/'(\/[^']+?\?[^']+)'\s*:\s*'(\/[^']+?\.(?:js|css))'/g)].map(m=>[m[1],m[2].slice(1)]));
const safePath=(rel,url)=>{
  if(!url||/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(url))return null;
  let name;
  try{name=decodeURIComponent(url.split(/[?#]/,1)[0]);}catch(_){return null;}
  if(!name||/[{}${}\\]/.test(name))return null;
  return path.normalize(name.startsWith('/')?name.slice(1):path.join(path.dirname(rel),name));
};
for(const rel of files){
  const full=path.join(root,rel);
  if(!fs.existsSync(full))continue;
  const source=fs.readFileSync(full,'utf8'),seen=new Set();
  const add=(at,url,sri)=>{
    if(seen.has(at))return;
    seen.add(at);
    const canonical=safePath(rel,url),line=source.slice(0,at).split('\n').length;
    const v=url.match(/(?:\?|&)v=([^&#]+)/)?.[1];
    const asset=canonical&&(retained.get('/'+canonical+'?'+v)||canonical);
    const kind=asset?'local':/^(?:https?:)?\/\//i.test(url)?'external':'unresolved';
    let expected=null;
    if(asset&&!asset.startsWith('../')&&fs.existsSync(path.join(root,asset))&&fs.statSync(path.join(root,asset)).isFile()){
      const algo=sri.split('-',1)[0],key=algo+':'+asset;
      if(!digest.has(key))digest.set(key,algo+'-'+crypto.createHash(algo).update(fs.readFileSync(path.join(root,asset))).digest('base64'));
      expected=digest.get(key);
    }
    refs.push({rel,line,url,asset,sri,expected,kind});
  };
  const attr=(s,name)=>s.match(new RegExp('(?:^|\\s)'+name+'\\s*=\\s*([\\x22\\x27])([^\\x22\\x27]+)\\1','i'))?.[2];
  for(const t of source.matchAll(/<(?:script|link|img)\b[^<>]*>/gi)){
    const sri=attr(t[0],'integrity')?.match(new RegExp(token,'g'))||[];
    for(const pin of sri)add(t.index+t[0].indexOf(pin),attr(t[0],'src')||attr(t[0],'href')||'',pin);
  }
  const quoted="['\\x22\x60]";
  // A literal asset URL followed by its digest, including load(), asset() and arrays.
  for(const re of [
    new RegExp(quoted+'([^\\s\x22\\x27\x60]+)'+quoted+'\\s*[:,]\\s*'+quoted+'('+token+')'+quoted,'g'),
    new RegExp('(?:url|src|href|path)'+quoted+'?\\s*:\\s*(?:(?:new URL|local)\\s*\\(\\s*)?'+quoted+'([^\\s\x22\\x27\x60]+)'+quoted+
      '[^{};]{0,250}?(?:integrity|sri)'+quoted+'?\\s*:\\s*'+quoted+'('+token+')'+quoted,'g'),
    new RegExp('(?:fetch|nativeFetch)\\s*\\(\\s*'+quoted+'([^\\s\x22\\x27\x60]+)'+quoted+
      '\\s*,\\s*\\{[^{};]{0,250}?integrity\\s*:\\s*'+quoted+'('+token+')'+quoted,'g')
  ])for(const m of source.matchAll(re))add(m.index+m[0].lastIndexOf(m[2]),m[1],m[2]);
  // Match pins assigned to a script/link separately from its URL, and reversed manifest properties.
  for(const pin of source.matchAll(new RegExp(token,'g'))){
    if(seen.has(pin.index))continue;
    const prior=source.slice(Math.max(0,pin.index-130),pin.index), ident=prior.match(/([\w$]+)\s*:\s*['"]$/)?.[1];
    if(ident&&!/^(?:integrity|sri)$/.test(ident)){
      const key=ident.replace(/[\W]/g,'');
      const candidates=[...new Set([...source.matchAll(new RegExp('(?:^|[,{\\s])'+key+
        '\\s*:\\s*'+quoted+'([^\\s"\\x27\x60]+?\\.(?:js|mjs|css)(?:\\?[^\\s"\\x27\x60]*)?)'+quoted,'gm'))].map(m=>m[1]))];
      if(candidates.length===1){add(pin.index,candidates[0],pin[0]);continue;}
    }
    const vicinity=source.slice(Math.max(0,pin.index-240),pin.index+pin[0].length+220);
    const candidates=[...new Set([...vicinity.matchAll(/['"`]((?:\.{0,2}\/|https?:\/\/)?[^\s"'\x60<>]+?\.(?:js|mjs|css)(?:\?[^"'\x60\s]*)?)['"`]/g)].map(x=>x[1]))];
    if(candidates.length===1&&!rel.startsWith('reles/tests/'))add(pin.index,candidates[0],pin[0]);
    else if(!rel.startsWith('reles/tests/')&&!/\/(?:vendor|node_modules)\//.test(rel))
      unmapped.push({rel,line:source.slice(0,pin.index).split('\n').length,sri:pin[0],candidates});
  }
}
const local=refs.filter(x=>x.kind==='local'),external=refs.filter(x=>x.kind==='external');
const mismatches=local.filter(x=>x.sri!==x.expected),unresolved=refs.filter(x=>x.kind==='unresolved');
// Two already-retired editor revisions have no matching bytes in this Git
// history. Keep their old fail-closed pins; never repin them to newer code.
const historic=x=>/^erp\/admin_member_assets_20261109_(?:continuity|navigation|photo_safety|return|usability)_legacy\.js$/.test(x.rel)
  && ((x.url==='site_inline_editor.js?v=20261109-editor-continuity-1'&&
       x.sri==='sha384-Yl9lGTIdt1RQey+o1WMfhXJ/msbOl91xG5+SHhztqf6i0BmQ5dsjvOT8Z9TUKIha')
     ||(x.url==='hero_slides_editor.js?v=1.5.2'&&
       x.sri==='sha384-2jkfSGk7lEzSt5aFFs7gjlPdwrNMl8xBPIdiMK1U9+S7q6vybWqqdaEg8ma/fqCJ'));
const archive=mismatches.filter(historic),failed=mismatches.filter(x=>!historic(x));
const result={files:files.length,local:local.length,external:external.length,failed,archive,unresolved,unmapped};
if(process.argv.includes('--external'))result.externalRefs=external;
if(process.argv.includes('--json'))console.log(JSON.stringify(result));
else {
  console.log(`HTML/JS files: ${files.length}; local SRI: ${local.length}; external pins: ${external.length}; local mismatches: ${failed.length}; retired fail-closed pins: ${archive.length}; unresolved: ${unresolved.length}; other literals: ${unmapped.length}`);
  for(const x of [...failed,...unresolved,...unmapped])console.log(JSON.stringify(x));
  if(failed.length||unresolved.length||unmapped.length)process.exitCode=1;
}
