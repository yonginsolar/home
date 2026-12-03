// Builds synthetic PDFs for the browser and Poppler tests, without any live services.
import { PNG } from "npm:pngjs@7.0.0";
import { render, type DocumentData } from "../../supabase/functions/member-official-document/render.ts";

const path = Deno.args[0];
if (!path) throw Error("Pass the isolated output directory");
const font = await Deno.readFile("assets/certificate-fonts/Pretendard-SemiBold.5e1c548732af.ttf");
const png = new PNG({width:56,height:56});
for (let i=0;i<56*56;i++) {
  const x=i%56,y=Math.floor(i/56),r=Math.hypot(x-28,y-28);
  if ((r>23&&r<26)||(x>=16&&x<=39&&(y===17||y===38))) {
    png.data[4*i]=160; png.data[4*i+1]=37; png.data[4*i+2]=45; png.data[4*i+3]=255;
  }
}
const stamp=PNG.sync.write(png);
const base: DocumentData = {
  coop:"fixture-a",member:"fixture-member",name:"가상 내국법인",member_no:"00-234",
  coop_name:"가상 햇빛 협동조합",today:"2026-12-03",chair:"가상 이사장",
  member_type:"단체",business_number:"0018123456",corp_number:"0101111234567",
  rows:[
    {fiscal_year:2025,paid_on:"2026-01-12",gross:30000,tax:0,net:30000,domestic_corp_excluded:true},
    {fiscal_year:2024,paid_on:"2025-03-01",gross:12000,tax:0,net:12000}
  ]
};
const personal: DocumentData = {
  ...base,name:"가상 개인",member_type:"개인",business_number:null,corp_number:null,
  rows:[{fiscal_year:2025,paid_on:"2026-01-12",gross:10000,tax:1540,net:8460}]
};
const many: DocumentData = {...base,rows:Array.from({length:26},()=>base.rows![0])};
for (const [filename, d] of [["corporate.pdf",base],["individual.pdf",personal],["corporate-continued.pdf",many]] as const) {
  await Deno.writeFile(path+"/"+filename, await render("dividend",d,font,stamp));
}
