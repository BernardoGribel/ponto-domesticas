{
const $=s=>document.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad=n=>String(n).padStart(2,'0');
const ymd=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const pd=s=>{const[y,m,d]=String(s).split('-').map(Number);return new Date(y,(m||1)-1,d||1)};
const addD=(d,n)=>{const x=new Date(d);x.setDate(x.getDate()+n);return x};
const addY=(d,n)=>new Date(d.getFullYear()+n,d.getMonth(),d.getDate());
const br=s=>{if(!s)return'';const[y,m,d]=s.split('-');return d+'/'+m+'/'+y};
const tm=s=>{const[h,m]=String(s).split(':').map(Number);return h*60+(m||0)};
const hm=min=>{const s=min<0?'-':'';min=Math.abs(Math.round(min));return s+Math.floor(min/60)+'h'+pad(min%60)};
const brl=v=>(v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const num=v=>(v||0).toLocaleString('pt-BR',{maximumFractionDigits:2});
const DOW=['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];
const MES=['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'];
const ORD=[1,2,3,4,5,6,0];
const LBL=['Registrar entrada','Saída para o almoço','Volta do almoço','Registrar saída'];
const DEF={sm:1743,mult:1.5,limite:42,tol:10,feriados:[],aviso_min:10,tol_entrada:15};

/* ---------- dados (Supabase) ---------- */
const CONF=window.PONTO_CONFIG||{};
const sb=window.supabase.createClient(CONF.url,CONF.key,{auth:{persistSession:true,autoRefreshToken:true}});
const DOM=CONF.dominio||'ponto.example.com';
const S={cfg:null,emps:{},perfis:{},marks:{},bat:[],me:null};
const TZ='America/Sao_Paulo';
const fmtSP=new Intl.DateTimeFormat('en-CA',{timeZone:TZ,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
function sp(iso){const p={};for(const x of fmtSP.formatToParts(new Date(iso)))p[x.type]=x.value;return{key:p.year+'-'+p.month+'-'+p.day,hm:p.hour+':'+p.minute,hms:p.hour+':'+p.minute+':'+p.second}}
const dtBR=iso=>{if(!iso)return'';const s=sp(iso);return br(s.key)+' '+s.hm};
let deviceId=null;try{deviceId=localStorage.getItem('pontoDevice');if(!deviceId){deviceId=(crypto.randomUUID?crypto.randomUUID():String(Date.now())+Math.random());localStorage.setItem('pontoDevice',deviceId)}}catch(e){deviceId='sem-armazenamento'}

const cfg=()=>Object.assign({},DEF,S.cfg||{});
const emps=()=>Object.values(S.emps).sort((a,b)=>(a.ordem??9)-(b.ordem??9)||a.nome.localeCompare(b.nome));
const salario=e=>+e.salario||cfg().sm*cfg().mult;
const divisor=e=>(e.jornada||cfg().limite)*5;
const ferSet=()=>new Map((cfg().feriados||[]).map(f=>[f.d,f.n]));
function flash(t){const s=$('#status');s.textContent=t||'';s.hidden=!t}

function perfilJS(p){return{id:p.id,nome:p.nome,papel:p.papel,admissao:p.admissao||'',jornada:p.jornada,salario:p.salario,escala:p.escala||{},ferias:p.ferias||[],quitadoAte:p.quitado_ate||'',device_id:p.device_id,ordem:p.ordem,ativo:p.ativo}}
async function loadAll(){
  const uid=S.me.id,g=S.me.papel==='gestor';
  const [pf,cf,bt,aj,au]=await Promise.all([
    sb.from('perfis').select('*'),
    sb.from('config').select('*').eq('id',1).maybeSingle(),
    sb.from('batidas').select('*').order('id'),
    sb.from('ajustes').select('*').order('id'),
    sb.from('autorizacoes').select('*').order('id')]);
  for(const r of [pf,cf,bt,aj,au])if(r.error){flash('Erro ao carregar: '+r.error.message);return}
  S.cfg=cf.data||null;S.perfis={};S.emps={};
  for(const p of pf.data){const e=perfilJS(p);S.perfis[e.id]=e;if(e.papel==='funcionaria'&&e.ativo!==false)S.emps[e.id]=e}
  S.me=S.perfis[uid]||S.me;S.bat=bt.data;S.marks={};
  const doc=(u,key)=>{const id=u+'_'+key.slice(0,7);return S.marks[id]||(S.marks[id]={dias:{},aut:{},bat:{},adj:{}})};
  for(const b of bt.data){const s=sp(b.criado_em),d=doc(b.user_id,s.key),dd=s.key.slice(8);(d.dias[dd]||(d.dias[dd]=[])).push(s.hm);(d.bat[dd]||(d.bat[dd]=[])).push(b)}
  for(const a of aj.data){const d=doc(a.user_id,a.data),dd=a.data.slice(8);d.dias[dd]=[...a.horarios].sort();d.adj[dd]=a}
  for(const z of au.data){const d=doc(z.user_id,z.data),dd=z.data.slice(8);if(z.status==='limpar')delete d.aut[dd];else d.aut[dd]={st:z.status,por:(S.perfis[z.gestor_id]||{}).nome||'gestor',em:z.criado_em}}
  for(const k in S.marks)for(const dd in S.marks[k].dias)S.marks[k].dias[dd].sort();
  flash('');
}
async function dbw(q){
  const{error}=await q;
  if(error){flash('Não foi possível salvar: '+error.message);return false}
  await loadAll();render(true);return true;
}
async function saveEmp(id,e){
  return dbw(sb.from('perfis').update({admissao:e.admissao||null,jornada:e.jornada||null,salario:e.salario||null,escala:e.escala||{},ferias:e.ferias||[],quitado_ate:e.quitadoAte||null}).eq('id',id));
}
function pedirMotivo(nome,dia,hor){
  return new Promise(res=>{
    const d=$('#dlg');$('#dlgTxt').textContent=`${nome}, ${dia}: ${hor}. Toda correção fica registrada com motivo e autor; a batida original não é apagada.`;
    $('#dlgMotivo').value='';d.showModal();
    const done=v=>{d.close();$('#dlgOk').onclick=$('#dlgNo').onclick=null;res(v)};
    $('#dlgOk').onclick=ev=>{ev.preventDefault();const m=$('#dlgMotivo').value.trim();if(m.length<3){$('#dlgMotivo').focus();return}done(m)};
    $('#dlgNo').onclick=ev=>{ev.preventDefault();done(null)};
  });
}
function distM(a,b,c,d){const R=6371000,r=x=>x*Math.PI/180,dl=r(c-a),dn=r(d-b);const h=Math.sin(dl/2)**2+Math.cos(r(a))*Math.cos(r(c))*Math.sin(dn/2)**2;return 2*R*Math.asin(Math.sqrt(h))}
function localTag(b){
  const c=cfg();if(b.lat==null)return '<span class="tag t-bad">sem GPS</span>';
  const map=`<a href="https://www.google.com/maps?q=${+b.lat},${+b.lng}" target="_blank" rel="noopener">mapa</a>`;
  if(c.casa_lat==null)return map;
  const d=Math.round(distM(c.casa_lat,c.casa_lng,b.lat,b.lng));
  return (d>(c.raio_m||150)?`<span class="tag t-bad">${d} m da casa</span>`:`<span class="tag t-ok">na casa</span>`)+' '+map;
}
function detDia(x){
  const k=Object.keys(S.marks).find(id=>id===$('#eEmp').value+'_'+$('#eMes').value);const m=k?S.marks[k]:null,dd=pad(x.d);
  if(!m)return'';const bs=m.bat[dd]||[],a=m.adj[dd];
  return (bs.length?'<div class="note">'+bs.map(b=>`${esc(sp(b.criado_em).hm)} ${b.foto_path?`<button class="lnk" data-foto="${esc(b.foto_path)}">selfie</button>`:'(PIN)'} ${localTag(b)}${b.fora_escala?' <span class="tag t-he">fora da escala</span>':''}`).join('<br>')+'</div>':'')+
    (a?`<div class="note">Ajustado por ${esc((S.perfis[a.gestor_id]||{}).nome||'gestor')} em ${esc(dtBR(a.criado_em))}: ${esc(a.motivo)}</div>`:'');
}
async function verFoto(path){
  const{data,error}=await sb.storage.from('selfies').createSignedUrl(path,300);
  if(error){flash('Não foi possível abrir a selfie: '+error.message);return}
  $('#fotoImg').src=data.signedUrl;$('#fotoDlg').showModal();
}

/* ---------- cálculo ---------- */
function workedOf(ts){
  let w=0,n=0;
  for(let i=0;i+1<ts.length;i+=2){
    let a=tm(ts[i]),b=tm(ts[i+1]);if(b<a)b+=1440;w+=b-a;
    for(const[x,y]of[[1320,1740],[-120,300]]){const o=Math.min(b,y)-Math.max(a,x);if(o>0)n+=o}
  }
  return{w,n};
}
function emFerias(e,key){return(e.ferias||[]).some(f=>{if(!f.ini)return false;const fim=ymd(addD(pd(f.ini),(+f.dias||0)-1));return key>=f.ini&&key<=fim})}
function calcMes(e,ym){
  const c=cfg(),[y,m]=ym.split('-').map(Number),n=new Date(y,m,0).getDate(),fer=ferSet();
  const mdoc=S.marks[e.id+'_'+ym]||{},aut=mdoc.aut||{},dias=mdoc.dias||{},sal=salario(e),hora=sal/divisor(e),today=ymd(new Date());
  const r={rows:[],pend:0,naut:0,he50:0,he100:0,not:0,faltas:0,atraso:0,trab:0,prev:0,ferias:0,dU:0,dR:0,sal,hora};
  for(let d=1;d<=n;d++){
    const dt=new Date(y,m-1,d),key=ymd(dt),w=dt.getDay(),sc=(e.escala||{})[w],ts=dias[pad(d)]||[];
    const isF=fer.has(key);if(w===0||isF)r.dR++;else r.dU++;
    const{w:wk,n:nt}=workedOf(ts);r.trab+=wk;r.not+=nt;
    const prev=sc?tm(sc.s)-tm(sc.e)-(+sc.i||0):0;
    let oc='',cls='t-ok',saldo=0;
    if(e.admissao&&key<e.admissao){oc='Antes da admissão';}
    else if(emFerias(e,key)){oc='Férias';cls='t-fer';r.ferias++}
    else if(!sc||isF){
      if(wk>0){r.he100+=wk;saldo=wk;oc=isF?'Trabalho em feriado':w===0?'Trabalho no domingo':'Trabalho na folga';cls='t-he'}
      else oc=isF?'Feriado: '+fer.get(key):'Folga';
    }else{
      r.prev+=prev;
      if(!ts.length){if(key<today){r.faltas++;oc='Falta';cls='t-bad'}else oc=key===today?'Hoje':'Previsto'}
      else if(ts.length%2){oc='Marcação ímpar';cls='t-bad'}
      else{saldo=wk-prev;if(saldo>c.tol){r.he50+=saldo;oc='Hora extra';cls='t-he'}else if(saldo<-c.tol){r.atraso+=-saldo;oc='Atraso ou saída antecipada';cls='t-bad'}else{oc='Ok';saldo=0}}
    }
    const ex=cls==='t-he',au=ex?(aut[pad(d)]||null):null;if(ex&&!au)r.pend++;if(au&&au.st==='nao')r.naut++;
    r.rows.push({d,key,w,sc,ts,wk,prev:(sc&&!isF)?prev:0,saldo,oc,cls,off:!sc||isF,ex,au});
  }
  r.v50=r.he50/60*r.hora*1.5;r.v100=r.he100/60*r.hora*2;r.vNot=r.not/52.5*r.hora*0.2;
  r.dsr=r.dU?(r.v50+r.v100+r.vNot)/r.dU*r.dR:0;r.vFal=r.faltas*sal/30;r.vAtr=r.atraso/60*r.hora;
  r.bruto=sal+r.v50+r.v100+r.vNot+r.dsr-r.vFal-r.vAtr;r.enc=r.bruto*0.2;
  return r;
}
function periodos(e){
  if(!e.admissao)return[];
  const adm=pd(e.admissao),lim=addY(new Date(),2),out=[];
  for(let i=0;;i++){
    const ini=addY(adm,i);if(ini>lim||i>60)break;
    const fim=addD(addY(adm,i+1),-1),conc=addD(addY(adm,i+2),-1);
    out.push({ini:ymd(ini),fim:ymd(fim),conc:ymd(conc),saldo:30,usos:[],quit:!!(e.quitadoAte&&ymd(fim)<=e.quitadoAte)});
  }
  const fs=(e.ferias||[]).map((f,ix)=>Object.assign({ix},f)).filter(f=>f.ini).sort((a,b)=>a.ini.localeCompare(b.ini));
  for(const f of fs){
    let rest=(+f.dias||0)+(f.abono?10:0);
    for(const p of out){if(rest<=0)break;if(p.quit||p.saldo<=0||p.fim>=f.ini)continue;const t=Math.min(rest,p.saldo);p.saldo-=t;rest-=t;p.usos.push(f)}
    f.semPeriodo=rest>0;
  }
  const today=ymd(new Date());
  for(const p of out){
    const fimUso=p.usos.map(f=>ymd(addD(pd(f.ini),(+f.dias||0)-1)));
    const fora=fimUso.some(x=>x>p.conc);
    const frac=p.usos.filter(f=>+f.dias>0);
    p.fracErr=frac.length>2||(frac.length&&!frac.some(f=>+f.dias>=14));
    if(p.quit){p.st='Quitado';p.cls='t-ok'}
    else if(p.fim>=today){p.st='Em aquisição';p.cls='t-ok'}
    else if(fora){p.st='Parte após o prazo: pagar em dobro';p.cls='t-bad'}
    else if(p.saldo===0){p.st=fimUso.every(x=>x<today)?'Gozado':'Programado';p.cls=p.st==='Gozado'?'t-ok':'t-fer'}
    else if(p.conc<today){p.st='Vencido: pagar em dobro';p.cls='t-bad'}
    else{const dl=Math.round((pd(p.conc)-pd(today))/864e5);p.st=dl<=90?'Programar já: vence em '+dl+' dias':'A programar ('+p.saldo+' dias)';p.cls=dl<=90?'t-bad':'t-he'}
  }
  const td=ymd(new Date());return out.filter(p=>p.ini<=td&&(!p.quit||p.fim>=ymd(addY(new Date(),-2))));
}

/* ---------- views ---------- */
const views=['hoje','espelho','escala','ferias','fechamento','docs','ajustes','guia'];
function route(){
  if(!S.me||S.me.papel!=='gestor')return;const v=views.includes(location.hash.slice(1))?location.hash.slice(1):'hoje';
  for(const x of views)$('#v-'+x).hidden=x!==v;
  for(const a of document.querySelectorAll('nav a'))a.toggleAttribute('aria-current',a.getAttribute('href')==='#'+v);
  render();
}
const focusIn=id=>{const a=document.activeElement;return a&&a.closest&&a.closest(id)&&/INPUT|SELECT|TEXTAREA/.test(a.tagName)};

function render(force){
  const list=emps();
  if(!$('#v-hoje').hidden)rHoje(list);
  if(!$('#v-docs').hidden)rDocs(list);
  if(!$('#v-espelho').hidden&&(force||!focusIn('#eTab')))rEspelho(list);
  if(!$('#v-escala').hidden&&(force||!focusIn('#escCards')))rEscala(list);
  if(!$('#v-ferias').hidden&&(force||!focusIn('#fCards')))rFerias(list);
  if(!$('#v-fechamento').hidden)rFech(list);
  if(!$('#v-ajustes').hidden&&(force||!focusIn('#v-ajustes')))rAjustes();
}

function rHoje(list){
  rSolH();
  const now=new Date(),k=sp(now.toISOString()).key,fer=ferSet();
  $('#hData').textContent=now.toLocaleDateString('pt-BR',{weekday:'long',day:'numeric',month:'long',timeZone:TZ});
  let pend=0;for(const e of list)pend+=calcMes(e,k.slice(0,7)).pend;
  $('#hPend').innerHTML=pend?`<a href="#espelho">${pend} dia(s) com hora extra aguardando sua autorização este mês</a>`:'Nenhuma autorização pendente este mês.';
  $('#hCards').innerHTML=list.map(e=>{
    const m=S.marks[e.id+'_'+k.slice(0,7)]||{bat:{}},bs=(m.bat||{})[k.slice(8)]||[],sc=(e.escala||{})[now.getDay()];
    const st=emFerias(e,k)?'Férias':fer.has(k)?'Feriado':sc?`Escala ${sc.e} às ${sc.s}`:'Folga';
    return `<div class="card"><h3>${esc(e.nome)}</h3><p class="note">${esc(st)} · ${bs.length} batida(s)</p>
    <ul class="marks">${bs.map((b,i)=>`<li>${esc(sp(b.criado_em).hm)} <span>${esc((LBL[i%4]||'').replace('Registrar ',''))}</span></li><li style="border:0;padding-top:0;font-weight:500"><span>${b.foto_path?`<button class="lnk" data-foto="${esc(b.foto_path)}">ver selfie</button>`:'confirmada por PIN'} ${localTag(b)} ${b.fora_escala?'<span class="tag t-he">fora da escala</span>':''}${b.justificativa?`<br><span class="note">Atraso justificado: ${esc(b.justificativa)}</span>`:''}</span></li>`).join('')||'<li><span>Nenhuma batida hoje</span></li>'}</ul></div>`}).join('');
}

function autCell(x){
  const a=x.au;
  if(a)return `<br><span class="note">${a.st==='ok'?'Autorizada':'Não autorizada'} por ${esc(a.por||'gestor')} em ${esc(dtBR(a.em))}</span> <button class="lnk" data-aut="limpar" data-dd="${pad(x.d)}">Desfazer</button>`;
  return `<br><span class="tag t-bad">Pendente</span> <button class="lnk" data-aut="ok" data-dd="${pad(x.d)}">Autorizar</button><button class="lnk" data-aut="nao" data-dd="${pad(x.d)}">Não autorizada</button>`;
}
async function setAut(dd,st){
  const e=S.emps[$('#eEmp').value],ym=$('#eMes').value;
  await dbw(sb.from('autorizacoes').insert({user_id:e.id,data:ym+'-'+dd,status:st}));
}
function pedidoAprovado(e,now){const k=ymd(now),m=now.getHours()*60+now.getMinutes(),t=cfg().tol;return(S.solH||[]).some(q=>q.user_id===e.id&&q.status==='aprovada'&&q.data===k&&m>=tm(q.ini)-t-15&&m<=tm(q.fim)+t)}
function foraEscala(e,now){
  if(pedidoAprovado(e,now))return false;
  const k=ymd(now),sc=(e.escala||{})[now.getDay()],tol=cfg().tol,m=now.getHours()*60+now.getMinutes();
  if(!sc||ferSet().has(k)||emFerias(e,k))return true;
  return m<tm(sc.e)-tol-15||m>tm(sc.s)+tol;
}
function empOpts(id,list){const s=$(id),v=s.value;s.innerHTML=list.map(e=>`<option value="${esc(e.id)}">${esc(e.nome)}</option>`).join('');if(v&&S.emps[v])s.value=v;else if(!S.emps[s.value])s.value=list[0]?.id||''}
function rEspelho(list){
  empOpts('#eEmp',list);if(!$('#eMes').value)$('#eMes').value=ymd(new Date()).slice(0,7);
  const e=S.emps[$('#eEmp').value];if(!e){$('#eTab').innerHTML='';$('#eKpi').innerHTML='';return}
  const r=calcMes(e,$('#eMes').value);
  $('#eKpi').innerHTML=[['Trabalhado',hm(r.trab)],['Previsto',hm(r.prev)],['Extras 50%',hm(r.he50),1],['Extras 100%',hm(r.he100),1],['Faltas',r.faltas],['Pendentes de autorização',r.pend,r.pend],['Atrasos',hm(r.atraso)]].map(([a,b,h])=>`<div class="kpi${h?' hl':''}"><b>${esc(b)}</b><span>${a}</span></div>`).join('');
  $('#eTab').innerHTML='<thead><tr><th>Dia</th><th>Escala</th><th>Marcações</th><th class="n">Trabalhado</th><th class="n">Saldo</th><th>Situação</th></tr></thead><tbody>'+
  r.rows.map(x=>`<tr class="${x.off?'off':''}"><td>${pad(x.d)} ${DOW[x.w]}</td><td>${x.sc?esc(x.sc.e+'–'+x.sc.s):'Folga'}</td><td><input aria-label="Marcações do dia ${x.d}" data-d="${pad(x.d)}" value="${esc(x.ts.join(' '))}" style="width:100%;max-width:220px">${detDia(x)}</td><td class="n">${x.wk?hm(x.wk):''}</td><td class="n">${x.saldo?hm(x.saldo):''}</td><td><span class="tag ${x.cls}">${esc(x.oc)}</span>${x.ex?autCell(x):''}</td></tr>`).join('')+'</tbody>';
}
async function editDay(inp){
  const e=S.emps[$('#eEmp').value],ym=$('#eMes').value,dd=inp.dataset.d;
  const ts=(inp.value.match(/\d{1,2}[:h]\d{2}/g)||[]).map(t=>{const[h,m]=t.split(/[:h]/);return pad(+h)+':'+m}).sort();
  const motivo=await pedirMotivo(e.nome,br(ym+'-'+dd),ts.join(' ')||'sem marcações');
  if(!motivo){render(true);return}
  await dbw(sb.from('ajustes').insert({user_id:e.id,data:ym+'-'+dd,horarios:ts,motivo}));
}
function rEscala(list){
  const c=cfg(),cnt=[0,0,0,0,0,0,0];
  for(const e of list)for(const w of ORD)if((e.escala||{})[w])cnt[w]++;
  $('#cov').innerHTML=ORD.map(w=>`<div class="${cnt[w]?'':'z'}">${DOW[w]}<small>${cnt[w]} na casa</small></div>`).join('');
  $('#escCards').innerHTML=list.map(e=>{
    const sc=e.escala||{};let tot=0,warn=[];const folgas=ORD.filter(w=>!sc[w]).length;
    const rows=ORD.map(w=>{const s=sc[w];const h=s?tm(s.s)-tm(s.e)-(+s.i||0):0;tot+=h;if(h>480)warn.push(DOW[w]+' passa de 8h');
      return `<tr><td><label style="display:flex;gap:8px;align-items:center;flex-direction:row;color:var(--ink)"><input type="checkbox" data-k="on" data-w="${w}" ${s?'checked':''}>${DOW[w]}</label></td>
      <td><input type="time" data-k="e" data-w="${w}" value="${esc(s?.e||'')}" ${s?'':'disabled'} aria-label="Entrada ${DOW[w]}"></td>
      <td><input type="time" data-k="s" data-w="${w}" value="${esc(s?.s||'')}" ${s?'':'disabled'} aria-label="Saída ${DOW[w]}"></td>
      <td><input type="number" data-k="i" data-w="${w}" value="${esc(s?.i??'')}" ${s?'':'disabled'} aria-label="Intervalo ${DOW[w]}"></td>
      <td class="n">${s?hm(h):'Folga'}</td></tr>`}).join('');
    if(tot>c.limite*60)warn.push('Semana acima do limite legal de '+c.limite+'h');
    if(tot>(e.jornada||c.limite)*60)warn.push('Semana acima da jornada contratada');
    if(folgas<2)warn.push('Menos de 2 folgas na semana');
    if(sc[0])warn.push('Trabalha aos domingos: o descanso deve cair preferencialmente no domingo');
    return `<div class="card" data-emp="${esc(e.id)}"><h3>${esc(e.nome)}</h3>
    <div class="row">
      <label>Admissão<input type="date" data-f="admissao" value="${esc(e.admissao||'')}"></label>
      <label>Jornada contratada (h/sem)<input type="number" data-f="jornada" value="${esc(e.jornada||'')}" style="width:120px"></label>
      <label>Salário (R$)<input type="number" step="0.01" data-f="salario" placeholder="${esc(num(salario(e)))}" value="${esc(e.salario||'')}" style="width:140px"></label>
      <label>Férias quitadas até<input type="date" data-f="quitadoAte" value="${esc(e.quitadoAte||'')}"></label>
    </div>
    <div class="scroll"><table class="esc"><thead><tr><th>Dia</th><th>Entrada</th><th>Saída</th><th>Intervalo (min)</th><th class="n">Horas</th></tr></thead><tbody>${rows}
    <tr class="tot"><td colspan="4">Total semanal</td><td class="n">${hm(tot)}</td></tr></tbody></table></div>
    ${warn.map(w=>`<p class="warn">${esc(w)}</p>`).join('')}
    <p class="note">Celular: ${e.device_id?'vinculado <button class="lnk" data-unbind="1">Desvincular</button>':'ainda não vinculado (vincula no primeiro login)'}</p>
    <p class="note">Hora normal ${brl(salario(e)/divisor(e))} (divisor ${divisor(e)}). Salário em branco usa ${num(c.mult)} × salário mínimo.</p></div>`}).join('')+
  `<div class="card"><h3>Novo usuário</h3><p class="note">1) No Supabase, em Authentication, Users, clique em Add user: e-mail nome@ponto.example.com (ex.: maria@ponto.example.com), senha = PIN de 6 dígitos, marque Auto Confirm. 2) Preencha abaixo.</p>
    <form id="nuForm" class="row"><label>Login<input id="nuLogin" placeholder="maria" autocapitalize="none"></label><label>Nome<input id="nuNome" placeholder="Maria"></label><label>Perfil<select id="nuPapel"><option value="funcionaria">Funcionária</option><option value="gestor">Administrador</option></select></label><button class="pri" type="submit">Cadastrar</button><span class="note" id="nuMsg"></span></form></div>`;
}
async function editEmp(el){
  const card=el.closest('[data-emp]'),e=JSON.parse(JSON.stringify(S.emps[card.dataset.emp]));delete e.id;
  if(el.dataset.f){const v=el.value;if(el.dataset.f==='jornada'||el.dataset.f==='salario'){if(v)e[el.dataset.f]=+v;else delete e[el.dataset.f]}else e[el.dataset.f]=v}
  else{
    const w=el.dataset.w,k=el.dataset.k;e.escala=e.escala||{};
    if(k==='on'){if(el.checked)e.escala[w]={e:'07:00',s:'16:00',i:60};else delete e.escala[w]}
    else if(e.escala[w])e.escala[w][k]=k==='i'?(+el.value||0):el.value;
  }
  await saveEmp(card.dataset.emp,e);
}

function rFerias(list){
  const nw=new Date(),y=+$('#fAno').value||nw.getFullYear()+(nw.getMonth()===11?1:0);if(!$('#fAno').value)$('#fAno').value=y;
  $('#fTitle').textContent='Férias '+y;
  const y0=new Date(y,0,1),len=(new Date(y+1,0,1)-y0)/864e5,pct=d=>Math.max(0,Math.min(100,(pd(d)-y0)/864e5/len*100));
  const seg=[];
  $('#gantt').innerHTML=`<div class="gm"><span></span>${MES.map(m=>`<span>${m}</span>`).join('')}</div>`+list.map(e=>{
    const bars=(e.ferias||[]).filter(f=>f.ini).map(f=>{const fim=ymd(addD(pd(f.ini),(+f.dias||1)-1));seg.push({n:e.nome,ini:f.ini,fim});
      if(fim<ymd(y0)||f.ini>=ymd(new Date(y+1,0,1)))return'';const l=pct(f.ini),r=pct(ymd(addD(pd(fim),1)));
      return `<div class="gb" style="left:${l}%;width:${Math.max(r-l,.6)}%" title="${esc(br(f.ini)+' a '+br(fim))}">${esc(f.dias)}d</div>`}).join('');
    const lims=periodos(e).filter(p=>!p.quit&&p.saldo>0&&p.conc.startsWith(String(y))).map(p=>`<div class="gb lim" style="left:${pct(p.conc)}%" title="Limite ${esc(br(p.conc))}"></div>`).join('');
    return `<div class="gr"><b>${esc(e.nome)}</b><div class="gt">${bars}${lims}</div></div>`}).join('')+
    '<p class="note">Barras em bronze: férias programadas. Linha tracejada: data-limite de concessão de um período ainda em aberto.</p>';
  const conf=[];for(let i=0;i<seg.length;i++)for(let j=i+1;j<seg.length;j++){const a=seg[i],b=seg[j];if(a.n!==b.n&&a.ini<=b.fim&&b.ini<=a.fim)conf.push(a.n+' e '+b.n+' de férias ao mesmo tempo ('+br(a.ini>b.ini?a.ini:b.ini)+')')}
  $('#fAlert').innerHTML=conf.map(c=>`<p class="warn">${esc(c)}</p>`).join('');
  const sol=(S.sol||[]).filter(s=>s.status==='pendente');
  $('#fSol').innerHTML=sol.length?'<h3>Pedidos de férias</h3><div class="scroll"><table class="stack"><thead><tr><th>Funcionária</th><th>Início</th><th>Dias</th><th>Pedido em</th><th></th></tr></thead><tbody>'+sol.map(s=>`<tr><td>${esc((S.perfis[s.user_id]||{}).nome)}</td><td>${esc(br(s.ini))}${s.menos90?'<br><span class="tag t-bad">menos de 90 dias</span>':''}</td><td>${s.dias}${s.abono?' + abono':''}</td><td>${esc(dtBR(s.criado_em))}</td><td><button class="lnk" data-sol="${s.id}" data-st="aprovada">${s.menos90?'Autorizar exceção e aprovar':'Aprovar'}</button><button class="lnk" data-sol="${s.id}" data-st="recusada">Recusar</button></td></tr>`).join('')+'</tbody></table></div>':'';
  $('#fCards').innerHTML='<div class="grid">'+list.map(e=>{
    const ps=periodos(e),sal=salario(e);
    const fs=(e.ferias||[]).map((f,ix)=>{const v=sal/30*(+f.dias||0)*4/3+(f.abono?sal/30*10*4/3:0);
      return `<tr><td><input type="date" data-x="ini" data-ix="${ix}" value="${esc(f.ini||'')}" aria-label="Início"></td><td><input type="number" data-x="dias" data-ix="${ix}" value="${esc(f.dias||'')}" style="width:72px" aria-label="Dias"></td><td><input type="checkbox" data-x="abono" data-ix="${ix}" ${f.abono?'checked':''} aria-label="Abono de 10 dias"></td><td class="n">${brl(v)}<br><span class="note">pagar até ${f.ini?br(ymd(addD(pd(f.ini),-2))):''}</span>${f.excecao?`<br><span class="tag t-he" title="${esc(f.excecao.motivo)}">exceção autorizada</span>`:''}</td><td><button class="lnk" data-x="del" data-ix="${ix}">Remover</button></td></tr>`}).join('');
    return `<div class="card" data-emp="${esc(e.id)}"><h3>${esc(e.nome)}</h3><p class="note">Admissão ${esc(br(e.admissao))}</p>
    <table><thead><tr><th>Período aquisitivo</th><th>Conceder até</th><th>Situação</th></tr></thead><tbody>${ps.map(p=>`<tr><td>${br(p.ini)} a ${br(p.fim)}</td><td>${br(p.conc)}</td><td><span class="tag ${p.cls}">${esc(p.st)}</span>${p.fracErr?'<br><span class="warn">Fracionamento fora da regra</span>':''}</td></tr>`).join('')}</tbody></table>
    <h3 style="font-size:17px;margin-top:14px">Programação</h3>
    <div class="scroll"><table class="stack"><thead><tr><th>Início</th><th>Dias</th><th>Abono</th><th class="n">Valor + 1/3</th><th></th></tr></thead><tbody>${fs||'<tr><td colspan="5" class="note">Nada programado</td></tr>'}</tbody></table></div>
    <div class="row"><button data-x="add">Programar férias</button></div></div>`}).join('')+'</div>';
}
async function editFer(el){
  const card=el.closest('[data-emp]'),e=JSON.parse(JSON.stringify(S.emps[card.dataset.emp]));delete e.id;
  e.ferias=e.ferias||[];const x=el.dataset.x,ix=+el.dataset.ix;
  if(x==='add')e.ferias.push({ini:'',dias:30,abono:false});
  else if(x==='del')e.ferias.splice(ix,1);
  else if(x==='abono')e.ferias[ix].abono=el.checked;
  else if(x==='dias')e.ferias[ix].dias=+el.value||0;
  else e.ferias[ix][x]=el.value;
  if(x==='ini'&&el.value){
    const lim=ymd(addD(new Date(),90));
    if(el.value<lim){
      const m=await pedirMotivo(S.emps[card.dataset.emp].nome,'férias a partir de '+br(el.value),'menos de 90 dias de antecedência (regra da casa). Informe o motivo para autorizar a exceção');
      if(!m){render(true);return}
      e.ferias[ix].excecao={motivo:m,por:S.me.nome,em:new Date().toISOString()};
    }else delete e.ferias[ix].excecao;
    e.ferias[ix].marcado_em=new Date().toISOString();
  }
  await saveEmp(card.dataset.emp,e);
}

function rFech(list){
  if(!$('#cMes').value)$('#cMes').value=ymd(new Date()).slice(0,7);
  const ym=$('#cMes').value,rs=list.map(e=>({e,r:calcMes(e,ym)}));
  const T=k=>rs.reduce((a,x)=>a+x.r[k],0);
  const pend=T('pend');$('#cPend').textContent=pend?pend+' dia(s) com hora extra aguardando autorização do gestor. Revise no Espelho antes de fechar. As horas trabalhadas são devidas mesmo sem autorização; a recusa serve para registro e advertência.':'';
  $('#cKpi').innerHTML=[['Folha bruta',brl(T('bruto'))],['Horas extras + DSR',brl(T('v50')+T('v100')+T('dsr')),1],['Encargos do empregador (est.)',brl(T('enc'))],['Custo total estimado',brl(T('bruto')+T('enc'))]].map(([a,b,h])=>`<div class="kpi${h?' hl':''}"><b>${b}</b><span>${a}</span></div>`).join('');
  $('#cTab').innerHTML='<thead><tr><th>Funcionária</th><th class="n">Salário</th><th class="n">Extra 50%</th><th class="n">Extra 100%</th><th class="n">Noturno</th><th class="n">DSR</th><th class="n">Faltas e atrasos</th><th class="n">Bruto</th></tr></thead><tbody>'+
   rs.map(({e,r})=>`<tr><td>${esc(e.nome)}</td><td class="n">${brl(r.sal)}</td><td class="n">${hm(r.he50)} · ${brl(r.v50)}</td><td class="n">${hm(r.he100)} · ${brl(r.v100)}</td><td class="n">${brl(r.vNot)}</td><td class="n">${brl(r.dsr)}</td><td class="n">${r.faltas}f ${hm(r.atraso)} · -${brl(r.vFal+r.vAtr)}</td><td class="n"><b>${brl(r.bruto)}</b></td></tr>`).join('')+
   `<tr class="tot"><td>Total</td><td class="n">${brl(T('sal'))}</td><td class="n">${brl(T('v50'))}</td><td class="n">${brl(T('v100'))}</td><td class="n">${brl(T('vNot'))}</td><td class="n">${brl(T('dsr'))}</td><td class="n">-${brl(T('vFal')+T('vAtr'))}</td><td class="n">${brl(T('bruto'))}</td></tr></tbody>`;
  const[y,m]=ym.split('-').map(Number),ini=ymd(new Date(y,m-1,1)),fim=ymd(new Date(y,m,0));
  const L=['eSocial Doméstico · competência '+pad(m)+'/'+y,''];
  for(const{e,r}of rs){
    L.push(e.nome.toUpperCase()+' (admissão '+br(e.admissao)+')');
    L.push('  Salário mensal ............ '+brl(r.sal));
    if(r.he50)L.push('  Horas extras 50% .......... '+num(r.he50/60)+' h = '+brl(r.v50));
    if(r.he100)L.push('  Horas extras 100% ......... '+num(r.he100/60)+' h = '+brl(r.v100));
    if(r.vNot)L.push('  Adicional noturno ......... '+brl(r.vNot));
    if(r.dsr)L.push('  DSR sobre variáveis ....... '+brl(r.dsr));
    if(r.faltas)L.push('  Faltas injustificadas ..... '+r.faltas+' dia(s) = -'+brl(r.vFal));
    if(r.vAtr)L.push('  Atrasos ................... '+hm(r.atraso)+' = -'+brl(r.vAtr));
    for(const f of e.ferias||[]){if(!f.ini)continue;const pay=ymd(addD(pd(f.ini),-2));if(pay>=ini&&pay<=fim||f.ini>=ini&&f.ini<=fim)L.push('  Férias: '+f.dias+' dias a partir de '+br(f.ini)+(f.abono?' + abono 10 dias':'')+'; pagar até '+br(pay)+' (lançar em Férias no eSocial)')}
    if(r.pend)L.push('  ATENÇÃO: '+r.pend+' dia(s) com extra pendente de autorização');
    if(r.naut)L.push('  Obs.: '+r.naut+' dia(s) de extra não autorizada (pagas; registrar advertência)');
    L.push('  Base de cálculo bruta ..... '+brl(r.bruto),'');
  }
  L.push('Total bruto: '+brl(T('bruto'))+' · Encargos do empregador estimados: '+brl(T('enc')),'Pagar o DAE até o dia 7 do mês seguinte.');
  $('#resumo').textContent=L.join('\n');
}

function rAjustes(){
  const c=cfg();$('#aLat').value=c.casa_lat??'';$('#aLng').value=c.casa_lng??'';$('#aRaio').value=c.raio_m||200;$('#aAviso').value=c.aviso_min??10;$('#aTolE').value=c.tol_entrada??15;$('#aSm').value=c.sm;$('#aMult').value=c.mult;$('#aLim').value=c.limite;$('#aTol').value=c.tol;
  $('#aFer').value=(c.feriados||[]).map(f=>f.d+' '+f.n).join('\n');
}

/* ---------- eventos ---------- */
addEventListener('hashchange',route);
$('#eEmp').addEventListener('change',render);$('#eMes').addEventListener('change',render);
$('#eTab').addEventListener('change',ev=>{if(ev.target.dataset.d)editDay(ev.target)});
$('#eTab').addEventListener('click',ev=>{const b=ev.target.closest('button[data-aut]');if(b)setAut(b.dataset.dd,b.dataset.aut)});
$('#escCards').addEventListener('change',ev=>{if(ev.target.closest('[data-emp]'))editEmp(ev.target)});
$('#escCards').addEventListener('click',async ev=>{const b=ev.target.closest('[data-unbind]');if(!b)return;const id=b.closest('[data-emp]').dataset.emp;await dbw(sb.from('perfis').update({device_id:null}).eq('id',id))});
$('#fAno').addEventListener('change',render);
$('#fCards').addEventListener('change',ev=>{if(ev.target.dataset.x)editFer(ev.target)});
$('#fCards').addEventListener('click',ev=>{const b=ev.target.closest('button[data-x]');if(b)editFer(b)});
$('#cMes').addEventListener('change',render);
$('#copy').addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('#resumo').textContent);$('#copied').textContent='Copiado.'}catch(e){$('#copied').textContent='Não foi possível copiar: selecione o texto abaixo.'}});
$('#aSave').addEventListener('click',async()=>{
  const fer=$('#aFer').value.split('\n').map(l=>l.trim()).filter(Boolean).map(l=>{const m=l.match(/^(\d{4}-\d{2}-\d{2})\s*(.*)$/);return m?{d:m[1],n:m[2]||'Feriado'}:null}).filter(Boolean);
  const ok=await dbw(sb.from('config').update({sm:+$('#aSm').value||DEF.sm,mult:+$('#aMult').value||DEF.mult,limite:+$('#aLim').value||DEF.limite,tol:+$('#aTol').value||0,feriados:fer,casa_lat:$('#aLat').value===''?null:+$('#aLat').value,casa_lng:$('#aLng').value===''?null:+$('#aLng').value,raio_m:+$('#aRaio').value||200,aviso_min:+$('#aAviso').value||10,tol_entrada:+$('#aTolE').value||15}).eq('id',1));
  if(!ok)return;
  $('#aMsg').textContent='Salvo.';
});

/* ---------- funcionária ---------- */
let stream=null,geo=null,geoWatch=null,lastPunch=0;
const temCasa=()=>{const c=cfg();return c.casa_lat!=null&&c.casa_lng!=null};
const raio=()=>+cfg().raio_m||200;
function distCasa(p){const c=cfg();return distM(p.latitude,p.longitude,+c.casa_lat,+c.casa_lng)}
function naCasa(p){return !temCasa()||(p&&distCasa(p)-Math.min(p.accuracy||0,50)<=raio())}
function batidasHoje(e){const k=sp(new Date().toISOString()).key,m=S.marks[e.id+'_'+k.slice(0,7)]||{bat:{}};return(m.bat||{})[k.slice(8)]||[]}
function situacaoEntrada(e,now){
  const k=ymd(now),sc=(e.escala||{})[now.getDay()];
  if(!sc||ferSet().has(k)||emFerias(e,k)||batidasHoje(e).length)return null;
  const atraso=now.getHours()*60+now.getMinutes()-tm(sc.e);
  return{atraso,ini:sc.e,lim:hm(tm(sc.e)+(+cfg().tol_entrada||15)).replace('h',':')};
}
function minhaLista(){return emps().filter(e=>e.id===S.me.id)}
function rMeu(){
  const e=S.perfis[S.me.id];if(!e)return;
  const now=new Date(),k=sp(now.toISOString()).key,fer=ferSet(),sc=(e.escala||{})[now.getDay()];
  $('#mNome').textContent=e.nome;
  $('#mHoje').textContent=now.toLocaleDateString('pt-BR',{weekday:'long',day:'numeric',month:'long',timeZone:TZ});
  $('#mEsc').textContent=emFerias(e,k)?'Hoje: férias':fer.has(k)?'Hoje: feriado ('+fer.get(k)+')':sc?`Sua escala hoje: ${sc.e} às ${sc.s}, intervalo de ${sc.i} min`:'Hoje é sua folga';
  const m=S.marks[e.id+'_'+k.slice(0,7)]||{bat:{}},bs=(m.bat||{})[k.slice(8)]||[];
  $('#mBat').innerHTML=bs.length?bs.map((b,i)=>`<li>${esc(sp(b.criado_em).hms)}<span>${esc((LBL[i%4]||'').replace('Registrar ',''))} · comprovante ${esc(String(b.hash||'').slice(0,10))}</span></li>`).join(''):'<li><span>Nenhuma batida hoje</span></li>';
  $('#mPunch').textContent=LBL[bs.length%4];
  const blocked=S.vinculo==='outro';
  $('#mPunch').disabled=blocked;$('#mVinc').hidden=!blocked;
  if(!$('#mt-hist').hidden)rHist();
}
function clock(){const s=sp(new Date().toISOString());for(const id of['#mClock','#hClock'])if($(id))$(id).textContent=s.hm}

function startGeo(){
  geo=null;$('#cGeo').textContent='Buscando localização…';
  if(!navigator.geolocation){$('#cGeo').textContent='Este celular não informa localização.';return}
  geoWatch=navigator.geolocation.watchPosition(p=>{geo=p.coords;
      if(!temCasa()){$('#cGeo').textContent=`Localização ok (precisão de ${Math.round(geo.accuracy)} m)`;return}
      const d=Math.round(distCasa(geo));$('#cGeo').textContent=naCasa(geo)?`Você está no local de trabalho (${d} m da casa)`:`Fora do local de trabalho: ${d} m da casa (limite de ${raio()} m). A batida não será aceita daqui.`},
    err=>{$('#cGeo').textContent=temCasa()?'Localização desligada: ative o GPS e permita o acesso. Sem localização a batida não é aceita.':'Localização desligada: ative o GPS e permita o acesso para este site. A batida será registrada sem localização.'},{enableHighAccuracy:true,timeout:20000,maximumAge:0});
}
function stopCap(){if(stream){for(const t of stream.getTracks())t.stop();stream=null}if(geoWatch!=null){navigator.geolocation.clearWatch(geoWatch);geoWatch=null}$('#cap').hidden=true}
async function abrirCaptura(){
  $('#comp').hidden=true;$('#cap').hidden=false;$('#cErr').textContent='';$('#cPinBox').hidden=true;$('#cVideo').hidden=false;$('#cShot').hidden=false;
  const e=S.perfis[S.me.id],now=new Date(),st=situacaoEntrada(e,now);$('#cFora').textContent=foraEscala(e,now)?'Você está fora do horário da escala. A batida fica registrada e vai para autorização do gestor.':'';
  const pedeJust=!!(st&&st.atraso>(+cfg().tol_entrada||15)&&!pedidoAprovado(e,now));$('#cJustBox').hidden=!pedeJust;$('#cJust').value='';
  startGeo();
  try{stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:{ideal:640}},audio:false});$('#cVideo').srcObject=stream;await $('#cVideo').play()}
  catch(err){$('#cVideo').hidden=true;$('#cShot').hidden=true;$('#cPinBox').hidden=false;$('#cErr').textContent='Câmera indisponível. Confirme a batida com o seu PIN.'}
}
async function registrar(conf){
  const btn=conf==='pin'?$('#cPinOk'):$('#cShot');
  if(temCasa()&&!geo){$('#cErr').textContent='Aguarde a localização aparecer acima antes de registrar.';return}
  if(!naCasa(geo)){$('#cErr').textContent=`Batida não aceita: você está a ${Math.round(distCasa(geo))} m da casa (limite de ${raio()} m).`;return}
  const just=$('#cJustBox').hidden?null:$('#cJust').value.trim();
  if(just!==null&&just.length<3){$('#cErr').textContent='Escreva o motivo do atraso para registrar a entrada.';$('#cJust').focus();return}
  btn.disabled=true;$('#cErr').textContent='Registrando…';
  try{
    let foto_path=null;
    if(conf==='selfie'){
      const v=$('#cVideo'),cv=document.createElement('canvas'),w=480,h=Math.round(w*(v.videoHeight||480)/(v.videoWidth||640));cv.width=w;cv.height=h;cv.getContext('2d').drawImage(v,0,0,w,h);
      const blob=await new Promise(r=>cv.toBlob(r,'image/jpeg',0.72));
      foto_path=S.me.id+'/'+Date.now()+'.jpg';
      const up=await sb.storage.from('selfies').upload(foto_path,blob,{contentType:'image/jpeg',upsert:false});
      if(up.error)throw new Error('envio da selfie: '+up.error.message);
    }else{
      const pin=$('#cPin').value;
      const{error}=await sb.auth.signInWithPassword({email:S.email,password:pin});
      if(error)throw new Error('PIN incorreto');
    }
    const e=S.perfis[S.me.id];
    const{data,error}=await sb.from('batidas').insert({lat:geo?geo.latitude:null,lng:geo?geo.longitude:null,precisao:geo?geo.accuracy:null,foto_path,confirmacao:conf,device_id:deviceId,user_agent:navigator.userAgent.slice(0,200),fora_escala:foraEscala(e,new Date()),...(just?{justificativa:just}:{})}).select().single();
    if(error)throw new Error(error.message);
    stopCap();lastPunch=Date.now();
    $('#comp').hidden=false;
    $('#compTxt').innerHTML=`<b>${esc(e.nome)}</b><br>${esc(br(sp(data.criado_em).key))} às <b>${esc(sp(data.criado_em).hms)}</b> (hora do servidor)<br>${data.lat!=null?'Com localização':'Sem localização'} · confirmada por ${conf==='pin'?'PIN':'selfie'}<br>Código do comprovante: <code>${esc(data.hash)}</code>${data.justificativa?`<br>Justificativa: ${esc(data.justificativa)}`:''}`;
    await loadAll();rMeu();
  }catch(err){$('#cErr').textContent='Não foi possível registrar: '+err.message+'. Verifique a internet e tente de novo.'}
  finally{btn.disabled=false}
}


/* ---------- abas da funcionária e histórico ---------- */
function mtGo(t){
  for(const b of document.querySelectorAll('#mNav .mt'))if(b.dataset.mt===t)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');
  for(const k of['hoje','hist','ped','docs'])$('#mt-'+k).hidden=k!==t;
  if(t==='hist')rHist();
  scrollTo(0,0);
}
function periodo(p){
  const now=new Date();let i,f=ymd(now);
  if(p==='ant'){i=ymd(new Date(now.getFullYear(),now.getMonth()-1,1));f=ymd(new Date(now.getFullYear(),now.getMonth(),0))}
  else if(p==='30')i=ymd(addD(now,-29));
  else i=ymd(new Date(now.getFullYear(),now.getMonth(),1));
  $('#hiIni').value=i;$('#hiFim').value=f;rHist();
}
function rHist(){
  const e=S.perfis[S.me.id];if(!e)return;
  let ini=$('#hiIni').value,fim=$('#hiFim').value;const hoje=ymd(new Date());
  if(!ini||!fim){periodo('mes');return}
  if(ini>fim)[ini,fim]=[fim,ini];
  const ate=fim>hoje?hoje:fim,rows=[],t={trab:0,prev:0,he:0,faltas:0,atraso:0,pend:0};
  for(let d=pd(ini.slice(0,7)+'-01');ymd(d).slice(0,7)<=ate.slice(0,7);d=new Date(d.getFullYear(),d.getMonth()+1,1)){
    for(const x of calcMes(e,ymd(d).slice(0,7)).rows){
      if(x.key<ini||x.key>ate)continue;rows.push(x);
      t.trab+=x.wk||0;t.prev+=x.prev||0;
      if(x.cls==='t-he'&&x.saldo>0)t.he+=x.saldo;
      if(x.oc==='Falta')t.faltas++;
      if(x.cls==='t-bad'&&x.saldo<0)t.atraso+=-x.saldo;
      if(x.ex&&!x.au)t.pend++;
    }
  }
  $('#hiRes').innerHTML=[['Trabalhado',hm(t.trab)],['Previsto',hm(t.prev)],['Horas extras',hm(t.he),1],['Faltas',t.faltas,t.faltas],['Atrasos',hm(t.atraso)],['Aguardando autorização',t.pend]].map(([a,b,h])=>`<div class="kpi${h?' hl':''}"><b>${esc(b)}</b><span>${a}</span></div>`).join('');
  const aut=x=>x.ex?(x.au?(x.au.st==='ok'?' · autorizada':' · não autorizada'):' · aguarda o gestor'):'';
  $('#mMes').innerHTML='<thead><tr><th>Dia</th><th>Marcações</th><th class="n">Trabalhado</th><th>Situação</th></tr></thead><tbody>'+
    (rows.reverse().map(x=>`<tr class="${x.off?'off':''}"><td>${esc(br(x.key))} ${DOW[x.w]}</td><td>${esc(x.ts.join(' '))}</td><td class="n">${x.wk?hm(x.wk):''}</td><td><span class="tag ${x.cls}">${esc(x.oc+aut(x))}</span></td></tr>`).join('')||'<tr><td colspan="4" class="note">Nenhum dia no período</td></tr>')+'</tbody>';
}
/* ---------- pedidos de autorização de horas ---------- */
const TIPOH={hora_extra:'Hora extra',fora_escala:'Fora da escala'};
const hhmm=t=>String(t||'').slice(0,5);
async function loadSolH(){const{data,error}=await sb.from('solicitacoes_horas').select('*').order('id',{ascending:false});S.solH=error?[]:data}
function tagSt(q){return `<span class="tag ${q.status==='aprovada'?'t-ok':q.status==='recusada'?'t-bad':'t-he'}">${q.status==='pendente'?'aguarda o gestor':q.status}</span>`}
function rMeusPedidosH(){
  $('#qDia').min=ymd(new Date());
  $('#qList').innerHTML=(S.solH||[]).slice(0,10).map(q=>`<li>${esc(TIPOH[q.tipo])}: ${esc(br(q.data))}, ${esc(hhmm(q.ini))} às ${esc(hhmm(q.fim))}${tagSt(q)}</li>`).join('')||'<li><span>Nenhum pedido</span></li>';
}
async function pedirHoras(ev){
  ev.preventDefault();const tipo=$('#qTipo').value,data=$('#qDia').value,ini=$('#qIni').value,fim=$('#qFim').value,motivo=$('#qMot').value.trim();
  if(!data||!ini||!fim){$('#qMsg').textContent='Preencha o dia e o horário.';return}
  if(fim<=ini){$('#qMsg').textContent='O horário final precisa ser depois do inicial.';return}
  if(motivo.length<3){$('#qMsg').textContent='Escreva o motivo.';return}
  const{error}=await sb.from('solicitacoes_horas').insert({tipo,data,ini,fim,motivo});
  if(error){$('#qMsg').textContent='Não foi possível enviar: '+error.message;return}
  $('#qMsg').textContent='Pedido enviado ao gestor.';$('#qForm').reset();await loadSolH();rMeusPedidosH();
}
function rSolH(){
  const pend=(S.solH||[]).filter(q=>q.status==='pendente');
  $('#hSol').innerHTML=pend.length?'<h3>Pedidos de autorização de horas</h3><div class="scroll"><table class="stack"><thead><tr><th>Funcionária</th><th>Tipo</th><th>Dia e horário</th><th>Motivo</th><th></th></tr></thead><tbody>'+pend.map(q=>`<tr><td>${esc((S.perfis[q.user_id]||{}).nome)}</td><td>${esc(TIPOH[q.tipo])}</td><td>${esc(br(q.data))}, ${esc(hhmm(q.ini))} às ${esc(hhmm(q.fim))}</td><td>${esc(q.motivo)}</td><td><button class="pri" data-solh="${q.id}" data-st="aprovada">Aprovar</button> <button class="lnk" data-solh="${q.id}" data-st="recusada">Recusar</button></td></tr>`).join('')+'</tbody></table></div>':'';
}
async function decidirSolH(id,st){
  const q=(S.solH||[]).find(x=>x.id===+id);if(!q)return;
  const{error}=await sb.from('solicitacoes_horas').update({status:st}).eq('id',q.id);
  if(error){flash('Não foi possível decidir: '+error.message);return}
  if(st==='aprovada'){const r=await sb.from('autorizacoes').insert({user_id:q.user_id,data:q.data,status:'ok'});if(r.error)flash('Pedido aprovado, mas a autorização do dia falhou: '+r.error.message)}
  await loadSolH();await loadAll();render(true);
}
/* ---------- aviso de atraso ---------- */
let geoBg=null,geoBgWatch=null,avisoDado='';
function vigiarLocal(){
  if(geoBgWatch!=null||!navigator.geolocation||!temCasa())return;
  geoBgWatch=navigator.geolocation.watchPosition(p=>{geoBg=p.coords;checarAtraso()},()=>{},{enableHighAccuracy:true,maximumAge:60000,timeout:30000});
}
function checarAtraso(){
  const box=$('#mAviso');if(!box||!S.me||S.me.papel==='gestor'){if(box)box.hidden=true;return}
  const e=S.perfis[S.me.id];if(!e)return;
  const now=new Date(),st=situacaoEntrada(e,now),c=cfg(),av=+c.aviso_min||10,tol=+c.tol_entrada||15;
  if(!st||st.atraso<av||pedidoAprovado(e,now)){box.hidden=true;return}
  const perto=geoBg&&naCasa(geoBg);
  if(st.atraso<=tol){
    if(!perto){box.hidden=true;return}
    const resta=tol-st.atraso;
    box.textContent=`Você está na casa e ainda não registrou a entrada (escala às ${st.ini}). Você tem ${resta} min, até ${st.lim}, para entrar sem precisar justificar.`;box.hidden=false;
    const chave=ymd(now)+st.ini;
    if(avisoDado!==chave&&'Notification' in window&&Notification.permission==='granted'&&navigator.serviceWorker){avisoDado=chave;navigator.serviceWorker.ready.then(r=>r.showNotification('Ponto: registre sua entrada',{body:`Faltam ${resta} min para o fim da tolerância (${st.lim}).`,icon:'icon-v4-192.png',tag:'atraso-'+ymd(now)})).catch(()=>{})}
  }else{box.textContent=`A tolerância de entrada acabou às ${st.lim}. Ao registrar a entrada, escreva o motivo do atraso.`;box.hidden=false}
}
function botaoAvisos(){const b=$('#mNotif');if(!b)return;b.hidden=!('Notification' in window)||Notification.permission!=='default'}
function b64u(s){const p='='.repeat((4-s.length%4)%4),b=atob((s+p).replace(/-/g,'+').replace(/_/g,'/'));return Uint8Array.from(b,c=>c.charCodeAt(0))}
async function inscreverPush(){
  try{
    if(!CONF.vapid||!('serviceWorker' in navigator)||!('PushManager' in window)||!('Notification' in window)||Notification.permission!=='granted')return;
    const reg=await navigator.serviceWorker.ready;
    const sub=(await reg.pushManager.getSubscription())||await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64u(CONF.vapid)});
    const j=sub.toJSON();await sb.rpc('salvar_push',{p_endpoint:j.endpoint,p_p256dh:j.keys.p256dh,p_auth:j.keys.auth});
  }catch(e){}
}
/* ---------- pedidos de férias ---------- */
async function loadSol(){const{data,error}=await sb.from('solicitacoes_ferias').select('*').order('id',{ascending:false});S.sol=error?[]:data}
async function decidirSol(id,st){
  const s=(S.sol||[]).find(x=>x.id===+id);if(!s)return;
  if(st==='aprovada'&&s.menos90){const m=await pedirMotivo((S.perfis[s.user_id]||{}).nome,'férias a partir de '+br(s.ini),'pedido com menos de 90 dias. Informe o motivo para autorizar a exceção');if(!m)return;s._mot=m}
  const{error}=await sb.from('solicitacoes_ferias').update({status:st}).eq('id',s.id);
  if(error){flash('Não foi possível decidir: '+error.message);return}
  if(st==='aprovada'){const e=JSON.parse(JSON.stringify(S.emps[s.user_id]));e.ferias=e.ferias||[];e.ferias.push(Object.assign({ini:s.ini,dias:s.dias,abono:s.abono,pedido:s.id,marcado_em:new Date().toISOString()},s.menos90?{excecao:{motivo:s._mot,por:S.me.nome,em:new Date().toISOString()}}:{}));await saveEmp(s.user_id,e)}
  await loadSol();render(true);
}
function rMinhasFerias(){
  const lim=ymd(addD(new Date(),90));$('#pIni').min=ymd(addD(new Date(),1));
  $('#pRegra').textContent='Regra da casa: peça com pelo menos 90 dias de antecedência (início a partir de '+br(lim)+'). Pedidos com menos que isso vão como exceção e só valem se o gestor autorizar.';
  $('#pList').innerHTML=(S.sol||[]).map(s=>`<li>${esc(br(s.ini))}, ${s.dias} dias${s.abono?' + abono':''}<span class="tag ${s.status==='aprovada'?'t-ok':s.status==='recusada'?'t-bad':'t-he'}">${s.status==='pendente'?(s.menos90?'aguarda autorização (exceção)':'aguarda o gestor'):s.status}</span></li>`).join('')||'<li><span>Nenhum pedido</span></li>';
  const e=S.perfis[S.me.id];$('#pProg').textContent=(e.ferias||[]).filter(f=>f.ini&&f.ini>=ymd(new Date())).map(f=>br(f.ini)+' ('+f.dias+' dias)').join(', ')||'nenhuma';
}
async function pedirFerias(ev){
  ev.preventDefault();const ini=$('#pIni').value,dias=+$('#pDias').value,abono=$('#pAbono').checked;
  if(!ini){$('#pMsg').textContent='Escolha a data de início.';return}
  const{error}=await sb.from('solicitacoes_ferias').insert({ini,dias,abono});
  if(error){$('#pMsg').textContent='Não foi possível enviar: '+error.message;return}
  $('#pMsg').textContent=ini<ymd(addD(new Date(),90))?'Pedido enviado como exceção: só vale se o gestor autorizar.':'Pedido enviado ao gestor.';
  $('#pForm').reset();await loadSol();rMinhasFerias();
}
/* ---------- documentos ---------- */
const DOCS=[
 ['Admissão','ctps','CTPS digital (PDF ou print do app)',1],['Admissão','contrato','Contrato de trabalho assinado',1],
 ['Admissão','aditivo5x2','Aditivo: escala 5x2 e acordo de compensação',1],['Admissão','s2200','Recibo de admissão no eSocial',1],
 ['Admissão','rgcpf','Documento de identidade e CPF',1],['Admissão','residencia','Comprovante de residência',0],
 ['Admissão','vt','Opção pelo vale-transporte',1],['Admissão','aso','Atestado de saúde admissional',0],
 ['Mensal','recibo','Recibo de salário assinado',1],['Mensal','espelho','Espelho de ponto assinado',1],['Mensal','dae','DAE e comprovante de pagamento',1],
 ['Eventos','ferias','Aviso e recibo de férias',0],['Eventos','decimo','Recibo de 13º salário',0],['Eventos','atestado','Atestado médico',0],['Eventos','advertencia','Advertência ou ocorrência',0],['Eventos','outro','Outro documento',0]];
const DOCN=Object.fromEntries(DOCS.map(d=>[d[1],d[2]]));
async function loadDocs(){const{data,error}=await sb.from('documentos').select('*').order('id',{ascending:false});S.docs=error?[]:data;if(error)flash('Documentos: '+error.message)}
function docRows(ds){return ds.map(d=>`<tr><td>${esc(DOCN[d.tipo]||d.tipo)}</td><td>${esc(d.competencia||'')}</td><td>${esc(d.nome_arquivo)}</td><td>${esc(dtBR(d.criado_em))}</td><td><button class="lnk" data-doc="${esc(d.path)}">Abrir</button></td></tr>`).join('')}
function rDocs(list){
  empOpts('#dEmp',list);const e=S.emps[$('#dEmp').value];if(!e){$('#dList').innerHTML='';return}
  if(!$('#dTipo').options.length)$('#dTipo').innerHTML=DOCS.map(d=>`<option value="${d[1]}">${esc(d[0]+': '+d[2])}</option>`).join('');
  const ds=(S.docs||[]).filter(d=>d.user_id===e.id),ym=sp(new Date().toISOString()).key.slice(0,7);
  const prev=(()=>{const[y,m]=ym.split('-').map(Number);const d=new Date(y,m-2,1);return d.getFullYear()+'-'+pad(d.getMonth()+1)})();
  $('#dCheck').innerHTML=['Admissão','Mensal'].map(g=>`<div class="card"><h3>${g==='Mensal'?'Mensais de '+br(prev+'-01').slice(3):g}</h3><ul class="marks">${DOCS.filter(d=>d[0]===g).map(d=>{
    const ok=ds.some(x=>x.tipo===d[1]&&(g!=='Mensal'||x.competencia===prev));
    return `<li>${esc(d[2])}<span class="tag ${ok?'t-ok':d[3]?'t-bad':'t-he'}">${ok?'Arquivado':d[3]?'Falta':'Recomendado'}</span></li>`}).join('')}</ul></div>`).join('');
  $('#dList').innerHTML='<thead><tr><th>Documento</th><th>Competência</th><th>Arquivo</th><th>Enviado em</th><th></th></tr></thead><tbody>'+(docRows(ds)||'<tr><td colspan="5" class="note">Nenhum documento ainda</td></tr>')+'</tbody>';
}
let docArq=null;
function escolherDoc(inp){const f=inp.files[0];if(!f)return;docArq=f;$('#dEsc').textContent='Escolhido: '+(inp.id==='dCam'?'foto da câmera':f.name)+' ('+(f.size/1e6).toFixed(1)+' MB)';$('#dMsg').textContent=''}
async function enviarDoc(ev){
  ev.preventDefault();const e=S.emps[$('#dEmp').value],f=docArq;
  if(!e||!f){$('#dMsg').textContent='Escolha a funcionária e o arquivo.';return}
  if(f.size>15e6){$('#dMsg').textContent='Arquivo acima de 15 MB.';return}
  $('#dSend').disabled=true;$('#dMsg').textContent='Enviando…';
  const tipo=$('#dTipo').value,comp=$('#dComp').value||null,ext=(f.name.split('.').pop()||'pdf').toLowerCase().replace(/[^a-z0-9]/g,'');
  const path=`${e.id}/${tipo}-${comp||sp(new Date().toISOString()).key}-${Date.now()}.${ext}`;
  const up=await sb.storage.from('documentos').upload(path,f,{contentType:f.type||'application/pdf',upsert:false});
  if(up.error){$('#dMsg').textContent='Erro no envio: '+up.error.message;$('#dSend').disabled=false;return}
  const{error}=await sb.from('documentos').insert({user_id:e.id,tipo,competencia:comp,nome_arquivo:f.name.slice(0,120),path});
  $('#dSend').disabled=false;
  if(error){$('#dMsg').textContent='Erro ao registrar: '+error.message;return}
  $('#dMsg').textContent='Arquivado.';$('#dForm').reset();docArq=null;$('#dEsc').textContent='Nenhum arquivo escolhido';await loadDocs();rDocs(emps());
}
async function abrirDoc(path){
  const{data,error}=await sb.storage.from('documentos').createSignedUrl(path,300);
  if(error){flash('Não foi possível abrir: '+error.message);return}
  const a=document.createElement('a');a.href=data.signedUrl;a.target='_blank';a.rel='noopener';document.body.appendChild(a);a.click();a.remove();
}
/* ---------- sessão ---------- */
let loginSel=null,gestorMode=false;
async function telaLogin(){
  $('#vLogin').hidden=false;$('#lErr').textContent='';$('#lPin').value='';
  const{data,error}=await sb.rpc('lista_login',{did:deviceId});
  if(error){$('#lErr').textContent='Sem conexão com o servidor. Verifique a internet.';return}
  let lst=data||[];const meu=lst.find(x=>x.deste_aparelho);
  if(meu)lst=[meu];
  $('#lTit').textContent=meu?'Bem-vinda':'Quem é você?';
  $('#lHelp').textContent=meu?'Este celular está ligado ao seu nome. Para trocar, fale com o gestor.':'No primeiro uso, toque no seu nome. Depois disso, este celular fica só com o seu nome.';
  $('#lNames').innerHTML=lst.map(x=>`<button type="button" data-login="${esc(x.login)}" aria-pressed="${loginSel===x.login}" ${x.ocupado&&!x.deste_aparelho?'disabled title="Já ligado a outro celular"':''}>${esc(x.nome)}${x.ocupado&&!x.deste_aparelho?' (em outro celular)':''}</button>`).join('');
  if(meu&&!gestorMode){loginSel=meu.login;selNome()}
}
function selNome(){for(const b of document.querySelectorAll('#lNames button'))b.setAttribute('aria-pressed',b.dataset.login===loginSel);$('#lPinBox').hidden=false;$('#lBtn').hidden=false;$('#lPinLbl').textContent='Seu PIN';$('#lPin').inputMode='numeric';$('#lPin').placeholder='6 dígitos';$('#lPin').focus()}
async function entrar(ev){
  ev.preventDefault();$('#lErr').textContent='';
  const pin=$('#lPin').value;let email;
  if(gestorMode)email=$('#lUser').value.trim().toLowerCase();else if(loginSel)email=loginSel+'@'+DOM;
  if(!email||!pin){$('#lErr').textContent=gestorMode?'Preencha e-mail e senha.':'Toque no seu nome e digite o PIN.';return}
  $('#lBtn').disabled=true;
  const{data:si,error}=await sb.auth.signInWithPassword({email,password:pin});
  $('#lBtn').disabled=false;
  if(error){$('#lErr').textContent='PIN ou senha incorreta.';return}
  if(!gestorMode){
    const{data:v}=await sb.rpc('vincular_dispositivo',{did:deviceId});
    if(v==='outro'){await sb.auth.signOut();$('#lErr').textContent='Este nome já está ligado a outro celular. Peça ao gestor para liberar.';return}
  }
  await iniciar();
}
async function iniciar(){
  const{data:{session}}=await sb.auth.getSession();
  for(const id of['#vLogin','#vMeu','#gestor'])$(id).hidden=true;
  if(!session){await telaLogin();return}
  S.email=session.user.email;
  const{data:me}=await sb.from('perfis').select('*').eq('id',session.user.id).maybeSingle();
  if(!me){$('#vLogin').hidden=false;$('#lErr').textContent='Login sem cadastro de perfil. Fale com o gestor.';await sb.auth.signOut();return}
  S.me=perfilJS(me);$('#who').textContent=S.me.nome;$('#sair').hidden=false;
  await loadAll();await loadDocs();await loadSol();await loadSolH();
  if(S.me.papel==='gestor'){$('#gestor').hidden=false;route()}
  else{
    const{data:v}=await sb.rpc('vincular_dispositivo',{did:deviceId});S.vinculo=v;
    $('#vMeu').hidden=false;rMeu();rMinhasFerias();rMeusPedidosH();vigiarLocal();botaoAvisos();checarAtraso();inscreverPush();
    $('#mDocs').innerHTML='<thead><tr><th>Documento</th><th>Competência</th><th>Arquivo</th><th>Enviado em</th><th></th></tr></thead><tbody>'+(docRows(S.docs||[])||'<tr><td colspan="5" class="note">Nenhum documento</td></tr>')+'</tbody>';
  }
}

/* ---------- eventos ---------- */
$('#lForm').addEventListener('submit',entrar);
$('#lNames').addEventListener('click',ev=>{const b=ev.target.closest('[data-login]');if(!b||b.disabled)return;gestorMode=false;$('#lUserBox').hidden=true;loginSel=b.dataset.login;selNome()});
$('#lGestor').addEventListener('click',()=>{gestorMode=true;loginSel=null;$('#lUserBox').hidden=false;$('#lPinBox').hidden=false;$('#lBtn').hidden=false;$('#lPinLbl').textContent='Senha';$('#lPin').inputMode='text';$('#lPin').placeholder='Sua senha';for(const b of document.querySelectorAll('#lNames button'))b.setAttribute('aria-pressed','false');$('#lUser').focus()});
$('#sair').addEventListener('click',async()=>{try{stopCap()}catch(e){}try{await sb.auth.signOut({scope:'local'})}catch(e){}for(const k of Object.keys(localStorage))if(k.startsWith('sb-'))localStorage.removeItem(k);location.replace(location.pathname)});
$('#mPunch').addEventListener('click',abrirCaptura);
$('#cShot').addEventListener('click',()=>registrar('selfie'));
$('#cPinOk').addEventListener('click',()=>registrar('pin'));
$('#cCancel').addEventListener('click',stopCap);
$('#cUsePin').addEventListener('click',()=>{$('#cPinBox').hidden=false;$('#cPin').focus()});
document.addEventListener('click',ev=>{const b=ev.target.closest('[data-foto]');if(b)verFoto(b.dataset.foto)});
$('#fotoClose').addEventListener('click',()=>$('#fotoDlg').close());
$('#aHere').addEventListener('click',()=>{navigator.geolocation.getCurrentPosition(p=>{$('#aLat').value=p.coords.latitude.toFixed(6);$('#aLng').value=p.coords.longitude.toFixed(6);$('#aMsg').textContent='Localização preenchida: clique em Salvar ajustes.'},()=>{$('#aMsg').textContent='Não foi possível obter a localização.'},{enableHighAccuracy:true,timeout:20000})});
$('#dForm').addEventListener('submit',enviarDoc);$('#pForm').addEventListener('submit',pedirFerias);
$('#escCards').addEventListener('submit',async ev=>{if(ev.target.id!=='nuForm')return;ev.preventDefault();const{data,error}=await sb.rpc('cadastrar_perfil',{p_login:$('#nuLogin').value.trim(),p_nome:$('#nuNome').value.trim(),p_papel:$('#nuPapel').value});if(error||data!=='ok'){$('#nuMsg').textContent=error?error.message:data;return}await loadAll();render(true)});
$('#fSol').addEventListener('click',ev=>{const b=ev.target.closest('[data-sol]');if(b)decidirSol(b.dataset.sol,b.dataset.st)});$('#dEmp').addEventListener('change',()=>rDocs(emps()));
document.addEventListener('click',ev=>{const b=ev.target.closest('[data-doc]');if(b)abrirDoc(b.dataset.doc)});
addEventListener('focus',async()=>{if(S.me&&Date.now()-lastPunch>5000){await loadAll();S.me.papel==='gestor'?render(true):rMeu()}});
clock();setInterval(()=>{clock();if(S.me&&S.me.papel!=='gestor')checarAtraso()},15000);
$('#qForm').addEventListener('submit',pedirHoras);
$('#mNav').addEventListener('click',ev=>{const b=ev.target.closest('[data-mt]');if(b)mtGo(b.dataset.mt)});
$('#hiForm').addEventListener('change',rHist);
$('#hiForm').addEventListener('click',ev=>{const b=ev.target.closest('[data-per]');if(b)periodo(b.dataset.per)});
$('#hSol').addEventListener('click',ev=>{const b=ev.target.closest('[data-solh]');if(b)decidirSolH(b.dataset.solh,b.dataset.st)});
$('#mNotif').addEventListener('click',async()=>{try{await Notification.requestPermission()}catch(e){}botaoAvisos();inscreverPush()});
let instEv=null;addEventListener('beforeinstallprompt',e=>{e.preventDefault();instEv=e;$('#lInstall').hidden=false});
$('#lInstall').addEventListener('click',async()=>{if(!instEv)return;instEv.prompt();await instEv.userChoice;instEv=null;$('#lInstall').hidden=true});
addEventListener('appinstalled',()=>{$('#lInstall').hidden=true});
for(const id of['#dFile','#dCam'])$(id).addEventListener('change',ev=>escolherDoc(ev.target));
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
iniciar();

}
