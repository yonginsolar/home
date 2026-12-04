/* Build the private deploy bundle without copying any approved capture to Git. */
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'../..');
require(path.join(repo,'erp/registry_guide_v6_catalog.js'));
const [original,three,output]=process.argv.slice(2).map(p=>path.resolve(p));
for(const dir of [original,three,output]){
 assert.ok(dir&&!dir.startsWith(repo+'/')&&dir!==repo,'asset sources and deploy output must be outside the public worktree');
 assert.ok(fs.statSync(dir).isDirectory());
}
const masked=new Set(['s14.png','pdf1.png','pdf4.png']);
const src=path.join(repo,'supabase/functions/erp-registry-guide-media'),target=path.join(output,'supabase/functions/erp-registry-guide-media');
const {shots,path:logical}=global.CoopRegistryGuideCatalog;
const records=Object.values(shots).filter(s=>s.private),payload={};
assert.equal(records.length,40);
for(const row of records){
 const name=row.file;
 assert.match(name,/^(s\d{2}(_empty)?|pdf[14])\.png$/);
 const p=path.join(masked.has(name)?three:original,name),bytes=fs.readFileSync(p);
 assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a',name);
 assert.equal(bytes.readUInt32BE(16),row.width,name);assert.equal(bytes.readUInt32BE(20),row.height,name);
 if(masked.has(name))assert.notDeepEqual(bytes,fs.readFileSync(path.join(original,name)),name+' must use derived PNG');
 payload[logical+name]=bytes.toString('base64');
}
fs.mkdirSync(target,{recursive:true,mode:0o700});
for(const name of ['index.ts','handler.mjs'])fs.copyFileSync(path.join(src,name),path.join(target,name),fs.constants.COPYFILE_EXCL);
fs.writeFileSync(path.join(target,'media.generated.mjs'),'export const media = Object.freeze('+JSON.stringify(payload)+');\n',{mode:0o600,flag:'wx'});
fs.writeFileSync(path.join(output,'supabase/config.toml'),'project_id = "erp-registry-guide-media"\n[functions.erp-registry-guide-media]\nverify_jwt = true\n',{mode:0o600,flag:'wx'});
console.log('Private deployment package: '+records.length+' PNG, three verified derived inputs, '+Math.round(fs.statSync(path.join(target,'media.generated.mjs')).size/1024)+' KiB, outside public worktree.');
