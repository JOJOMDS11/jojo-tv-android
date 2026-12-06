'use strict';
(() => {
 const $ = id => document.getElementById(id);
 const state = { knownChallenges:new Set(), challengesInitialized:false, logged:false, page:'home', currentJob:null, lastVersion:null, lastActive:null, polling:false, activeStatus:'', challenges:[], companion:false };
 const fmt = n => new Intl.NumberFormat('pt-BR').format(Number(n)||0);
 const csrf = () => document.cookie.split('; ').find(x=>x.startsWith('dt_csrf='))?.split('=')[1] || '';
 const uuid = () => crypto.randomUUID();
 const el = (tag,cls,text) => {const node=document.createElement(tag);if(cls)node.className=cls;if(text!==undefined)node.textContent=String(text);return node;};
 function toast(text){$('toast').textContent=text;$('toast').classList.add('visible');clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('toast').classList.remove('visible'),4000);}
 async function api(path,body){
  const options={credentials:'same-origin',headers:{Accept:'application/json'}};
  if(body!==undefined){options.method='POST';options.headers['Content-Type']='application/json';options.headers['X-DreamTeam-CSRF']=csrf();options.headers['Idempotency-Key']=uuid();options.body=JSON.stringify(body);}
  const r=await fetch('/api/web'+path,options);
  let result;try{result=await r.json();}catch{throw Error('Servidor indisponível.');}
  if(!r.ok)throw Error(result.error||`Erro ${r.status}`);return result;
 }
 let actionBusy=false;
 async function act(path,body){if(actionBusy){toast('Aguardando a ação anterior ser enviada.');return;}actionBusy=true;try{const job=await api(path,body);if(job.id){state.currentJob=job.id;state.lastVersion=null;await loadJob();}return job;}catch(e){toast(e.message);return null;}finally{actionBusy=false;}}
 function page(name){state.page=name;document.querySelectorAll('.page').forEach(s=>s.classList.toggle('hidden',s.dataset.section!==name));document.querySelectorAll('.nav-item').forEach(s=>s.classList.toggle('active',s.dataset.page===name));$('crumb-current').textContent=name.toUpperCase();if(name==='desafiar')loadChallenges();if(name==='historico')loadHistory();}
 function showLogin(help){state.logged=false;$('auth-screen').classList.remove('hidden');$('logged-in').classList.add('hidden');$('balance').textContent='—';$('user-top').textContent='Não conectado';$('status-label').textContent='Login necessário';if(help)$('auth-help').textContent=help;}
 function renderAccount(data){
  if(!state.logged){state.logged=true;$('auth-screen').classList.add('hidden');$('logged-in').classList.remove('hidden');}
  $('status-label').textContent='Mainbot conectado';$('user-top').textContent=data.user.username;
  $('balance').textContent=fmt(data.pc);$('home-balance').textContent=fmt(data.pc);
  $('home-floor').textContent=data.tower?.floor ? data.tower.floor+'/50' : '—';
  $('home-lives').textContent=data.tower ? String(data.tower.lives) : '—';
  $('tower-floor').textContent=data.tower ? `Andar ${data.tower.floor}/50` : 'Torre não iniciada';
  $('tower-asc').textContent='Ascensão '+(data.tower?.ascension ?? 0);
  $('tower-lives').textContent=data.tower ? '❤️'.repeat(Math.max(0,Math.min(5,data.tower.lives)))+'🖤'.repeat(Math.max(0,5-data.tower.lives)) : '♡ ♡ ♡ ♡ ♡';
  const asc = $('asc-choice');asc.querySelectorAll('option').forEach(op=>{op.disabled=Number(op.value)>Number(data.tower?.ascension||0);});
  const holder=$('lineup');holder.replaceChildren();
  if(!data.team){holder.append(el('p','hint','Você ainda não tem um time. Crie e escale seu elenco no Discord para começar.'));return;}
  holder.append(el('p','hint',`${data.team.name} · ${data.team.wins} vitórias · ${data.team.losses} derrotas`));
  const cards=el('div','lineup-grid');(data.team.cards||[]).forEach(c=>{const item=el('div','player-card');
   item.append(el('small',null,c?.position||'—'),el('strong',null,c?.name||'Vazio'),el('span',null,c?`${c.rarity||'Carta'} · ${c.overall} OVR`:'Não escalado'));cards.append(item);
  });holder.append(cards);
 }
 function showView(view,kind){
  const host=$('live-content'),msg=el('div','live-message');
  if(kind==='extra') msg.append(el('span','badge','NOTIFICAÇÃO / EVENTO'));
  if(view.content)msg.append(el('p','embed-description',view.content));
  (view.embeds||[]).forEach(e=>{
   if(e.title) msg.append(el('h3',null,e.title));
   if(e.description)msg.append(el('p','embed-description',e.description));
   (e.fields||[]).forEach(f=>{const row=el('div','embed-field');row.append(el('strong',null,f.name),el('p',null,f.value));msg.append(row);});
   if(e.footer)msg.append(el('p','small-note',e.footer));
  });
  (view.components||[]).forEach(c=>{
   const choices=el('div','option-group');
   if(c.kind==='button'){
    const b=el('button','secondary-btn',c.label);b.addEventListener('click',()=>submitAction(c.token,b));choices.append(b);
   } else if(c.kind==='select'){
    (c.options||[]).forEach(op=>{
      const b=el('button','secondary-btn',op.label);b.title=op.description||'';
      b.addEventListener('click',()=>submitAction(op.token,b));choices.append(b);
    });
   } else if(c.kind==='multiselect'){
    const form=el('div','multi-choice');form.append(el('p','hint','Selecione as opções desejadas (Ctrl/Cmd ou toque para seleção múltipla).'));
    const multi=el('select');multi.multiple=true;multi.size=Math.min(6,Math.max(2,c.options.length));
    c.options.forEach(op=>{const choice=el('option',null,op.label);choice.value=op.value;choice.title=op.description||'';multi.append(choice);});
    const confirm=el('button','secondary-btn','Confirmar seleção');confirm.addEventListener('click',()=>{
      const selected=Array.from(multi.selectedOptions,x=>x.value);
      if(!selected.length)return toast('Selecione ao menos uma opção.');
      submitAction(c.token,confirm,false,selected);
    });form.append(multi,confirm);choices.append(form);
   }msg.append(choices);
  });
  host.append(msg);
 }
 function renderJob(data){
  const version=data.view?.version ?? 'archived';if(state.lastVersion===version&&state.lastActive===data.id)return;
  state.lastVersion=version;state.lastActive=data.id;state.activeStatus=data.status;
  $('live-status').textContent=data.status==='running'?'🔴 Processando…':data.status==='done'?'✓ Concluído':data.status==='failed'?'Falha':'Interrompido';
  const host=$('live-content');host.replaceChildren();
  if(data.view?.main)showView(data.view.main,'main');
  (data.view?.extras||[]).forEach(v=>showView(v,'extra'));
  if(!data.view?.main&&!data.view?.extras?.length)host.append(el('p','hint','Solicitação enviada. Aguardando resposta do Mainbot…'));
  if(data.status==='done' && state.previousJobStatus==='running'){notify('DreamTeam','A ação foi concluída. Confira o resultado no painel.');loadAccount();}
  state.previousJobStatus=data.status;
 }
 async function loadJob(){if(!state.currentJob||!state.logged)return;try{const data=await api('/jobs/'+state.currentJob);renderJob(data);}catch(e){if(!state.polling)toast(e.message);}}
 async function loadAccount(){try{renderAccount(await api('/me'));}catch(e){if(e.message.includes('login')||e.message.includes('Sessão')||e.message.includes('Faça'))showLogin();else toast(e.message);}}
 async function loadChallenges(){if(!state.logged)return;try{
  const rows=await api('/challenges');const host=$('challenge-list');host.replaceChildren();if(!rows.length){host.append(el('p','hint','Nenhum desafio aguardando sua resposta.'));state.challengesInitialized=true;return;}
  rows.forEach(r=>{if(!state.knownChallenges.has(r.challenge_id)){if(state.challengesInitialized)notify('⚔️ Novo desafio DreamTeam', `${r.challenger_name} te desafiou!`);state.knownChallenges.add(r.challenge_id);}
   const card=el('div','challenge-card');card.append(el('strong',null,`⚔️ ${r.challenger_name} te desafiou!`));const commands=el('div','button-group');
   const a=el('button','main-btn','✓ Aceitar');a.disabled=!r.accept;a.onclick=()=>submitAction(r.accept,a,true);
   const d=el('button','secondary-btn','✕ Recusar');d.disabled=!r.decline;d.onclick=()=>submitAction(r.decline,d,true);
   commands.append(a,d);card.append(commands);host.append(card);
  });
  state.challengesInitialized=true;
 }catch(e){$('challenge-list').textContent='Convites indisponíveis. '+e.message;}}
 async function loadHistory(){if(!state.logged)return;try{
  const rows=await api('/jobs'),holder=$('history-list');holder.replaceChildren();if(!rows.length)holder.append(el('p','hint','Sem atividades no site ainda.'));
  rows.forEach(r=>{const line=el('div','history-row');const left=el('div');left.append(el('strong',null,r.kind),el('small',null,' · '+new Date(r.created_at).toLocaleString('pt-BR')));const b=el('button',null,'Ver resultado');b.onclick=()=>{state.currentJob=r.id;state.lastVersion=null;page('home');loadJob();};line.append(left,b);holder.append(line);});
 }catch(e){toast(e.message);}}
 async function submitAction(token,button,reloadChallenges=false,selected=null){if(!token)return;button.disabled=true;try{await act('/action',selected?{token,selected}:{token});if(reloadChallenges)setTimeout(loadChallenges,700);}finally{button.disabled=false;}}
 function notify(title,body){if(document.hidden && 'Notification' in window && Notification.permission==='granted')new Notification(title,{body,tag:'dreamteam-event'});}
 async function poll(){if(state.polling)return;state.polling=true;try{if(state.logged){await loadJob();await loadChallenges();}}finally{state.polling=false;setTimeout(poll,document.hidden?15000:state.activeStatus==='running'?2500:10000);}}
 async function init(){
  state.companion=new URLSearchParams(location.search).has('companion')||window.innerWidth<380;
  document.body.classList.toggle('companion',state.companion);
  document.querySelectorAll('[data-page]').forEach(b=>b.addEventListener('click',()=>page(b.dataset.page)));
  document.querySelectorAll('[data-open]').forEach(b=>b.addEventListener('click',()=>page(b.dataset.open)));
  $('play-friendly').addEventListener('click',()=>act('/play',{type:'amistoso'}));
  document.querySelectorAll('[data-tower]').forEach(b=>b.addEventListener('click',async()=>{
   const subcommand=b.dataset.tower;
   if(b.dataset.confirm && !confirm(b.dataset.confirm))return;
   await act('/play',{type:'torre',subcommand});
  }));
  $('tower-reset').onclick=()=>{
   const ascensao=Number($('asc-choice').value);
   if(!confirm(`Solicitar desistência da run? Destino: Ascensão ${ascensao}, andar 1. O Mainbot ainda pedirá a confirmação final.`))return;
   act('/play',{type:'torre',subcommand:'desistir',ascensao});
  };
  $('send-challenge').onclick=async()=>{const target=$('challenge-id').value.trim();if(!/^\d{15,22}$/.test(target))return toast('Cole o ID Discord numérico do adversário.');await act('/challenge',{target});};
  $('logout').onclick=async()=>{try{await api('/logout',{});}catch{}showLogin();state.currentJob=null;state.lastVersion=null;state.knownChallenges.clear();};
  $('companion-toggle').onclick=()=>{state.companion=!state.companion;document.body.classList.toggle('companion',state.companion);history.replaceState(null,'',state.companion?'/dreamteam/?companion=1':'/dreamteam/');};
  $('notifications-toggle').onclick=async()=>{if(!('Notification' in window))return toast('Seu navegador não oferece notificações.');const p=await Notification.requestPermission();toast(p==='granted'?'Avisos ativados!':'Permissão de aviso não concedida.');};
  try{const cfg=await api('/config');if(!cfg.loginEnabled){$('login-button').classList.add('hidden');$('auth-help').textContent='Site aguardando configuração de OAuth2 no servidor.';}}catch{}
  await loadAccount();page('home');if(state.logged){try{const list=await api('/jobs');if(list[0]){state.currentJob=list[0].id;await loadJob();}}catch{}}
  poll();
  // Service worker só armazena arquivos estáticos. Nunca armazena API, perfil, partida ou saldo.
  if('serviceWorker' in navigator && location.protocol==='https:')navigator.serviceWorker.register('/dreamteam/sw.js',{scope:'/dreamteam/'}).catch(()=>{});
 }
 init();
})();
