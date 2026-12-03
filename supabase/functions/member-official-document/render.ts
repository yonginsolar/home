import { PDFDocument, rgb } from "npm:pdf-lib@1.17.1";
import fontkit from "npm:@pdf-lib/fontkit@1.1.1";
import { PNG } from "npm:pngjs@7.0.0";
import { Buffer } from "node:buffer";

type Value = string | number | null | undefined;
export type DocumentData = {
  coop: string; member: string; name: string; member_no: string; coop_name: string; today: string;
  role?: string; term_start?: string; term_end?: string; basis?: string; chair?: string; birth?: string;
  member_type?: string; business_number?: string|null; corp_number?: string|null;
  rows?: { fiscal_year: number; paid_on: string; gross: number; tax: number; net: number;
    withholding_required?: boolean|null; tax_classification?: string|null; income_tax?: number|null;
    local_tax?: number|null; domestic_corp_excluded?: boolean }[];
};
export type Resignation = { date: string; reason: string; scope?: string | null };

const literal = (v: Value) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim();
const office = (v?: string) => ({ 선관위원장: "선거관리위원장", 선관위원: "선거관리위원" }[v ?? ""] || v || "");
export const roleLabel = (role?: string, scope?: string | null) => role === "이사장" && scope
  ? (scope === "chair_only" ? "이사장 (이사직 유지)" : "이사장 및 이사") : office(role);
export const recipient = (d: DocumentData) => d.coop_name + (d.role === "이사장" ? " 귀중" : " 이사장 귀중");
export const won = (v: number) => new Intl.NumberFormat("ko-KR").format(v) + "원";
const pdfDate = (a: string) => a.replace(/^(\d{4})-(\d{2})-(\d{2})$/, (_m, y, m, d) => `${y}년 ${Number(m)}월 ${Number(d)}일`);
export function checkDrawnImage(b: Uint8Array) {
  if (b.length < 50 || b.length > 200000 || b[0] !== 137 || b[1] !== 80 || b[2] !== 78 || b[3] !== 71) throw Error("INVALID_SIGNATURE");
  const view = new DataView(b.buffer,b.byteOffset,b.byteLength);
  const w = view.getUint32(16), h = view.getUint32(20);
  if (w < 10 || h < 10 || w > 1280 || h > 600 || w*h > 500000) throw Error("INVALID_SIGNATURE");
  const img = PNG.sync.read(Buffer.from(b));
  let dots=0;
  for (let i=0;i<img.data.length;i+=4) {
    if (img.data[i+3]>70 && Math.min(img.data[i],img.data[i+1],img.data[i+2])<180 && ++dots>=18) return;
  }
  throw Error("INVALID_SIGNATURE");
}

export async function render(kind: string,d: DocumentData,fontBytes: Uint8Array,
                             artwork?: Uint8Array,res?: Resignation): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  // Keep Korean glyph IDs as embedded; subsetting this CJK face drops glyphs in PDF viewers.
  const font = await doc.embedFont(fontBytes,{subset:false});
  const ink=rgb(.063,.09,.165), navy=rgb(.12,.29,.48), line=rgb(.78,.83,.88), fill=rgb(.96,.98,.99);
  const W=595.28,H=841.89;
  let page = doc.addPage([W,H]), y = 720;
  const write = (s: Value,x: number,top: number,size=12,color=ink) =>
    page.drawText(literal(s),{x,y:top,font,size,color});
  const center = (s: Value,top: number,size=12,color=ink) => write(s,(W-font.widthOfTextAtSize(literal(s),size))/2,top,size,color);
  const wrap = (s: Value,width: number,size: number) => {
    const out:string[]=[];let buf="";
    for(const word of literal(s).split(/\s+/)){
      if(buf&&font.widthOfTextAtSize(buf+" "+word,size)>width){out.push(buf);buf="";}
      if(buf||font.widthOfTextAtSize(word,size)<=width){buf+=buf?" "+word:word;continue;}
      for(const ch of word){
        if(buf&&font.widthOfTextAtSize(buf+ch,size)>width){out.push(buf);buf="";}
        buf+=ch;
      }
    }
    if(buf||!out.length)out.push(buf);
    return out;
  };
  function text(s: Value,x=73,width=449,size=12) {
    for (const t of wrap(s,width,size)) {write(t,x,y,size);y-=size+8;}
  }
  function section(title: string,frame=false) {
    if (frame) for(const n of [32,37])page.drawRectangle({x:n,y:n,width:W-2*n,height:H-2*n,borderWidth:n===32?2:1,borderColor:navy});
    center(title,737,24,navy);y=690;
  }
  function pair(label: string,value: Value) {
    const lines=wrap(value,321,12), h=Math.max(35,14+18*lines.length);
    page.drawRectangle({x:73,y:y-h,width:449,height:h,borderWidth:.65,borderColor:line});
    page.drawRectangle({x:73,y:y-h,width:114,height:h,color:fill,borderWidth:.65,borderColor:line});
    let labelSize=11;
    while (labelSize>8&&font.widthOfTextAtSize(label,labelSize)>92) labelSize-=.5;
    write(label,84,y-23,labelSize);
    lines.forEach((s,i)=>write(s,198,y-22-i*18));
    y-=h;
  }
  const label = kind==="appointment" ? "위촉장" : kind==="dividend" ? "배당금 지급 확인서" : "사임서";
  doc.setTitle(label);doc.setCreator("협동조합 운영시스템");
  const art = artwork ? (artwork[0]===137 ? await doc.embedPng(artwork) : await doc.embedJpg(artwork)) : null;
  function drawArt(x: number,top: number,maxW: number,maxH: number) {
    if(!art)return;
    const box=art.scale(Math.min(maxW/art.width,maxH/art.height));
    page.drawImage(art,{x:x+(maxW-box.width)/2,y:top-box.height,width:box.width,height:box.height});
  }
  function sign(stamp: string) {
    if(!art)throw Error("SEAL_UNAVAILABLE");
    y-=25;center(pdfDate(d.today),y,12);y-=45;
    const chunks=wrap(stamp,344,15);
    for(const s of chunks){write(s,84,y,15,navy);y-=21;}
    drawArt(455,y+51,57,57);
  }
  if(kind==="appointment"){
    section("위 촉 장",true);
    pair("직책",office(d.role));pair("성명",`${d.name} (조합원번호 ${d.member_no})`);pair("임기",`${d.term_start} ~ ${d.term_end}`);
    y-=42;
    const suff=["이사","감사"].includes(d.role??"")?"로":"으로";
    text(`귀하를 ${d.basis||"본 조합 정관"}에 근거해 본 조합의 ${office(d.role)}${suff} 위촉합니다.`,82,431,14);
    text("지역 사회의 에너지 전환과 협동조합 발전을 위해 뜻깊은 역할을 해 주시기를 부탁드립니다.",82,431,14);
    sign(d.role==="이사장"?d.coop_name:[d.coop_name,"이사장",d.chair].filter(Boolean).join(" "));
  } else if(kind==="dividend"){
    const rows=d.rows||[];
    if(!rows.length)throw Error("NO_PAID_DIVIDEND");
    const company=d.member_type==="단체";
    function heading(initial: boolean) {
      section(initial?"배당금 지급 확인서":"배당금 지급 확인서 · 계속");
      pair(company?"법인·단체명":"성명",`${d.name} (조합원번호 ${d.member_no})`);
      if(company){
        const biz=literal(d.business_number).replace(/^([0-9]{3})([0-9]{2})([0-9]{5})$/,"$1-$2-$3");
        pair("사업자(고유)등록번호",biz||"미등록");
        if(d.corp_number)pair("법인등록번호",literal(d.corp_number).replace(/^([0-9]{6})([0-9]{7})$/,"$1-$2"));
      }
      y-=21;
    }
    const widths=[70,95,91,101,92];
    function divRow(cells: Value[],head=false,corpFull=false){
      let x=73;
      const h=corpFull?36:29;
      cells.forEach((value,i)=>{
        page.drawRectangle({x,y:y-h,width:widths[i],height:h,borderWidth:.65,borderColor:line,
          ...(head?{color:fill}:{})});
        if(i===3&&corpFull){
          write("원천징수 제외",x+7,y-15,9);
          write("(내국법인 · 0원)",x+7,y-28,9);
          x+=widths[i];return;
        }
        let size=head?10:11;
        while(size>7&&font.widthOfTextAtSize(literal(value),size)>widths[i]-12)size-=.5;
        write(value,i<2||head?x+7:x+widths[i]-font.widthOfTextAtSize(literal(value),size)-7,y-19,size);
        x+=widths[i];
      });y-=h;
    }
    const header=()=>divRow(["귀속연도","지급일","세전 배당금","원천징수세액","실지급액"],true);
    heading(true);header();
    for(const r of rows){
      if(y<190){page=doc.addPage([W,H]);heading(false);header();}
      divRow([r.fiscal_year+"년",r.paid_on,won(r.gross),won(r.tax),won(r.net)],false,
        company&&r.domestic_corp_excluded===true&&r.tax===0);
    }
    if(y<240){page=doc.addPage([W,H]);heading(false);}
    y-=30;text("위와 같이 조합원 결산 배당금이 지급되었음을 확인합니다.");
    sign([d.coop_name,"이사장",d.chair].filter(Boolean).join(" "));
  } else if(kind==="resign"&&res){
    const role=roleLabel(d.role,res.scope);
    section("사 임 서");
    pair("사임 직책",role);pair("성명",`${d.name} (조합원번호 ${d.member_no})`);
    if(d.birth)pair("생년월일",d.birth);
    pair("임기",`${d.term_start} ~ ${d.term_end}`);pair("사임 희망일",res.date);pair("사임 사유",res.reason);
    y-=33;text(`본인은 위 사유로 ${d.coop_name} ${role} 직을 사임하고자 사임서를 제출합니다.`);
    y-=15;center(pdfDate(d.today),y,12);y-=36;
    write("사임인: "+d.name,99,y,13);drawArt(325,y+24,185,48);
    if(!art)write("(미서명)",432,y,11);
    y-=57;text(recipient(d),73,449,14);
  } else throw Error("INVALID_DOCUMENT");
  return await doc.save();
}
