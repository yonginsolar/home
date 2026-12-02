(() => {
  'use strict';
  const MAX_FILE=5*1024*1024, MAX_ROWS=5000, MAX_EXPANDED=32*1024*1024;
  const fields={
    name:'이름',phone:'휴대전화번호',capital_amount:'출자금',shares:'출자좌수',
    latest_dividend_amount:'최근 배당',dividend_fiscal_year:'배당 귀속연도',
    estimated_kwh:'발전량',generation_fiscal_year:'발전량 집계연도',
    opening_capital_amount:'기초 출자금',tx_date:'거래일',category:'거래 구분',amount:'거래 금액',tx_shares:'거래 좌수',
    product_name:'펀드명',remaining_principal:'잔여원금',annual_rate_pct:'연이율(%)',maturity_date:'만기일',
    external_contract_key:'계약번호',repayment_method:'상환방식',status:'상태',cumulative_interest_net:'누적 수령이자(세후)',
    fiscal_year_interest_net:'기준연도 수령이자(세후)',interest_fiscal_year:'이자 기준연도',
  };
  const labels={
    name:['이름','성명','조합원명'],phone:['휴대전화번호','휴대폰번호','전화번호','휴대전화','연락처'],
    capital_amount:['출자금','출자금액','최종출자금','출자잔액'],shares:['출자좌수','좌수'],
    latest_dividend_amount:['최근배당','최근배당금','배당금','배당액'],dividend_fiscal_year:['배당귀속연도','배당연도'],
    estimated_kwh:['발전량','발전량kwh','햇빛기여도'],generation_fiscal_year:['발전량집계연도','발전집계연도'],
    opening_capital_amount:['기초출자금','기초출자잔액'],tx_date:['거래일','입금일','거래일자','입금일자','일자'],
    category:['거래구분','구분','거래유형'],amount:['거래금액','금액','입금액'],tx_shares:['거래좌수','변동좌수'],
    product_name:['펀드명'],remaining_principal:['잔여원금'],annual_rate_pct:['연이율','연이율%'],maturity_date:['만기일'],
    external_contract_key:['계약번호'],repayment_method:['상환방식'],status:['상태'],
    cumulative_interest_net:['누적수령이자세후'],fiscal_year_interest_net:['기준연도수령이자세후'],interest_fiscal_year:['이자기준연도'],
  };
  const fundingRequired=['name','phone','product_name','remaining_principal','annual_rate_pct','maturity_date'];
  const order=(mode)=>mode==='funding'?[...fundingRequired,'external_contract_key','repayment_method','status',
    'cumulative_interest_net','fiscal_year_interest_net','interest_fiscal_year']:mode==='ledger'
    ? ['name','phone','tx_date','category','amount','tx_shares','opening_capital_amount','shares','latest_dividend_amount','dividend_fiscal_year','estimated_kwh','generation_fiscal_year']
    : ['name','phone','capital_amount','shares','latest_dividend_amount','dividend_fiscal_year','estimated_kwh','generation_fiscal_year'];
  const required=(mode,scope)=>mode==='funding'?fundingRequired.slice():mode==='ledger'
    ? ['name','phone','tx_date','category','amount',...(scope==='partial'?['opening_capital_amount']:[])]
    : ['name','phone','capital_amount'];
  const validKinds=new Set(['출자','증좌','감좌','환급','배당','기타']);
  const capitalKinds=new Set(['출자','증좌','감좌','환급']);
  const failure=(msg)=>{throw new Error(msg);};
  const badZip=()=>failure('손상되었거나 암호화된 XLSX입니다. 암호 없이 다시 저장해 주세요.');
  const crcTable=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let j=0;j<8;j++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c;});

  async function checkedZip(buffer){
    const v=new DataView(buffer),n=v.byteLength, bytes=new Uint8Array(buffer);
    const u16=p=>v.getUint16(p,true),u32=p=>v.getUint32(p,true);
    if(n<22||u32(0)!==0x04034b50)badZip();
    let end=-1;
    for(let p=n-22;p>=Math.max(0,n-65557);p--)if(u32(p)===0x06054b50&&p+22+u16(p+20)===n){end=p;break;}
    if(end<0||u16(end+4)||u16(end+6)||u16(end+8)!==u16(end+10))badZip();
    const count=u16(end+10),size=u32(end+12),start=u32(end+16);
    if(!count||count>1000||start+size!==end)badZip();
    const files=[],names=new Set(),decoder=new TextDecoder('utf-8',{fatal:true});
    let p=start,expanded=0;
    for(let i=0;i<count;i++){
      if(p+46>end||u32(p)!==0x02014b50)badZip();
      const flags=u16(p+8),method=u16(p+10),crc=u32(p+16),compressed=u32(p+20),size=u32(p+24),
        namelen=u16(p+28),extra=u16(p+30),comment=u16(p+32),local=u32(p+42),nameStart=p+46;
      if(nameStart+namelen+extra+comment>end||flags&0x2041||![0,8].includes(method)||size>14*1024*1024||
         local+30>start||u32(local)!==0x04034b50||u16(local+6)!==flags||u16(local+8)!==method)badZip();
      const offset=local+30+u16(local+26)+u16(local+28);
      if(offset+compressed>start||u16(local+26)!==namelen||
         bytes.subarray(local+30,local+30+namelen).some((b,j)=>b!==bytes[nameStart+j]))badZip();
      const name=decoder.decode(bytes.subarray(nameStart,nameStart+namelen));
      if(!name||names.has(name)||/(^|\/)\.\.\/|\\|^\//.test(name)||
         /vbaProject|\.bin$|(^|\/)externalLinks\//i.test(name))badZip();
      names.add(name);expanded+=size;
      if(expanded>MAX_EXPANDED)failure('압축을 푼 XLSX가 너무 큽니다. 파일을 나누어 주세요.');
      files.push({local,offset,compressed,size,method,crc});
      p=nameStart+namelen+extra+comment;
    }
    if(p!==end||!names.has('[Content_Types].xml')||!names.has('xl/workbook.xml'))badZip();
    files.sort((a,b)=>a.local-b.local);
    for(let i=0;i<files.length;i++){
      const f=files[i];if(i&&files[i-1].offset+files[i-1].compressed>f.local)badZip();
      const data=bytes.subarray(f.offset,f.offset+f.compressed);
      let crc=0xffffffff,len=0;
      const add=(chunk)=>{
        len+=chunk.length;
        if(len>f.size)badZip();
        for(const b of chunk)crc=crcTable[(crc^b)&255]^(crc>>>8);
      };
      if(f.method===0)add(data);
      else {
        let reader;
        try {
          reader=new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
          for(;;){const q=await reader.read();if(q.done)break;add(q.value);}
        }catch{if(reader)void reader.cancel().catch(()=>{});badZip();}
      }
      if(len!==f.size||((crc^0xffffffff)>>>0)!==f.crc)badZip();
    }
  }

  async function readBook(file,xlsx=globalThis.XLSX){
    if(!file||!file.size||file.size>MAX_FILE||!/\.(?:xlsx|csv)$/i.test(file.name))failure('5MB 이하의 XLSX 또는 CSV를 선택해 주세요.');
    const bytes=await file.arrayBuffer();
    let input=bytes,type='array';
    if(/\.xlsx$/i.test(file.name))await checkedZip(bytes);
    else{
      try{input=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
      catch{input=new TextDecoder('euc-kr',{fatal:true}).decode(bytes);}
      type='string';
    }
    const book=xlsx.read(input,{type,sheetRows:MAX_ROWS+2,raw:true,cellFormula:true,cellHTML:false,bookVBA:false});
    if(!book.SheetNames.length||book.SheetNames.length>30)failure('시트 구성을 확인해 주세요.');
    for(const name of book.SheetNames){
      const sheet=book.Sheets[name],range=xlsx.utils.decode_range(sheet['!fullref']||sheet['!ref']||'A1');
      if(range.e.r>MAX_ROWS||range.e.c>=64)failure('제목을 제외하고 최대 5,000행, 64열까지 업로드할 수 있습니다.');
    }
    return book;
  }
  function readSheet(book,name,xlsx=globalThis.XLSX){
    if(!book.SheetNames.includes(name))failure('시트를 다시 선택해 주세요.');
    const sheet=book.Sheets[name],range=xlsx.utils.decode_range(sheet['!ref']||'A1');
    return Array.from({length:range.e.r+1},(_,r)=>Array.from({length:range.e.c+1},(_,c)=>{
      const cell=sheet[xlsx.utils.encode_cell({r,c})];
      if(!cell)return null;
      // No formula strings/links/HTML ever reach application data or an export.
      if(cell.t==='e'||(cell.f&&typeof cell.v!=='number'))return null;
      return cell.v??null;
    }));
  }
  const columnKey=value=>String(value??'').normalize('NFC').replace(/[\s()_-]/g,'').toLowerCase();
  function autoMap(header,mode){
    return Object.fromEntries(order(mode).map(field=>[field,header.findIndex(x=>labels[field].includes(columnKey(x)))]));
  }
  function normalPhone(value){
    const s=String(value??'').trim();if(!/^\+?[0-9() -]+$/.test(s)||s.length>40)return '';
    let n=s.replace(/\D/g,'');if(s.startsWith('+82')&&n.startsWith('821'))n='0'+n.slice(2);
    if(/^10[0-9]{8}$/.test(n))n='0'+n;
    return /^01[016789]\d{7,8}$/.test(n)?n:'';
  }
  function nameOf(value){
    const s=String(value??'').normalize('NFC').trim();
    return s.length<=120&&/^[\p{L}\p{M}][\p{L}\p{M}\p{N} .'·()&-]*$/u.test(s)?s:'';
  }
  function numeric(value,scale=2,signed=false){
    let s=String(value??'').trim().replace(/\s*원$/,'');
    if(!s)return null;
    if(s.includes(',')&&!/^-?[0-9]{1,3}(?:,[0-9]{3})+(?:\.[0-9]+)?$/.test(s))failure('금액이나 좌수 형식을 확인해 주세요.');
    s=s.replace(/,/g,'');
    if(!/^-?[0-9]{1,14}(?:\.[0-9]{1,4})?$/.test(s)||(!signed&&s[0]==='-')||
        (s.split('.')[1]||'').length>scale)failure('금액이나 좌수 형식을 확인해 주세요.');
    const [a,b]=s.split('.');
    const integer=a.replace(/^(-?)0+(?=\d)/,'$1');
    return b===undefined?integer:integer+'.'+b;
  }
  const units=(x)=>{
    const s=String(x),[part,fraction='']=s.replace(/^-/, '').split('.');
    return (s[0]==='-'?-1n:1n)*(BigInt(part)*100n+BigInt(fraction.padEnd(2,'0')));
  };
  function balance(opening,transactions){
    const result=transactions.reduce((sum,t)=>sum+(capitalKinds.has(t.category)?units(t.amount):0n),opening==null?0n:units(opening));
    if(result<0n||result>=10000000000000000n)failure('계산한 출자금 잔액을 확인해 주세요.');
    return (result/100n)+'.'+String(result%100n).padStart(2,'0');
  }
  function dateOf(value,xlsx){
    let s=String(value??'').trim().replace(/\./g,'-').replace(/-$/,'');
    if(typeof value==='number'){
      const d=xlsx.SSF.parse_date_code(value);
      s=d&&[d.y,String(d.m).padStart(2,'0'),String(d.d).padStart(2,'0')].join('-');
    }else{
      const d=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
      if(d)s=[d[1],d[2].padStart(2,'0'),d[3].padStart(2,'0')].join('-');
    }
    if(!s||!/^\d{4}-\d{2}-\d{2}$/.test(s))return '';
    const date=new Date(s+'T00:00:00Z');
    return Number.isFinite(+date)&&date.toISOString().slice(0,10)===s?s:'';
  }
  function canonicalName(name){return name.normalize('NFC').replace(/\s/g,'').toLowerCase();}
  function parseRows(matrix,header,map,mode,scope,asOf,xlsx=globalThis.XLSX){
    const must=required(mode,scope);
    if(must.some(k=>!Number.isInteger(map[k])||map[k]<0)||new Set(Object.values(map).filter(v=>v>=0)).size!==Object.values(map).filter(v=>v>=0).length){
      failure('필수 열을 서로 다른 열에 지정해 주세요.');
    }
    const grouped=new Map(), contractKeys=new Set();let discarded=0;
    const val=(row,k)=>row[map[k]]??null;
    for(let r=header+1;r<matrix.length;r++){
      const a=matrix[r];if(a.every(x=>x==null||String(x).trim()===''))continue;
      const name=nameOf(val(a,'name')),phone=normalPhone(val(a,'phone'));
      if(!name||!phone){discarded++;continue;}
      const key=canonicalName(name)+'\u0000'+phone;
      if(mode==='summary'&&grouped.has(key))failure('조합원별 요약표에 동일인 중복 행이 있습니다. 중복을 정리해 주세요.');
      const g=grouped.get(key)||{row_index:r+1,name,phone,values:{},tx:[],warnings:[],sourceRows:0,issues:[]};
      grouped.set(key,g);g.sourceRows++;
      function put(k,scale,signed=false){
        const source=val(a,k);
        if(source==null||String(source).trim()==='')return null;
        try{return numeric(source,scale,signed);}
        catch{g.issues.push({field:k,row:r+1});return null;}
      }
      if(mode==='funding'){
        const field=k=>String(val(a,k)??'').trim();
        const rowKey=field('external_contract_key');
        if(rowKey&&contractKeys.has(rowKey))failure('파일에 동일한 계약번호가 있습니다.');
        if(rowKey)contractKeys.add(rowKey);
        const product=field('product_name'), term=dateOf(val(a,'maturity_date'),xlsx);
        const rate=put('annual_rate_pct',2), balance=put('remaining_principal',0);
        const cum=put('cumulative_interest_net',0), yearNet=put('fiscal_year_interest_net',0), year=put('interest_fiscal_year',0);
        const method=field('repayment_method'), state=field('status');
        const repay=({'만기일시':'bullet','원리금균등':'equal_pi','원금균등':'equal_p'})[method];
        const status=({'진행 중':'active','만기 연장':'extended','상환 완료':'repaid','중도 해지':'cancelled'})[state]||'active';
        if(!product||product.length>160||!term||rate===null||Number(rate)>20||balance===null||rowKey.length>100
          ||(method&&!repay)||(state&&!['진행 중','만기 연장','상환 완료','중도 해지'].includes(state))
          ||(['repaid','cancelled'].includes(status)&&Number(balance)!==0)||(yearNet===null)!==(year===null)
          ||(year!==null&&(Number(year)<2000||Number(year)>Number(asOf.slice(0,4))))
          ||(cum!==null&&yearNet!==null&&Number(yearNet)>Number(cum)))g.issues.push({field:'product_name',row:r+1});
        (g.values.funding_items??=[]).push({row_no:r+1,external_contract_key:rowKey||null,product_name:product,
          remaining_principal:balance,annual_rate_pct:rate,maturity_date:term,repayment_method:repay||null,status,
          cumulative_interest_net:cum,fiscal_year_interest_net:yearNet,interest_fiscal_year:year});
        continue;
      }
      for(const [k,precision] of [['shares',4],['latest_dividend_amount',2],['dividend_fiscal_year',0],['estimated_kwh',4],['generation_fiscal_year',0]]){
        const x=put(k,precision);
        if(x!==null){
          if((k.endsWith('_year')&&(Number(x)<2000||Number(x)>Number(asOf.slice(0,4))))||
            (g.values[k]!=null&&Number(g.values[k])!==Number(x)))g.issues.push({field:k,row:r+1});
          else g.values[k]=x;
        }
      }
      if(mode==='summary'){
        g.values.capital_amount=put('capital_amount',2);
        if(g.values.capital_amount===null)g.issues.push({field:'capital_amount',row:r+1});
      }else{
        const opening=scope==='partial'?put('opening_capital_amount',2):null;
        if(scope==='partial'){
          if(opening===null||(g.values.opening_capital_amount!=null&&units(g.values.opening_capital_amount)!==units(opening)))
            g.issues.push({field:'opening_capital_amount',row:r+1});
          if(g.values.opening_capital_amount==null)g.values.opening_capital_amount=opening;
        }
        let category=String(val(a,'category')??'').trim();if(category==='탈퇴')category='환급';
        const tx={tx_date:dateOf(val(a,'tx_date'),xlsx),category,amount:put('amount',2,true),shares:put('tx_shares',4,true)};
        if(!tx.tx_date||tx.tx_date>asOf||!validKinds.has(category)||tx.amount===null||
           (['감좌','환급'].includes(category)&&Number(tx.amount)>0)||
           (['출자','증좌','배당'].includes(category)&&Number(tx.amount)<0))g.issues.push({field:'ledger',row:r+1});
        if(tx.amount!==null&&g.tx.some(t=>t.tx_date===tx.tx_date&&t.amount!==null&&units(t.amount)===units(tx.amount)))
          g.warnings.push('중복 입금 의심');
        g.tx.push(tx);
      }
    }
    return {groups:[...grouped.values()],discarded};
  }
  async function previewRows(groups){
    const sha=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(x))),
      b=>b.toString(16).padStart(2,'0')).join('');
    const rows=[];
    for(let i=0;i<groups.length;i+=128)rows.push(...await Promise.all(groups.slice(i,i+128).map(async g=>({
      row_index:g.row_index,phone_sha256:await sha(g.phone),name_sha256:await sha(canonicalName(g.name))
    }))));
    return rows;
  }
  function template(mode,xlsx=globalThis.XLSX){
    const book=xlsx.utils.book_new(),cols=order(mode);
    const sheet=xlsx.utils.aoa_to_sheet([cols.map(k=>fields[k])]);
    sheet['!cols']=cols.map(k=>({wch:['phone','tx_date','generation_fiscal_year','dividend_fiscal_year'].includes(k)?19:14}));
    // Blank typed inputs, no executable formulas and no production example data.
    sheet[xlsx.utils.encode_cell({r:1,c:1})]={t:'s',v:'',z:'@'};
    sheet['!ref']=xlsx.utils.encode_range({s:{r:0,c:0},e:{r:1,c:cols.length-1}});
    xlsx.utils.book_append_sheet(book,sheet,mode==='funding'?'펀딩':mode==='ledger'?'입금 거래 내역표':'조합원별 요약표');
    return book;
  }
  globalThis.CoopcoExternalWorkbook=Object.freeze({fields,order,required,checkedZip,readBook,readSheet,autoMap,normalPhone,
    numeric,dateOf,balance,parseRows,previewRows,template,validKinds});
})();
