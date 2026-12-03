import {render, checkDrawnImage, roleLabel, recipient} from "../../supabase/functions/member-official-document/render.ts";
import {PNG} from "npm:pngjs@7.0.0";
import {strict as assert} from "node:assert";

const where=Deno.args[0];
if(!where?.startsWith("/private/tmp/member-official-pdf."))throw Error("use dedicated fixture directory");
const font=await Deno.readFile("assets/certificate-fonts/Pretendard-SemiBold.5e1c548732af.ttf");
const all=[
 ["이사장","정관 제47조"],["이사","정관 제47조"],["감사","정관 제47조"],
 ["대의원","정관 제29조"],["선관위원장","정관 제49조"],["선관위원","정관 제49조"]
];
const image=new PNG({width:160,height:100});image.data.fill(0);
assert.throws(()=>checkDrawnImage(new Uint8Array(PNG.sync.write(image))));
for(let i=0;i<140;i++)for(let m=0;m<4;m++){
 const p=((40+Math.round(Math.sin(i/8)*13)+m)*160+i+7)*4;
 image.data[p]=90;image.data[p+3]=255;
}
const ink=new Uint8Array(PNG.sync.write(image));checkDrawnImage(ink);
const base={coop:"test",member:"test",name:"가상조합원",member_no:"TEST-001",
 coop_name:"검증용 햇빛 협동조합",today:"2026-12-03",term_start:"2025-03-01",term_end:"2028-02-29",
 chair:"가상이사장",birth:"1970-01-02"};
for(const [i,[role,basis]] of all.entries())
 Deno.writeFileSync(where+"/appointment-"+i+".pdf",await render("appointment",{...base,role,basis},font,ink));
Deno.writeFileSync(where+"/appointment-fallback.pdf",await render("appointment",{...base,role:"감사"},font,ink));
Deno.writeFileSync(where+"/dividend.pdf",await render("dividend",{...base,rows:[
 {fiscal_year:2025,paid_on:"2026-04-15",gross:10000,tax:1100,net:8900}]},font,ink));
for(const kind of ["chair_only","chair_and_director"]){
 Deno.writeFileSync(where+"/"+kind+".pdf",await render("resign",{...base,role:"이사장"},font,ink,
  {date:"2026-12-31",scope:kind,reason:"가상 사임 신청"}));
}
assert.equal(roleLabel("이사장","chair_only"),"이사장 (이사직 유지)");
assert.equal(recipient({...base,role:"이사장"}),"검증용 햇빛 협동조합 귀중");
console.log("PASS 6 appointments, fallback, paid dividend, 2 chair scopes and nonblank signature");
