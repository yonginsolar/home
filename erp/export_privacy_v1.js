/* v1.0.0 — Review free text only, never financial amounts or statutory/transfer fields. */
(function(root){
 'use strict';
 const digits=/[０-９‐‑‒–—−－]/g;
 const normalize=s=>String(s??'').replace(digits,c=>/[０-９]/.test(c)?c.normalize('NFKC'):'-');
 const resident=/(^|\D)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\s*-?\s*\d{7}(?!\d)/g;
 const account=/((?:계좌(?:\s*번호)?|통장\s*번호|은행|국민|우리|신한|기업|카카오뱅크|케이뱅크|토스뱅크|신협|농협|수협|새마을금고|우체국|bank\s*account|account[_ ]?(?:no|number))[\s:：#="'()·-]{0,10})(\d(?:[ -]?\d){8,17})(?!\d)/gi;
 function clean(value,contacts=false){
   const raw=String(value??'');
   let s=normalize(raw).replace(account,'$1[계좌번호 가림]').replace(resident,'$1[주민번호 가림]');
   if(contacts)s=s.replace(/https?:\/\/[^\s"']*(?:[?&]token=|\/object\/sign\/)[^\s"']*/gi,'[문서 주소 가림]')
     .replace(/(^|\D)01[016789][ -]?\d{3,4}[ -]?\d{4}(?!\d)/g,'$1[연락처 가림]')
     .replace(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi,'[이메일 가림]');
   return s===normalize(raw)?raw:s;
 }
 function cell(value){
   let s=String(value??'');
   if(typeof value==='string'&&/^[\s\u200B]*[=+@-]/.test(s))s="'"+s;
   return /[",\r\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s;
 }
 function restricted(row){
   return Object.entries(row).some(([k,v])=>{
     const key=k.normalize('NFKC').toLowerCase().replace(/[\s_./·()-]/g,'');
     if(clean(k)!==k)return true;
     const raw=String(v??'').trim();
     if(!raw)return false;
     if(/주민(?:등록증?|사업자|법인)?번호|외국인등록번호|주민등록no|^주번\d*$|rrn|residentregistrationnumber|^계좌\d*$|계좌번호|통장번호|bankaccount|account(?:no|number)/.test(key))return true;
     return !/^(법인번호|법인등록번호|사업자번호|조합원번호|금액|출자금액|납입출자금)\d*$/.test(key)&&clean(raw)!==raw;
   });
 }
 root.ErpExportPrivacy=Object.freeze({version:'1.0.0',clean,cell,restricted});
})(window);
