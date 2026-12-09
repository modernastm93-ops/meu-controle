const DB="meu-controle-db", DB_VERSION=4, STORE="items";
const CATS={
 expense:["Moradia","Energia","Água","Internet","Supermercado","Alimentação","Transporte","Combustível","Saúde","Farmácia","Bebê / criança","Cuidados pessoais","Educação","Lazer","Roupas","Assinaturas","Cartão / parcelas","Outros"],
 income:["Salário","Renda extra","Vendas","Investimentos","Reembolso","Outros"]
};
const ICONS={"Supermercado":"🛒","Alimentação":"☕","Combustível":"⛽","Bebê / criança":"♡","Energia":"ϟ","Farmácia":"✚","Salário":"＋","Internet":"⌁","Moradia":"⌂","Outros":"•"};
const $=id=>document.getElementById(id);
const money=n=>Number(n||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
const today=()=>{
 const d=new Date();
 return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");
};
const thisMonth=()=>today().slice(0,7);
let db,dbOpening=null,items=[],recurrings=[],budgets=[],goals=[],purchases=[],customCategories={expense:[],income:[]},favorites=[],monthlyClosures=[],month=thisMonth(),installPrompt=null,firstAccess=false,purchaseDraftItems=[],purchaseOcrRaw="",purchaseScanSource="manual",tesseractLoading=null;

function openDB(){
 return new Promise((resolve,reject)=>{
  let settled=false;
  const req=indexedDB.open(DB,DB_VERSION);
  req.onupgradeneeded=()=>{
   const d=req.result;
   if(!d.objectStoreNames.contains("items"))d.createObjectStore("items",{keyPath:"id",autoIncrement:true});
   if(!d.objectStoreNames.contains("recurring"))d.createObjectStore("recurring",{keyPath:"id",autoIncrement:true});
   if(!d.objectStoreNames.contains("budgets"))d.createObjectStore("budgets",{keyPath:"id"});
   if(!d.objectStoreNames.contains("settings"))d.createObjectStore("settings",{keyPath:"key"});
   if(!d.objectStoreNames.contains("goals"))d.createObjectStore("goals",{keyPath:"id",autoIncrement:true});
   if(!d.objectStoreNames.contains("purchases"))d.createObjectStore("purchases",{keyPath:"id",autoIncrement:true});
  };
  req.onblocked=()=>reject(new Error("O banco está sendo atualizado em outra aba. Feche outras abas do Meu Controle e tente novamente."));
  req.onsuccess=()=>{
   settled=true;
   const connection=req.result;
   connection.onversionchange=()=>{
    if(db===connection)db=null;
    try{connection.close()}catch{}
   };
   connection.onclose=()=>{if(db===connection)db=null};
   resolve(connection);
  };
  req.onerror=()=>{if(!settled)reject(req.error||new Error("Não foi possível abrir o banco local."))};
 });
}
async function ensureDB(){
 if(db)return db;
 if(!dbOpening){
  dbOpening=openDB().then(connection=>{
   db=connection;
   return connection;
  }).finally(()=>{dbOpening=null});
 }
 return dbOpening;
}
function isClosingConnectionError(error){
 return error?.name==="InvalidStateError"||/database connection is closing|connection is closing|database is closing/i.test(error?.message||"");
}
async function withDBTransaction(stores,mode,work){
 let lastError;
 for(let attempt=0;attempt<2;attempt++){
  const connection=await ensureDB();
  try{
   const tx=connection.transaction(stores,mode);
   try{return await work(tx)}
   catch(error){
    lastError=error;
    if(attempt===0&&isClosingConnectionError(error)){
     if(db===connection)db=null;
     try{connection.close()}catch{}
     continue;
    }
    throw error;
   }
  }catch(error){
   lastError=error;
   if(attempt===0&&isClosingConnectionError(error)){
    if(db===connection)db=null;
    try{connection.close()}catch{}
    continue;
   }
   throw error;
  }
 }
 throw lastError||new Error("Não foi possível acessar o banco local.");
}
function getAll(store){
 return withDBTransaction(store,"readonly",tx=>new Promise((resolve,reject)=>{
  const request=tx.objectStore(store).getAll();
  request.onsuccess=()=>resolve(request.result);
  request.onerror=()=>reject(request.error||new Error("Falha ao consultar os dados."));
  tx.onabort=()=>reject(tx.error||new Error("A consulta ao banco foi interrompida."));
 }));
}
function putRecord(store,value){
 return withDBTransaction(store,"readwrite",tx=>new Promise((resolve,reject)=>{
  let result;
  tx.oncomplete=()=>resolve(result);
  tx.onabort=()=>reject(tx.error||new Error("Falha ao salvar os dados."));
  const request=tx.objectStore(store).put(value);
  request.onsuccess=()=>{result=request.result};
  request.onerror=()=>reject(request.error||new Error("Falha ao salvar os dados."));
 }));
}
function deleteRecord(store,id){
 return withDBTransaction(store,"readwrite",tx=>new Promise((resolve,reject)=>{
  tx.oncomplete=()=>resolve();
  tx.onabort=()=>reject(tx.error||new Error("Falha ao excluir o registro."));
  const request=tx.objectStore(store).delete(store==="items"||store==="recurring"||store==="goals"?Number(id):id);
  request.onerror=()=>reject(request.error||new Error("Falha ao excluir o registro."));
 }));
}
function getSetting(key){
 return withDBTransaction("settings","readonly",tx=>new Promise((resolve,reject)=>{
  const request=tx.objectStore("settings").get(key);
  request.onsuccess=()=>resolve(request.result?.value);
  request.onerror=()=>reject(request.error||new Error("Falha ao consultar as configurações."));
  tx.onabort=()=>reject(tx.error||new Error("A consulta às configurações foi interrompida."));
 }));
}
async function refreshData(){items=await getAll("items");recurrings=await getAll("recurring");budgets=await getAll("budgets");goals=await getAll("goals");purchases=await getAll("purchases");customCategories=(await getSetting("customCategories"))||{expense:[],income:[]};favorites=(await getSetting("favorites"))||[];monthlyClosures=(await getSetting("monthlyClosures"))||[]}
function safe(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
function dateFmt(d){if(!d)return "Sem data";return new Date(d+"T12:00:00").toLocaleDateString("pt-BR")}
function monthItems(mm=month){return items.filter(x=>x.date&&x.date.slice(0,7)===mm)}
function totals(xs){
 const ex=xs.filter(x=>x.kind==="expense"),inc=xs.filter(x=>x.kind==="income");
 return {expenses:ex.reduce((a,x)=>a+Number(x.amount),0),income:inc.reduce((a,x)=>a+Number(x.amount),0),fixed:ex.filter(x=>x.classification==="fixed").reduce((a,x)=>a+Number(x.amount),0),variable:ex.filter(x=>x.classification!=="fixed").reduce((a,x)=>a+Number(x.amount),0)};
}
function previousMonth(mm){
 const parts=mm.split("-").map(Number),d=new Date(parts[0],parts[1]-2,1);
 return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0");
}
function buildDate(mm,day){return mm+"-"+String(Math.min(Math.max(Number(day)||1,1),28)).padStart(2,"0")}

async function materializeRecurring(mm){
 let changed=false;
 for(const r of recurrings){
  if(!r.active||mm<r.startMonth)continue;
  const exists=items.some(x=>Number(x.recurringId)===Number(r.id)&&x.date?.slice(0,7)===mm);
  if(exists)continue;
  const due=buildDate(mm,r.dueDay);
  await putRecord("items",{kind:"expense",description:r.description,amount:Number(r.amount),date:due,dueDate:due,status:"pending",category:r.category,classification:r.classification||"fixed",payment:r.payment||"Boleto",note:"Gerado automaticamente pela recorrência.",recurringId:r.id,createdAt:new Date().toISOString()});
  changed=true;
 }
 if(changed)items=await getAll("items");
}
function toast(msg){
 const el=$("toast");el.textContent=msg;el.classList.add("show");
 clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.classList.remove("show"),2500);
}
function allCategories(kind){
 return [...new Set([...(CATS[kind]||[]),...(customCategories[kind]||[])])].sort((a,b)=>a.localeCompare(b,"pt-BR"));
}
function setOptions(selectId,values,selected){
 const el=$(selectId);el.innerHTML=values.map(v=>'<option value="'+safe(v)+'">'+safe(v)+'</option>').join("");
 if(selected&&values.includes(selected))el.value=selected;
}
function setupCategories(kind,selected){
 setOptions("category",allCategories(kind),selected);$("expenseFields").hidden=kind!=="expense";
}
function renderTransactions(xs,target){
 const el=$(target);
 if(!xs.length){el.innerHTML='<p class="muted">Nenhum lançamento encontrado.</p>';return}
 el.innerHTML=xs.map(x=>{
  const isPending=x.kind==="expense"&&x.status==="pending";
  const status=isPending?'<span class="status pending">Pendente</span>':(x.kind==="expense"?'<span class="status paid">Pago</span>':'');
  const payBtn=isPending?'<button class="mini-action" data-paid="'+x.id+'">Marcar pago</button>':"";
  const isFavorite=favorites.some(f=>Number(f.sourceId)===Number(x.id));
  return '<div class="tx"><div class="tx-main"><div class="ico">'+(ICONS[x.category]||"•")+'</div><div class="txinfo"><b>'+safe(x.description)+'</b><small>'+safe(x.category)+' · '+dateFmt(x.date)+' · '+(x.kind==="income"?"Receita":x.classification==="fixed"?"Fixo":"Variável")+'</small>'+status+'</div><span class="value '+x.kind+'">'+(x.kind==="income"?"+":"−")+" "+money(x.amount)+'</span></div><div class="tx-actions">'+payBtn+'<button class="icon-action" data-edit="'+x.id+'" title="Editar lançamento" aria-label="Editar lançamento">✎</button><button class="icon-action favorite-toggle '+(isFavorite?"selected":"")+'" data-favorite-toggle="'+x.id+'" title="'+(isFavorite?"Remover dos favoritos":"Salvar nos favoritos")+'" aria-label="Favoritar lançamento">'+(isFavorite?"★":"☆")+'</button><button class="icon-action delete-action" data-del="'+x.id+'" title="Excluir lançamento" aria-label="Excluir lançamento">×</button></div></div>';
 }).join("");
}
function renderFavorites(){
 const el=$("favoritesList");
 if(!favorites.length){el.innerHTML='<p class="muted">Marque a estrela de um lançamento para salvá-lo aqui e registrar compras frequentes com poucos toques.</p>';return}
 el.innerHTML=favorites.map(f=>'<div class="favorite-row"><div class="favorite-symbol">★</div><div class="favorite-info"><b>'+safe(f.description)+'</b><small>'+safe(f.category)+' · '+money(f.amount)+'</small></div><button class="mini-action" data-use-favorite="'+safe(f.id)+'">Usar</button><button class="icon-action delete-action" data-remove-favorite="'+safe(f.id)+'" aria-label="Remover favorito">×</button></div>').join("");
}
function renderCustomCategories(){
 const el=$("customCategoryList");
 const all=[...customCategories.expense.map(name=>({name,kind:"expense",label:"Despesa"})),...customCategories.income.map(name=>({name,kind:"income",label:"Receita"}))];
 if(!all.length){el.innerHTML='<p class="muted">Nenhuma categoria personalizada. Adicione categorias como Pets, Academia ou Freelance.</p>';return}
 el.innerHTML=all.sort((a,b)=>a.name.localeCompare(b.name,"pt-BR")).map(c=>'<div class="custom-category-row"><div><b>'+safe(c.name)+'</b><small>'+c.label+'</small></div><button class="tiny-link danger" data-category-delete="'+safe(c.name)+'" data-category-kind="'+c.kind+'">Excluir</button></div>').join("");
}
function renderTransactions(xs,target){
 const el=$(target);
 if(!xs.length){el.innerHTML='<p class="muted">Nenhum lançamento encontrado.</p>';return}
 el.innerHTML=xs.map(x=>{
  const isPending=x.kind==="expense"&&x.status==="pending";
  const status=isPending?'<span class="status pending">Pendente</span>':(x.kind==="expense"?'<span class="status paid">Pago</span>':'');
  const payBtn=isPending?'<button class="mini-action" data-paid="'+x.id+'">Marcar pago</button>':"";
  return '<div class="tx"><div class="ico">'+(ICONS[x.category]||"•")+'</div><div class="txinfo"><b>'+safe(x.description)+'</b><small>'+safe(x.category)+' · '+dateFmt(x.date)+' · '+(x.kind==="income"?"Receita":x.classification==="fixed"?"Fixo":"Variável")+'</small>'+status+'</div><span class="value '+x.kind+'">'+(x.kind==="income"?"+":"−")+" "+money(x.amount)+'</span>'+payBtn+'<button class="del" data-del="'+x.id+'" aria-label="Excluir">×</button></div>';
 }).join("");
}
function renderChart(xs){
 const sumsByCategory={};
 xs.filter(x=>x.kind==="expense").forEach(x=>sumsByCategory[x.category]=(sumsByCategory[x.category]||0)+Number(x.amount));
 const entries=Object.entries(sumsByCategory).sort((a,b)=>b[1]-a[1]),total=entries.reduce((a,x)=>a+x[1],0);
 $("chart").innerHTML=entries.length?entries.slice(0,7).map(([name,value])=>'<div class="barrow"><div class="barlabel"><span>'+safe(name)+'</span><span>'+money(value)+' · '+(total?(value/total*100).toFixed(0):0)+'%</span></div><div class="track"><div class="fill" style="width:'+(total?value/total*100:0)+'%"></div></div></div>').join(""):'<p class="muted">Seus gastos aparecerão aqui.</p>';
}
function renderBills(){
 const pending=items.filter(x=>x.kind==="expense"&&x.status==="pending").sort((a,b)=>(a.dueDate||a.date).localeCompare(b.dueDate||b.date));
 $("pendingCount").textContent=pending.length+(pending.length===1?" pendente":" pendentes");
 if(!pending.length){$("billsList").innerHTML='<p class="muted">Nenhuma conta pendente neste mês. Tudo em dia!</p>';return}
 $("billsList").innerHTML=pending.map(x=>{
  const due=x.dueDate||x.date,late=due<today();
  return '<div class="bill-row"><div class="bill-info"><b>'+safe(x.description)+'</b><small>'+safe(x.category)+' · Vence em '+dateFmt(due)+'</small>'+(late?'<span class="status overdue">Em atraso</span>':'<span class="status pending">A pagar</span>')+'</div><b class="bill-value">'+money(x.amount)+'</b><button class="mini-action" data-paid="'+x.id+'">Marcar paga</button></div>';
 }).join("");
}
function renderBudgets(xs){
 const current=budgets.filter(b=>b.month===month).sort((a,b)=>a.category.localeCompare(b.category));
 if(!current.length){$("budgetList").innerHTML='<p class="muted">Defina limites para acompanhar seus gastos por categoria.</p>';return}
 $("budgetList").innerHTML=current.map(b=>{
  const spent=xs.filter(x=>x.kind==="expense"&&x.category===b.category).reduce((a,x)=>a+Number(x.amount),0);
  const pct=b.amount>0?spent/b.amount*100:0,overflow=pct>100;
  return '<div class="budget-row"><div class="budget-head"><b>'+safe(b.category)+'</b><span>'+money(spent)+' / '+money(b.amount)+'</span></div><div class="track"><div class="fill '+(overflow?"over":"")+'" style="width:'+Math.min(pct,100)+'%"></div></div><div class="budget-foot"><small>'+pct.toFixed(0)+'% utilizado</small><button class="tiny-link" data-budget-edit="'+safe(b.category)+'">Editar</button><button class="tiny-link danger" data-budget-delete="'+safe(b.id)+'">Remover</button></div></div>';
 }).join("");
}
function renderRecurring(){
 if(!recurrings.length){$("recurringList").innerHTML='<p class="muted">Cadastre contas mensais para gerar lançamentos automaticamente.</p>';return}
 $("recurringList").innerHTML=recurrings.slice().sort((a,b)=>a.description.localeCompare(b.description)).map(r=>'<div class="recurring-row"><div class="bill-info"><b>'+safe(r.description)+'</b><small>'+safe(r.category)+' · Todo dia '+r.dueDay+' · '+money(r.amount)+'</small><span class="status '+(r.active?"paid":"inactive")+'">'+(r.active?"Ativa":"Pausada")+'</span></div><button class="tiny-link" data-recurring-toggle="'+r.id+'">'+(r.active?"Pausar":"Ativar")+'</button><button class="tiny-link danger" data-recurring-delete="'+r.id+'">Excluir</button></div>').join("");
}
function monthsRemaining(targetDate){
 const target=new Date(targetDate+"T12:00:00"),now=new Date();
 const diff=(target.getFullYear()-now.getFullYear())*12+(target.getMonth()-now.getMonth());
 return Math.max(1,diff+(target.getDate()>now.getDate()?1:0));
}
function renderGoals(){
 const list=$("goalsList");
 if(!goals.length){list.innerHTML='<p class="muted">Você ainda não criou metas. Experimente começar com uma reserva de emergência, uma viagem ou uma compra planejada.</p>';return}
 const ordered=goals.slice().sort((a,b)=>new Date(a.targetDate)-new Date(b.targetDate));
 list.innerHTML=ordered.map(g=>{
  const target=Number(g.targetAmount)||0,current=Number(g.currentAmount)||0,remaining=Math.max(0,target-current);
  const pct=target?Math.min(100,current/target*100):0,months=monthsRemaining(g.targetDate),monthly=remaining/months;
  const complete=remaining<=0;
  return '<div class="goal-card"><div class="goal-top"><div><b>'+safe(g.title)+'</b><small>Prazo: '+dateFmt(g.targetDate)+'</small></div><span class="goal-percent">'+pct.toFixed(0)+'%</span></div><div class="track goal-track"><div class="fill '+(complete?'goal-complete':'')+'" style="width:'+pct+'%"></div></div><div class="goal-figures"><span>Guardado <b>'+money(current)+'</b></span><span>Objetivo <b>'+money(target)+'</b></span></div><div class="goal-footer"><small>'+(complete?'Meta alcançada!': 'Faltam '+money(remaining)+' · aproximadamente '+money(monthly)+'/mês')+'</small><div><button class="mini-action" data-goal-add="'+g.id+'">Adicionar valor</button><button class="tiny-link danger" data-goal-delete="'+g.id+'">Excluir</button></div></div></div>';
 }).join("");
}
function historyMonths(){
 const found=[...new Set(items.filter(x=>x.date&&x.date.slice(0,7)<=month&&x.kind==="expense").map(x=>x.date.slice(0,7)))].sort();
 return found.slice(-3);
}
function renderSuggestions(){
 const box=$("suggestionsList"),months=historyMonths();
 if(!months.length){box.innerHTML='<p class="muted">Ainda não há despesas suficientes para analisar. Registre seus gastos para receber sugestões personalizadas.</p>';return}
 const monthlyData=months.map(mm=>{
  const rows=monthItems(mm).filter(x=>x.kind==="expense");
  const byCategory={};rows.filter(x=>x.classification!=="fixed").forEach(x=>byCategory[x.category]=(byCategory[x.category]||0)+Number(x.amount));
  return {month:mm,rows,byCategory,totals:totals(monthItems(mm))};
 });
 const cards=[];
 if(months.length<2){
  const top=monthlyData[0].byCategory;
  const best=Object.entries(top).sort((a,b)=>b[1]-a[1])[0];
  cards.push({title:"Estamos conhecendo seu perfil",body:"Por enquanto há registros de despesas em apenas "+months.length+" mês. Ainda não é possível identificar tendências com segurança."+(best?" Sua maior categoria de gasto variável registrada foi "+best[0]+" ("+money(best[1])+").":""),type:"info"});
  cards.push({title:"Continue registrando",body:"Com pelo menos dois ou três meses completos, o aplicativo poderá comparar categorias e sugerir limites e economias com uma base melhor.",type:"info"});
 }else{
  const avg={};for(const d of monthlyData)for(const [cat,val] of Object.entries(d.byCategory))avg[cat]=(avg[cat]||0)+val;
  const averages=Object.entries(avg).map(([category,total])=>({category,average:total/months.length})).sort((a,b)=>b.average-a.average);
  const top=averages[0];
  if(top&&top.average>0){
   const target=Math.round(top.average*.9*100)/100,saving=top.average-target;
   cards.push({title:"Oportunidade em "+top.category,body:"Essa categoria representa sua maior média de gastos variáveis nos últimos "+months.length+" meses: "+money(top.average)+"/mês. Um limite inicial de "+money(target)+" poderia liberar cerca de "+money(saving)+" por mês.",type:"action",button:"Criar limite sugerido",category:top.category,amount:target});
  }
  const latest=monthlyData[monthlyData.length-1],previous=monthlyData[monthlyData.length-2];
  const changes=Object.keys({...latest.byCategory,...previous.byCategory}).map(category=>({category,now:latest.byCategory[category]||0,before:previous.byCategory[category]||0})).filter(x=>x.now-x.before>=30&&x.before>0&&(x.now-x.before)/x.before>=.15).sort((a,b)=>(b.now-b.before)-(a.now-a.before));
  if(changes.length){
   const c=changes[0];cards.push({title:"Atenção ao aumento em "+c.category,body:"O gasto passou de "+money(c.before)+" para "+money(c.now)+" entre os dois meses mais recentes com registros. Rever esse aumento pode liberar até "+money(c.now-c.before)+" no próximo mês.",type:"info"});
  }
  const withIncome=months.map(mm=>({month:mm,s:totals(monthItems(mm))})).filter(x=>x.s.income>0);
  if(withIncome.length>=2){
   const avgSurplus=withIncome.reduce((a,x)=>a+(x.s.income-x.s.expenses),0)/withIncome.length;
   if(avgSurplus>0){
    const monthlySave=Math.round(avgSurplus*.2*100)/100;
    cards.push({title:"Transforme parte da sobra em uma meta",body:"Nos meses analisados com receitas registradas, sua sobra média foi "+money(avgSurplus)+". Reservar 20% disso ("+money(monthlySave)+"/mês) pode ajudar a construir uma poupança sem comprometer toda a sobra.",type:"goal",monthly:monthlySave});
   }
  }
  if(!cards.length)cards.push({title:"Mantenha o acompanhamento",body:"Ainda não apareceu uma variação forte o bastante para sugerir um corte específico. Continue registrando receitas e despesas para melhorar a análise.",type:"info"});
 }
 box.innerHTML='<p class="muted suggestion-note">Análise local dos últimos '+months.length+' mês(es) com despesas registradas. As sugestões são estimativas baseadas nos lançamentos cadastrados, não previsões.</p>'+cards.map((c,i)=>'<article class="suggestion-card"><div class="suggestion-icon">'+(c.type==="goal"?'◎':c.type==="action"?'↘':'✦')+'</div><div class="suggestion-body"><b>'+safe(c.title)+'</b><p>'+safe(c.body)+'</p>'+(c.type==="action"?'<button class="mini-action" data-suggest-budget="'+safe(c.category)+'" data-suggest-amount="'+c.amount+'">'+safe(c.button)+'</button>':c.type==="goal"?'<button class="mini-action" data-suggest-goal="'+c.monthly+'">Criar meta de economia</button>':'')+'</div></article>').join("");
}
function openGoalForm(suggestedMonthly){
 const f=$("goalForm");f.reset();f.elements.currentAmount.value="0";
 const deadline=new Date();deadline.setMonth(deadline.getMonth()+6);
 f.elements.targetDate.value=deadline.getFullYear()+"-"+String(deadline.getMonth()+1).padStart(2,"0")+"-"+String(deadline.getDate()).padStart(2,"0");
 if(suggestedMonthly){f.elements.title.value="Reserva de economia";f.elements.targetAmount.value=(Number(suggestedMonthly)*6).toFixed(2)}
 $("goalDialog").showModal();
}
async function saveGoal(e){
 e.preventDefault();const f=e.currentTarget,target=Number(f.elements.targetAmount.value),current=Number(f.elements.currentAmount.value||0),deadline=f.elements.targetDate.value;
 if(!(target>0)||current<0||!deadline){toast("Confira os valores e o prazo da meta.");return}
 if(deadline<today()){toast("Escolha um prazo a partir de hoje.");return}
 await putRecord("goals",{title:f.elements.title.value.trim(),targetAmount:target,currentAmount:current,targetDate:deadline,contributions:current>0?[{amount:current,date:today()}]:[],createdAt:new Date().toISOString()});
 goals=await getAll("goals");$("goalDialog").close();await render();toast("Meta criada!");
}
function openGoalContribution(id){
 const goal=goals.find(g=>Number(g.id)===Number(id));if(!goal)return;
 const f=$("goalContributionForm");f.reset();f.elements.goalId.value=goal.id;
 $("goalContributionName").textContent="Meta: "+goal.title;
 $("goalContributionDialog").showModal();
}
async function addGoalContribution(e){
 e.preventDefault();const f=e.currentTarget,id=Number(f.elements.goalId.value),amount=Number(f.elements.amount.value);
 const goal=goals.find(g=>Number(g.id)===id);
 if(!goal||!(amount>0)){toast("Informe um valor válido.");return}
 goal.currentAmount=Number(goal.currentAmount||0)+amount;
 goal.contributions=Array.isArray(goal.contributions)?goal.contributions:[];
 goal.contributions.push({amount,date:today()});
 await putRecord("goals",goal);goals=await getAll("goals");$("goalContributionDialog").close();await render();toast("Progresso da meta atualizado!");
}

function monthlyGoalReserve(){
 return goals.reduce((sum,g)=>{
  const remaining=Math.max(0,Number(g.targetAmount||0)-Number(g.currentAmount||0));
  return sum+(remaining>0?remaining/monthsRemaining(g.targetDate):0);
 },0);
}
function renderAvailable(monthTotals){
 const goalReserve=month===thisMonth()?monthlyGoalReserve():0;
 const available=monthTotals.income-monthTotals.expenses-goalReserve;
 $("availableAmount").textContent=money(available);
 $("availableAmount").classList.toggle("available-negative",available<=0&&monthTotals.income>0);
 if(monthTotals.income<=0){
  $("availableMessage").textContent="Cadastre suas receitas deste mês para calcular quanto ainda pode gastar.";
 }else if(available<=0){
  $("availableMessage").textContent="As despesas pagas e pendentes, junto com a reserva planejada para suas metas, superam a receita cadastrada em " + money(Math.abs(available)) + ". Revise seus gastos antes de assumir novas despesas.";
 }else{
  $("availableMessage").textContent="Este é o valor estimado que sobra depois das despesas registradas e da reserva mensal planejada para suas metas.";
 }
 $("availableBreakdown").innerHTML='<span>Receitas <b>'+money(monthTotals.income)+'</b></span><span>Despesas registradas <b>'+money(monthTotals.expenses)+'</b></span><span>Reserva mensal das metas <b>'+money(goalReserve)+'</b></span>';
}
async function toggleFavorite(itemId){
 const item=items.find(x=>Number(x.id)===Number(itemId));if(!item)return;
 const exists=favorites.some(x=>Number(x.sourceId)===Number(item.id));
 if(exists)favorites=favorites.filter(x=>Number(x.sourceId)!==Number(item.id));
 else favorites.push({id:String(item.id),sourceId:item.id,kind:item.kind,description:item.description,amount:Number(item.amount),category:item.category,classification:item.classification,payment:item.payment,note:item.note||""});
 await putRecord("settings",{key:"favorites",value:favorites});renderFavorites();renderAll();await render();toast(exists?"Favorito removido.":"Lançamento salvo nos favoritos!");
}
function useFavorite(id){
 const fav=favorites.find(x=>String(x.id)===String(id));if(!fav)return;
 openTransactionForm({...fav,id:undefined,date:today(),dueDate:"",status:"paid"});
}
async function addCustomCategory(e){
 e.preventDefault();const f=e.currentTarget,kind=f.elements.kind.value,name=f.elements.name.value.trim();
 if(!name){toast("Informe o nome da categoria.");return}
 const exists=[...CATS[kind],...(customCategories[kind]||[])].some(x=>x.toLocaleLowerCase("pt-BR")===name.toLocaleLowerCase("pt-BR"));
 if(exists){toast("Essa categoria já existe.");return}
 customCategories[kind]=[...(customCategories[kind]||[]),name];
 await putRecord("settings",{key:"customCategories",value:customCategories});
 f.reset();renderCustomCategories();toast("Categoria adicionada!");
}
async function removeCustomCategory(kind,name){
 const used=items.some(x=>x.category===name)||recurrings.some(x=>x.category===name)||budgets.some(x=>x.category===name)||favorites.some(x=>x.category===name);
 if(used){toast("Essa categoria já está em uso e não pode ser removida.");return}
 customCategories[kind]=(customCategories[kind]||[]).filter(x=>x!==name);
 await putRecord("settings",{key:"customCategories",value:customCategories});
 renderCustomCategories();toast("Categoria removida.");
}


function dateKeyPlusDays(dateKey,days){
 const d=new Date(dateKey+"T12:00:00");d.setDate(d.getDate()+days);
 return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");
}
function alertDaysUntil(dateKey){
 return Math.round((new Date(dateKey+"T12:00:00")-new Date(today()+"T12:00:00"))/86400000);
}
function alertIcon(severity){
 return severity==="critical"?"!":severity==="warning"?"△":severity==="ok"?"✓":"i";
}
function generateFinancialAlerts(){
 const alerts=[],now=today();
 const add=(severity,title,message,actionView,actionLabel)=>{
  alerts.push({id:"alert-"+alerts.length,severity,title,message,actionView:actionView||"",actionLabel:actionLabel||""});
 };
 const pending=items.filter(x=>x.kind==="expense"&&x.status==="pending");
 const overdue=pending.filter(x=>(x.dueDate||x.date)<now);
 if(overdue.length){
  const sum=overdue.reduce((a,x)=>a+Number(x.amount||0),0);
  add("critical",overdue.length+" conta(s) em atraso",
   "Você tem "+money(sum)+" em contas vencidas. Priorize os pagamentos e atualize o status assim que quitar."+(overdue.length<=3?" Contas: "+overdue.map(x=>x.description).join(", "):""),
   "bills","Ver contas a pagar");
 }
 const upcoming=pending.filter(x=>{
  const days=alertDaysUntil(x.dueDate||x.date);
  return days>=0&&days<=7;
 }).sort((a,b)=>(a.dueDate||a.date).localeCompare(b.dueDate||b.date));
 if(upcoming.length){
  const sum=upcoming.reduce((a,x)=>a+Number(x.amount||0),0);
  const todayDue=upcoming.filter(x=>(x.dueDate||x.date)===now).length;
  const intro=todayDue?todayDue+" vence(m) hoje. ":"";
  add("warning",upcoming.length+" conta(s) vencem nos próximos 7 dias",
   intro+"Ao todo, "+money(sum)+" ainda precisa ser pago. Confira as datas para evitar atrasos.",
   "bills","Conferir vencimentos");
 }
 const xs=monthItems(month),summary=totals(xs);
 if(summary.income>0&&summary.expenses>summary.income){
  add("critical","Despesas acima das receitas",
   "Neste mês, as despesas registradas superam as receitas em "+money(summary.expenses-summary.income)+". Reveja os gastos restantes e confira se todas as receitas foram cadastradas.",
   "transactions","Revisar lançamentos");
 }else if(summary.expenses>0&&summary.income===0){
  add("info","Receitas ainda não registradas",
   "Há despesas neste mês, mas nenhuma receita cadastrada. Inclua salários e outras entradas para melhorar os cálculos de saldo e disponibilidade.",
   "transactions","Cadastrar receitas");
 }
 const monthBudgets=budgets.filter(b=>b.month===month);
 const budgetAlerts=[];
 for(const b of monthBudgets){
  const spent=xs.filter(x=>x.kind==="expense"&&x.category===b.category).reduce((a,x)=>a+Number(x.amount||0),0);
  const pct=Number(b.amount)>0?spent/Number(b.amount)*100:0;
  if(pct>=100){
   budgetAlerts.push({severity:"critical",category:b.category,pct,spent,limit:Number(b.amount)});
  }else if(pct>=85){
   budgetAlerts.push({severity:"warning",category:b.category,pct,spent,limit:Number(b.amount)});
  }
 }
 budgetAlerts.sort((a,b)=>b.pct-a.pct);
 budgetAlerts.slice(0,4).forEach(b=>{
  const exceeded=b.pct>=100;
  add(exceeded?"critical":"warning",
   (exceeded?"Orçamento ultrapassado: ":"Orçamento perto do limite: ")+b.category,
   "Você utilizou "+b.pct.toFixed(0)+"% do limite de "+money(b.limit)+" e já registrou "+money(b.spent)+" nesta categoria no mês selecionado.",
   "budget","Ver orçamento");
 });
 const currentKey=month;
 const previousKey=previousMonth(currentKey);
 const currentDate=new Date(currentKey+"-01T12:00:00");
 const isCurrentOrFuture=currentKey>=thisMonth();
 const cutoffDay=currentKey===thisMonth()?Number(now.slice(8,10)):new Date(currentDate.getFullYear(),currentDate.getMonth()+1,0).getDate();
 const cutoffPrevious=previousKey+"-"+String(Math.min(cutoffDay,new Date(Number(previousKey.slice(0,4)),Number(previousKey.slice(5,7)),0).getDate())).padStart(2,"0");
 const currentCutoff=currentKey+"-"+String(cutoffDay).padStart(2,"0");
 const periodExpenses=(key,cutoff)=>items.filter(x=>x.kind==="expense"&&x.date&&x.date.slice(0,7)===key&&x.date<=cutoff);
 const compareNow=periodExpenses(currentKey,currentCutoff);
 const compareBefore=periodExpenses(previousKey,cutoffPrevious);
 const sumNow=compareNow.reduce((a,x)=>a+Number(x.amount||0),0);
 const sumBefore=compareBefore.reduce((a,x)=>a+Number(x.amount||0),0);
 if(compareNow.length&&compareBefore.length&&sumBefore>=100){
  const diff=sumNow-sumBefore,pct=diff/sumBefore*100;
  if(diff>=100&&pct>=20){
   add("warning","Despesas cresceram em relação ao período anterior",
    "Até o mesmo dia do mês, suas despesas passaram de "+money(sumBefore)+" para "+money(sumNow)+" ("+pct.toFixed(0)+"% a mais). Confira o que mudou.",
    "suggestions","Ver análise do histórico");
  }
  const byCategory={};
  for(const x of compareNow)if(x.classification!=="fixed")byCategory[x.category]=(byCategory[x.category]||0)+Number(x.amount||0);
  const beforeByCategory={};
  for(const x of compareBefore)if(x.classification!=="fixed")beforeByCategory[x.category]=(beforeByCategory[x.category]||0)+Number(x.amount||0);
  Object.keys({...byCategory,...beforeByCategory}).map(category=>({
   category,now:byCategory[category]||0,before:beforeByCategory[category]||0
  })).filter(x=>x.before>0&&x.now-x.before>=30&&(x.now-x.before)/x.before>=.15)
   .sort((a,b)=>(b.now-b.before)-(a.now-a.before)).slice(0,2).forEach(x=>{
    add("warning","Aumento em "+x.category,
     "O gasto variável passou de "+money(x.before)+" para "+money(x.now)+" em relação ao mesmo período do mês anterior. A diferença é de "+money(x.now-x.before)+".",
     "suggestions","Analisar sugestões");
   });
 }
 const overdueGoals=goals.filter(g=>Number(g.currentAmount||0)<Number(g.targetAmount||0)&&g.targetDate<now);
 overdueGoals.forEach(g=>{
  const remaining=Number(g.targetAmount||0)-Number(g.currentAmount||0);
  add("warning","Prazo da meta vencido: "+g.title,
   "Ainda faltam "+money(remaining)+" para alcançar esta meta. Atualize o prazo ou ajuste o objetivo.",
   "goals","Revisar meta");
 });
 if(!alerts.length&&items.length===0){
  add("info","Comece registrando suas movimentações",
   "Assim que você cadastrar receitas, despesas e vencimentos, o aplicativo poderá identificar riscos e oportunidades no seu controle financeiro.",
   "transactions","Fazer primeiro lançamento");
 }
 if(!alerts.length){
  add("ok","Tudo em ordem por enquanto",
   "Não encontramos contas vencidas, orçamentos próximos do limite ou aumentos relevantes nos registros analisados. Continue mantendo seus dados atualizados.",
   "suggestions","Ver sugestões");
 }
 const order={critical:0,warning:1,info:2,ok:3};
 return alerts.sort((a,b)=>order[a.severity]-order[b.severity]);
}
function alertCardMarkup(alert){
 const labels={critical:"URGENTE",warning:"ATENÇÃO",info:"INFORMATIVO",ok:"TUDO CERTO"};
 return '<article class="financial-alert severity-'+alert.severity+'"><div class="financial-alert-icon">'+alertIcon(alert.severity)+'</div><div class="financial-alert-content"><div class="financial-alert-label">'+labels[alert.severity]+'</div><b>'+safe(alert.title)+'</b><p>'+safe(alert.message)+'</p>'+(alert.actionView?'<button class="alert-action" type="button" data-alert-view="'+safe(alert.actionView)+'">'+safe(alert.actionLabel)+' →</button>':'')+'</div></article>';
}
function renderAlertCenter(){
 const alerts=generateFinancialAlerts();
 const urgent=alerts.filter(a=>a.severity==="critical").length;
 const warning=alerts.filter(a=>a.severity==="warning").length;
 const info=alerts.filter(a=>a.severity==="info").length;
 const active=urgent+warning;
 $("urgentAlertCount").textContent=urgent;
 $("warningAlertCount").textContent=warning;
 $("infoAlertCount").textContent=info;
 $("alertsLastUpdate").textContent="Atualizado às "+new Date().toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"});
 $("alertsList").innerHTML=alerts.map(alertCardMarkup).join("");
 $("dashboardAlertCount").textContent=active;
 $("dashboardAlertTitle").textContent=active?(active===1?"Você tem 1 ponto de atenção":"Você tem "+active+" pontos de atenção"):"Acompanhamento financeiro";
 $("dashboardAlertPreview").innerHTML=alerts.slice(0,2).map(a=>'<div class="dashboard-alert-item"><span class="dashboard-alert-dot '+a.severity+'"></span><div><b>'+safe(a.title)+'</b><small>'+safe(a.message)+'</small></div></div>').join("");
 $("alertMenuCount").textContent=active>9?"9+":String(active);
 $("alertMenuCount").hidden=active===0;
 $("dashboardAlertCount").classList.toggle("has-alerts",active>0);
}


function monthTitle(mm){
 const [year,monthNumber]=mm.split("-").map(Number);
 return new Date(year,monthNumber-1,1).toLocaleDateString("pt-BR",{month:"long",year:"numeric"});
}
function closingSignature(mm){
 const rows=items.filter(x=>x.date?.slice(0,7)===mm||(x.kind==="expense"&&x.status==="pending"&&x.dueDate?.slice(0,7)===mm))
  .map(x=>({id:x.id,kind:x.kind,description:x.description,amount:Number(x.amount||0),date:x.date,dueDate:x.dueDate||"",status:x.status||"",category:x.category||"",classification:x.classification||"",payment:x.payment||""}))
  .sort((a,b)=>String(a.id).localeCompare(String(b.id)));
 const monthBudgets=budgets.filter(b=>b.month===mm).map(b=>({id:b.id,category:b.category,amount:Number(b.amount||0)})).sort((a,b)=>a.category.localeCompare(b.category,"pt-BR"));
 const contributions=goals.flatMap(g=>(Array.isArray(g.contributions)?g.contributions:[]).filter(c=>c.date?.slice(0,7)===mm).map(c=>({goalId:g.id,title:g.title,date:c.date,amount:Number(c.amount||0)}))).sort((a,b)=>(a.date||"").localeCompare(b.date||""));
 return JSON.stringify({rows,monthBudgets,contributions});
}
function closingPeriodComparison(mm){
 const previous=previousMonth(mm),isCurrent=mm===thisMonth();
 let cutoff=null,previousCutoff=null;
 if(isCurrent){
  const day=Number(today().slice(8,10));
  const prevParts=previous.split("-").map(Number);
  const prevDays=new Date(prevParts[0],prevParts[1],0).getDate();
  cutoff=mm+"-"+String(day).padStart(2,"0");
  previousCutoff=previous+"-"+String(Math.min(day,prevDays)).padStart(2,"0");
 }
 const currentRows=items.filter(x=>x.kind==="expense"&&x.date?.slice(0,7)===mm&&(!cutoff||x.date<=cutoff));
 const previousRows=items.filter(x=>x.kind==="expense"&&x.date?.slice(0,7)===previous&&(!previousCutoff||x.date<=previousCutoff));
 const current=currentRows.reduce((sum,x)=>sum+Number(x.amount||0),0);
 const before=previousRows.reduce((sum,x)=>sum+Number(x.amount||0),0);
 return {previous,current,before,delta:current-before,percent:before>0?(current-before)/before*100:null,currentCount:currentRows.length,previousCount:previousRows.length,isCurrent,periodLabel:isCurrent?"comparação até "+dateFmt(cutoff)+" com o mesmo período do mês anterior":"comparação entre meses completos"};
}
function closingContributionTotal(mm){
 return goals.reduce((sum,g)=>sum+(Array.isArray(g.contributions)?g.contributions.filter(c=>c.date?.slice(0,7)===mm).reduce((a,c)=>a+Number(c.amount||0),0):0),0);
}
function renderClosingList(target,html,empty){
 $(target).innerHTML=html||'<p class="muted">'+empty+'</p>';
}
async function renderClosing(){
 const mm=$("closingMonth").value||thisMonth();
 $("closingMonth").value=mm;
 const rows=items.filter(x=>x.date?.slice(0,7)===mm);
 const summary=totals(rows);
 const expenses=rows.filter(x=>x.kind==="expense");
 const paid=expenses.filter(x=>x.status!=="pending").reduce((sum,x)=>sum+Number(x.amount||0),0);
 const pending=items.filter(x=>x.kind==="expense"&&x.status==="pending"&&(x.date?.slice(0,7)===mm||x.dueDate?.slice(0,7)===mm));
 const pendingTotal=pending.reduce((sum,x)=>sum+Number(x.amount||0),0);
 const result=summary.income-summary.expenses;
 const savingsRate=summary.income>0?result/summary.income*100:null;
 const contributionTotal=closingContributionTotal(mm);
 $("closingIncome").textContent=money(summary.income);
 $("closingExpenses").textContent=money(summary.expenses);
 $("closingBalance").textContent=money(result);
 $("closingBalance").classList.toggle("negative",result<0);
 $("closingSavingsRate").textContent=savingsRate===null?"Sem receitas registradas":(savingsRate<0?"Déficit de ": "Sobra de ")+Math.abs(savingsRate).toFixed(1)+"% das receitas";
 $("closingFixed").textContent=money(summary.fixed);
 $("closingVariable").textContent=money(summary.variable);
 $("closingPaid").textContent=money(paid);
 $("closingPending").textContent=money(pendingTotal)+" ("+pending.length+")";

 const comparison=closingPeriodComparison(mm);
 let comparisonHtml='<div class="closing-comparison-row"><span>Despesas no mês selecionado</span><b>'+money(comparison.current)+'</b></div><div class="closing-comparison-row"><span>Despesas no mês anterior</span><b>'+money(comparison.before)+'</b></div>';
 if(comparison.percent===null){
  comparisonHtml+='<p class="muted">Não há registros de despesas no período anterior para calcular uma variação confiável. '+safe(comparison.periodLabel)+'.</p>';
 }else{
  const up=comparison.delta>0;
  comparisonHtml+='<div class="closing-change '+(up?"negative":"positive")+'">'+(up?"Aumento de ":"Redução de ")+money(Math.abs(comparison.delta))+' ('+Math.abs(comparison.percent).toFixed(1)+'%)</div><p class="muted">'+safe(comparison.periodLabel)+'.</p>';
 }
 $("closingComparison").innerHTML=comparisonHtml;

 const byCategory={};
 expenses.forEach(x=>byCategory[x.category||"Sem categoria"]=(byCategory[x.category||"Sem categoria"]||0)+Number(x.amount||0));
 const categories=Object.entries(byCategory).sort((a,b)=>b[1]-a[1]);
 const maxCategory=categories[0]?.[1]||0;
 renderClosingList("closingCategories",categories.slice(0,7).map(([name,value])=>{
  const pct=summary.expenses>0?value/summary.expenses*100:0;
  return '<div class="closing-category-row"><div class="closing-category-label"><b>'+safe(name)+'</b><span>'+money(value)+' · '+pct.toFixed(1)+'%</span></div><div class="track"><div class="fill" style="width:'+(maxCategory?value/maxCategory*100:0)+'%"></div></div></div>';
 }).join(""),"Nenhuma despesa registrada neste mês.");

 const monthBudgets=budgets.filter(b=>b.month===mm).sort((a,b)=>a.category.localeCompare(b.category,"pt-BR"));
 renderClosingList("closingBudgets",monthBudgets.map(b=>{
  const spent=expenses.filter(x=>x.category===b.category).reduce((sum,x)=>sum+Number(x.amount||0),0);
  const pct=Number(b.amount)>0?spent/Number(b.amount)*100:0;
  const over=pct>100;
  return '<div class="closing-list-row"><div><b>'+safe(b.category)+'</b><small>'+money(spent)+' de '+money(b.amount)+' · '+pct.toFixed(0)+'% utilizado</small></div><span class="closing-pill '+(over?"over":pct>=85?"near":"ok")+'">'+(over?"Ultrapassado":pct>=85?"Atenção":"Dentro do limite")+'</span></div>';
 }).join(""),"Nenhum orçamento definido para este mês.");

 const contributionRows=goals.flatMap(g=>(Array.isArray(g.contributions)?g.contributions:[]).filter(c=>c.date?.slice(0,7)===mm).map(c=>({title:g.title,date:c.date,amount:Number(c.amount||0)}))).sort((a,b)=>(a.date||"").localeCompare(b.date||""));
 renderClosingList("closingGoals",contributionRows.map(c=>'<div class="closing-list-row"><div><b>'+safe(c.title)+'</b><small>'+dateFmt(c.date)+'</small></div><strong class="positive">+'+money(c.amount)+'</strong></div>').join(""),"Nenhuma contribuição para metas registrada neste mês.");
 if(contributionRows.length){
  $("closingGoals").insertAdjacentHTML("afterbegin",'<div class="closing-goal-total"><span>Total guardado nas metas</span><b>'+money(contributionTotal)+'</b></div>');
 }

 renderClosingList("closingBills",pending.slice().sort((a,b)=>(a.dueDate||a.date).localeCompare(b.dueDate||b.date)).map(x=>{
  const due=x.dueDate||x.date,late=due<today();
  return '<div class="closing-list-row"><div><b>'+safe(x.description)+'</b><small>'+safe(x.category||"Sem categoria")+' · Vencimento '+dateFmt(due)+'</small></div><div class="closing-bill-right"><strong>'+money(x.amount)+'</strong><span class="closing-pill '+(late?"over":"near")+'">'+(late?"Em atraso":"Pendente")+'</span></div></div>';
 }).join(""),"Nenhuma conta pendente vinculada a este mês.");

 const budgetExceeded=monthBudgets.filter(b=>{
  const spent=expenses.filter(x=>x.category===b.category).reduce((sum,x)=>sum+Number(x.amount||0),0);
  return spent>Number(b.amount||0);
 }).length;
 const checklist=[
  {ok:rows.length>0,title:"Movimentações do mês",body:rows.length?rows.length+" lançamento(s) registrado(s).":"Nenhum lançamento encontrado neste mês."},
  {ok:summary.income>0,title:"Receitas registradas",body:summary.income>0?"Receitas somadas em "+money(summary.income)+".":"Confira se todas as receitas do período foram cadastradas."},
  {ok:pending.length===0,title:"Contas pendentes conferidas",body:pending.length?pending.length+" conta(s) ainda pendente(s), total de "+money(pendingTotal)+".":"Nenhuma conta pendente encontrada."},
  {ok:budgetExceeded===0,title:"Orçamentos revisados",body:monthBudgets.length?(budgetExceeded?budgetExceeded+" orçamento(s) ultrapassado(s).":"Todos os limites definidos foram respeitados."):"Nenhum orçamento configurado para o mês."},
  {ok:true,title:"Metas financeiras",body:contributionRows.length?"Foram guardados "+money(contributionTotal)+" nas metas.":"Nenhuma contribuição para metas neste período."}
 ];
 $("closingChecklist").innerHTML=checklist.map(c=>'<div class="closing-check-item"><span class="'+(c.ok?"check-ok":"check-pending")+'">'+(c.ok?"✓":"!")+'</span><div><b>'+safe(c.title)+'</b><small>'+safe(c.body)+'</small></div></div>').join("");

 const signature=closingSignature(mm);
 const saved=monthlyClosures.find(x=>x.month===mm);
 const same=saved&&saved.signature===signature;
 const status=$("closingStatus");
 status.className="closing-status "+(!saved?"open":same?"closed":"changed");
 status.textContent=!saved?"MÊS EM ABERTO":same?"FECHAMENTO CONCLUÍDO":"DADOS ALTERADOS";
 $("closingStatusMessage").textContent=!saved?
  "Revise os números e conclua o fechamento quando estiver tudo conferido.":
  same?"Fechamento salvo em "+new Date(saved.closedAt).toLocaleString("pt-BR")+". Este registro está atualizado.":
  "Há lançamentos, orçamentos ou contribuições alterados depois do fechamento de "+new Date(saved.closedAt).toLocaleDateString("pt-BR")+". Confira o relatório e atualize o fechamento.";
 $("completeClosing").hidden=!!saved;
 $("refreshClosing").hidden=!saved||!!same;
 $("reopenClosing").hidden=!saved;
 $("closingReport").dataset.month=mm;
 $("closingReport").dataset.monthTitle=monthTitle(mm);
}
async function saveMonthlyClosing(){
 const mm=$("closingMonth").value||thisMonth();
 const pending=items.filter(x=>x.kind==="expense"&&x.status==="pending"&&(x.date?.slice(0,7)===mm||x.dueDate?.slice(0,7)===mm));
 if(pending.length&&!confirm("Existem "+pending.length+" conta(s) pendente(s), no total de "+money(pending.reduce((sum,x)=>sum+Number(x.amount||0),0))+". O fechamento vai registrar essas pendências no relatório. Deseja concluir mesmo assim?"))return;
 const closing={month:mm,closedAt:new Date().toISOString(),signature:closingSignature(mm)};
 monthlyClosures=[...monthlyClosures.filter(x=>x.month!==mm),closing].sort((a,b)=>a.month.localeCompare(b.month));
 await putRecord("settings",{key:"monthlyClosures",value:monthlyClosures});
 await renderClosing();
 toast("Fechamento mensal concluído!");
}
async function reopenMonthlyClosing(){
 const mm=$("closingMonth").value||thisMonth();
 if(!confirm("Reabrir o fechamento de "+monthTitle(mm)+"? O resumo salvo será removido, mas seus lançamentos continuarão intactos."))return;
 monthlyClosures=monthlyClosures.filter(x=>x.month!==mm);
 await putRecord("settings",{key:"monthlyClosures",value:monthlyClosures});
 await renderClosing();
 toast("Fechamento reaberto.");
}

async function render(){
 await materializeRecurring(month);
 const xs=monthItems(),s=totals(xs),parts=month.split("-").map(Number);
 $("month").value=month;$("filtermonth").value=month;
 $("monthName").textContent=new Date(parts[0],parts[1]-1,1).toLocaleDateString("pt-BR",{month:"long",year:"numeric"});
 $("expenses").textContent=money(s.expenses);$("income").textContent=money(s.income);$("balance").textContent=money(s.income-s.expenses);
 $("fixed").textContent=money(s.fixed);$("variable").textContent=money(s.variable);
 renderAvailable(s);renderBills();renderBudgets(xs);renderRecurring();renderGoals();renderSuggestions();renderChart(xs);renderFavorites();renderCustomCategories();renderAlertCenter();
 renderTransactions(xs.slice().sort((a,b)=>b.date.localeCompare(a.date)).slice(0,5),"list");
 if($("view-closing")?.classList.contains("active"))await renderClosing();
}
function renderAll(){
 const mm=$("filtermonth").value||month,kind=$("filtertype").value,term=$("searchTransactions").value.trim().toLocaleLowerCase("pt-BR");
 const xs=items.filter(x=>{
  if(x.date?.slice(0,7)!==mm||(kind!=="all"&&x.kind!==kind))return false;
  if(!term)return true;
  return [x.description,x.category,x.note,x.payment].some(v=>String(v||"").toLocaleLowerCase("pt-BR").includes(term));
 }).sort((a,b)=>b.date.localeCompare(a.date));
 renderTransactions(xs,"alllist");
}
function openTransactionForm(record=null){
 const f=$("form");f.reset();
 f.elements.itemId.value=record?.id||"";
 const kind=record?.kind||"expense";
 f.elements.kind.value=kind;
 f.elements.date.value=record?.date||today();
 f.elements.dueDate.value=record?.dueDate||"";
 f.elements.status.value=record?.status||"paid";
 f.elements.desc.value=record?.description||"";
 f.elements.amount.value=record?.amount??"";
 f.elements.classification.value=record?.classification||"variable";
 f.elements.payment.value=record?.payment||"Pix";
 f.elements.note.value=record?.note||"";
 setupCategories(kind,record?.category);
 if(record?.category)f.elements.category.value=record.category;
 $("transactionDialogTitle").textContent=record?.id?"Editar lançamento":"Adicionar lançamento";
 $("saveTransaction").textContent=record?.id?"Salvar alterações":"Salvar lançamento";
 $("formdlg").showModal();
}
async function addTransaction(e){
 e.preventDefault();
 const f=e.currentTarget,amount=Number(f.elements.amount.value),kind=f.elements.kind.value,id=Number(f.elements.itemId.value||0);
 if(!(amount>0)){toast("Informe um valor válido.");return}
 const existing=id?items.find(x=>Number(x.id)===id):null;
 const due=f.elements.dueDate.value;
 const record={...(existing||{}),kind,description:f.elements.desc.value.trim(),amount,date:f.elements.date.value,dueDate:kind==="expense"?(due||f.elements.date.value):"",status:kind==="expense"?f.elements.status.value:"paid",category:f.elements.category.value,classification:kind==="expense"?f.elements.classification.value:"income",payment:f.elements.payment.value,note:f.elements.note.value.trim(),createdAt:existing?.createdAt||new Date().toISOString()};
 if(existing)record.id=existing.id;
 await putRecord("items",record);
 items=await getAll("items");
 if(existing){
  favorites=favorites.map(fav=>Number(fav.sourceId)===id?{...fav,description:record.description,amount:record.amount,category:record.category,kind:record.kind,classification:record.classification,payment:record.payment,note:record.note}:fav);
  await putRecord("settings",{key:"favorites",value:favorites});
 }
 $("formdlg").close();await render();renderAll();toast(existing?"Lançamento atualizado!":"Lançamento salvo!");
}
async function markPaid(id){
 const record=items.find(x=>Number(x.id)===Number(id));if(!record)return;
 record.status="paid";record.paidAt=today();await putRecord("items",record);items=await getAll("items");await render();renderAll();toast("Conta marcada como paga!");
}
async function saveRecurring(e){
 e.preventDefault();const f=e.currentTarget,amount=Number(f.elements.amount.value),day=Number(f.elements.dueDay.value);
 if(!(amount>0)||day<1||day>28){toast("Confira o valor e o dia do vencimento (1 a 28).");return}
 await putRecord("recurring",{description:f.elements.desc.value.trim(),amount,dueDay:day,category:f.elements.category.value,classification:f.elements.classification.value,payment:f.elements.payment.value,active:true,startMonth:month,createdAt:new Date().toISOString()});
 recurrings=await getAll("recurring");$("recurringdlg").close();await render();toast("Despesa recorrente cadastrada!");
}
async function saveBudget(e){
 e.preventDefault();const f=e.currentTarget,amount=Number(f.elements.amount.value),category=f.elements.category.value;
 if(!(amount>0)){toast("Informe um limite válido.");return}
 await putRecord("budgets",{id:month+"::"+category,month,category,amount});
 budgets=await getAll("budgets");$("budgetdlg").close();await render();toast("Limite mensal salvo!");
}
function openBudget(category,suggestedAmount){
 const existing=budgets.find(b=>b.month===month&&b.category===category);
 const f=$("budgetForm");f.reset();setOptions("budgetCategory",allCategories("expense"),category||existing?.category);
 if(existing){f.elements.category.value=existing.category;f.elements.amount.value=existing.amount}
 else if(suggestedAmount){f.elements.amount.value=Number(suggestedAmount).toFixed(2)}
 $("budgetdlg").showModal();
}
function openRecurring(){
 const f=$("recurringForm");f.reset();setOptions("recurringCategory",allCategories("expense"),"Internet");$("recurringdlg").showModal();
}
function showReport(){
 const s=totals(monthItems()),prev=previousMonth(month),p=totals(monthItems(prev));
 const delta=s.expenses-p.expenses,pc=p.expenses?delta/p.expenses*100:null;
 const direction=delta>0?"a mais":delta<0?"a menos":"sem alteração";
 const comparison=pc===null?(s.expenses===0?"Sem despesas nos dois períodos":"Sem base anterior para calcular a variação"):(Math.abs(pc).toFixed(1)+"% "+direction);
 $("report").innerHTML='<div class="reportbox"><small>Despesas de '+safe(month)+'</small><b>'+money(s.expenses)+'</b></div><div class="reportbox"><small>Despesas de '+safe(prev)+'</small><b>'+money(p.expenses)+'</b></div><div class="reportbox"><small>Variação de despesas</small><b class="'+(delta>0?"negative":"positive")+'">'+money(Math.abs(delta))+'</b><p class="muted">'+comparison+'</p></div><div class="reportbox"><small>Receitas no mês selecionado</small><b>'+money(s.income)+'</b></div><div class="reportbox"><small>Saldo do mês selecionado</small><b>'+money(s.income-s.expenses)+'</b></div>';
 $("reportdlg").showModal();
}
function exportBackup(){
 const payload={
  app:"Meu Controle",
  formatVersion:3,
  exportedAt:new Date().toISOString(),
  data:{
   transactions:items,
   recurring:recurrings,
   budgets,
   goals,
   purchases,
   customCategories,
   favorites,
   monthlyClosures
  }
 };
 const blob=new Blob([JSON.stringify(payload,null,2)],{type:"application/json"});
 const url=URL.createObjectURL(blob),a=document.createElement("a");
 a.href=url;a.download="meu-controle-backup-completo-"+today()+".json";
 document.body.appendChild(a);a.click();a.remove();
 window.setTimeout(()=>URL.revokeObjectURL(url),1500);
 $("status").textContent="Backup completo exportado: "+items.length+" lançamento(s), "+recurrings.length+" recorrência(s), "+budgets.length+" orçamento(s) e "+goals.length+" meta(s). Sua senha local não é incluída.";
}
function validDateKey(value){
 return typeof value==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&!Number.isNaN(new Date(value+"T12:00:00").getTime());
}
function validMonthKey(value){
 return typeof value==="string"&&/^\d{4}-\d{2}$/.test(value)&&!Number.isNaN(new Date(value+"-01T12:00:00").getTime());
}
function validRecordId(value){
 return Number.isSafeInteger(Number(value))&&Number(value)>0;
}
function cleanBackupTransactions(rows){
 if(!Array.isArray(rows))throw new Error("Lista de lançamentos ausente.");
 return rows.map(x=>{
  if(!x||!["expense","income"].includes(x.kind)||!String(x.description||"").trim()||!validDateKey(x.date)||!Number.isFinite(Number(x.amount))||Number(x.amount)<=0)throw new Error("Há um lançamento inválido no backup.");
  const record={
   kind:x.kind,
   description:String(x.description).trim().slice(0,70),
   amount:Number(x.amount),
   date:x.date,
   dueDate:x.kind==="expense"&&validDateKey(x.dueDate)?x.dueDate:"",
   status:x.kind==="expense"&&x.status==="pending"?"pending":"paid",
   category:String(x.category||"Outros").slice(0,50),
   classification:x.kind==="expense"&&x.classification==="fixed"?"fixed":x.kind==="expense"?"variable":"income",
   payment:String(x.payment||"Outro").slice(0,40),
   note:String(x.note||"").slice(0,500),
   recurringId:validRecordId(x.recurringId)?Number(x.recurringId):null,
   createdAt:typeof x.createdAt==="string"?x.createdAt:new Date().toISOString()
  };
  if(validRecordId(x.id))record.id=Number(x.id);
  if(validRecordId(x.purchaseId))record.purchaseId=Number(x.purchaseId);
  if(validDateKey(x.paidAt))record.paidAt=x.paidAt;
  return record;
 });
}
function cleanBackupRecurring(rows){
 if(!Array.isArray(rows))throw new Error("Lista de recorrências inválida.");
 return rows.map(x=>{
  if(!x||!String(x.description||"").trim()||!Number.isFinite(Number(x.amount))||Number(x.amount)<=0||!Number.isInteger(Number(x.dueDay))||Number(x.dueDay)<1||Number(x.dueDay)>28||!validMonthKey(x.startMonth))throw new Error("Há uma recorrência inválida no backup.");
  const record={
   description:String(x.description).trim().slice(0,70),
   amount:Number(x.amount),
   dueDay:Number(x.dueDay),
   category:String(x.category||"Outros").slice(0,50),
   classification:x.classification==="variable"?"variable":"fixed",
   payment:String(x.payment||"Boleto").slice(0,40),
   active:x.active!==false,
   startMonth:x.startMonth,
   createdAt:typeof x.createdAt==="string"?x.createdAt:new Date().toISOString()
  };
  if(validRecordId(x.id))record.id=Number(x.id);
  return record;
 });
}
function cleanBackupBudgets(rows){
 if(!Array.isArray(rows))throw new Error("Lista de orçamentos inválida.");
 return rows.map(x=>{
  if(!x||!validMonthKey(x.month)||!String(x.category||"").trim()||!Number.isFinite(Number(x.amount))||Number(x.amount)<=0)throw new Error("Há um orçamento inválido no backup.");
  return {id:String(x.id||x.month+"::"+x.category),month:x.month,category:String(x.category).slice(0,50),amount:Number(x.amount)};
 });
}
function cleanBackupGoals(rows){
 if(!Array.isArray(rows))throw new Error("Lista de metas inválida.");
 return rows.map(x=>{
  if(!x||!String(x.title||"").trim()||!Number.isFinite(Number(x.targetAmount))||Number(x.targetAmount)<=0||!Number.isFinite(Number(x.currentAmount))||Number(x.currentAmount)<0||!validDateKey(x.targetDate))throw new Error("Há uma meta inválida no backup.");
  const contributions=(Array.isArray(x.contributions)?x.contributions:[]).map(c=>{
   if(!c||!Number.isFinite(Number(c.amount))||Number(c.amount)<=0||!validDateKey(c.date))throw new Error("Há uma contribuição de meta inválida no backup.");
   return {amount:Number(c.amount),date:c.date};
  });
  const record={
   title:String(x.title).trim().slice(0,60),
   targetAmount:Number(x.targetAmount),
   currentAmount:Number(x.currentAmount),
   targetDate:x.targetDate,
   contributions,
   createdAt:typeof x.createdAt==="string"?x.createdAt:new Date().toISOString()
  };
  if(validRecordId(x.id))record.id=Number(x.id);
  return record;
 });
}
function cleanBackupCategories(value){
 const result={expense:[],income:[]};
 if(!value||typeof value!=="object")return result;
 for(const kind of ["expense","income"]){
  if(!Array.isArray(value[kind]))continue;
  result[kind]=[...new Set(value[kind].filter(x=>typeof x==="string"&&x.trim()).map(x=>x.trim().slice(0,35)))];
 }
 return result;
}
function cleanBackupFavorites(rows){
 if(!Array.isArray(rows))return [];
 return rows.filter(x=>x&&String(x.description||"").trim()&&Number.isFinite(Number(x.amount))&&Number(x.amount)>0)
  .map(x=>({
   id:String(x.id||x.sourceId||"").slice(0,60),
   sourceId:validRecordId(x.sourceId)?Number(x.sourceId):null,
   kind:x.kind==="income"?"income":"expense",
   description:String(x.description).trim().slice(0,70),
   amount:Number(x.amount),
   category:String(x.category||"Outros").slice(0,50),
   classification:x.classification==="fixed"?"fixed":x.kind==="income"?"income":"variable",
   payment:String(x.payment||"Outro").slice(0,40),
   note:String(x.note||"").slice(0,500)
  }));
}
function cleanBackupClosures(rows){
 if(!Array.isArray(rows))return [];
 return rows.filter(x=>x&&validMonthKey(x.month)&&typeof x.signature==="string"&&typeof x.closedAt==="string")
  .map(x=>({month:x.month,signature:x.signature,closedAt:x.closedAt}));
}
function cleanBackupPurchases(rows){
 if(!Array.isArray(rows))throw new Error("Lista de compras inválida.");
 return rows.map(x=>{
  if(!x||!validDateKey(x.date)||!String(x.merchant||"").trim()||!Number.isFinite(Number(x.total))||Number(x.total)<=0||!Array.isArray(x.products))throw new Error("Há uma compra inválida no backup.");
  const products=x.products.map(p=>{
   if(!p||!String(p.name||"").trim()||!Number.isFinite(Number(p.quantity))||Number(p.quantity)<=0||!Number.isFinite(Number(p.unitPrice))||Number(p.unitPrice)<0||!Number.isFinite(Number(p.lineTotal))||Number(p.lineTotal)<0)throw new Error("Há um produto inválido em uma compra do backup.");
   return {name:String(p.name).trim().slice(0,100),normalizedName:normalizeProductName(p.name),quantity:Number(p.quantity),unit:String(p.unit||"UN").slice(0,12),unitPrice:Number(p.unitPrice),lineTotal:Number(p.lineTotal)};
  });
  const record={merchant:String(x.merchant).trim().slice(0,100),date:x.date,total:Number(x.total),payment:String(x.payment||"Outro").slice(0,40),category:String(x.category||"Supermercado").slice(0,50),products,source:["ai","ocr"].includes(x.source)?x.source:"manual",createdAt:typeof x.createdAt==="string"?x.createdAt:new Date().toISOString()};
  if(validRecordId(x.id))record.id=Number(x.id);
  if(validRecordId(x.expenseId))record.expenseId=Number(x.expenseId);
  return record;
 });
}
function waitForTransaction(tx){
 return new Promise((resolve,reject)=>{
  tx.oncomplete=()=>resolve();
  tx.onerror=()=>reject(tx.error||new Error("Falha na gravação do banco local."));
  tx.onabort=()=>reject(tx.error||new Error("A restauração foi cancelada."));
 });
}
async function importBackup(file){
 let tx;
 try{
  const raw=JSON.parse(await file.text());
  if(!raw||raw.app!=="Meu Controle")throw new Error("Este arquivo não é um backup do Meu Controle.");
  const isFull=[2,3].includes(Number(raw.formatVersion))&&raw.data&&Array.isArray(raw.data.transactions);
  const hasPurchaseBackup=isFull&&Number(raw.formatVersion)>=3;
  const isLegacy=Array.isArray(raw.transactions);
  if(!isFull&&!isLegacy)throw new Error("Formato de backup não reconhecido.");
  const source=isFull?raw.data:{transactions:raw.transactions};
  const clean={transactions:cleanBackupTransactions(source.transactions)};
  if(isFull){
   clean.recurring=cleanBackupRecurring(source.recurring||[]);
   clean.budgets=cleanBackupBudgets(source.budgets||[]);
   clean.goals=cleanBackupGoals(source.goals||[]);
   clean.purchases=hasPurchaseBackup?cleanBackupPurchases(source.purchases||[]):[];
   clean.customCategories=cleanBackupCategories(source.customCategories);
   clean.favorites=cleanBackupFavorites(source.favorites);
   clean.monthlyClosures=cleanBackupClosures(source.monthlyClosures);
  }
  const description=isFull?
   "O backup contém "+clean.transactions.length+" lançamento(s), "+clean.recurring.length+" recorrência(s), "+clean.budgets.length+" orçamento(s), "+clean.goals.length+" meta(s), "+clean.purchases.length+" compra(s), categorias, favoritos e fechamentos.":
   "Este é um backup antigo e contém somente "+clean.transactions.length+" lançamento(s). Metas, orçamentos e configurações atuais serão preservados.";
  if(!confirm(description+"\n\n"+(isFull?"A restauração substituirá os dados financeiros e as configurações incluídas neste arquivo.":"A restauração substituirá somente os lançamentos atuais.")+"\n\nSeu login e sua senha local serão preservados. Deseja continuar?"))return;
  if(isFull){
   const names=["items","recurring","budgets","goals","settings",...(hasPurchaseBackup?["purchases"]:[])];
   await withDBTransaction(names,"readwrite",tx=>{
    const done=waitForTransaction(tx);
    const itemsStore=tx.objectStore("items"),recurringStore=tx.objectStore("recurring"),budgetsStore=tx.objectStore("budgets"),goalsStore=tx.objectStore("goals"),settingsStore=tx.objectStore("settings");
    itemsStore.clear();recurringStore.clear();budgetsStore.clear();goalsStore.clear();
    if(hasPurchaseBackup)tx.objectStore("purchases").clear();
    ["customCategories","favorites","monthlyClosures"].forEach(key=>settingsStore.delete(key));
    clean.transactions.forEach(x=>itemsStore.add(x));
    clean.recurring.forEach(x=>recurringStore.add(x));
    clean.budgets.forEach(x=>budgetsStore.add(x));
    clean.goals.forEach(x=>goalsStore.add(x));
    if(hasPurchaseBackup)clean.purchases.forEach(x=>tx.objectStore("purchases").add(x));
    settingsStore.put({key:"customCategories",value:clean.customCategories});
    settingsStore.put({key:"favorites",value:clean.favorites});
    settingsStore.put({key:"monthlyClosures",value:clean.monthlyClosures});
    return done;
   });
  }else{
   await withDBTransaction("items","readwrite",tx=>{
    const done=waitForTransaction(tx),store=tx.objectStore("items");
    store.clear();clean.transactions.forEach(x=>store.add(x));
    return done;
   });
  }
  await refreshData();
  await render();
  renderAll();
  $("status").textContent=isFull?"Backup completo restaurado com sucesso. Seu login local foi preservado.":"Backup antigo restaurado. Somente os lançamentos foram substituídos.";
  toast(isFull?"Backup completo restaurado!":"Lançamentos restaurados!");
 }catch(e){
  $("status").textContent=e?.message||"Não foi possível importar o arquivo.";
  toast("Não foi possível restaurar o backup. Nenhum dado válido foi importado.");
 }
}

/* Módulo Compras: OCR local, despesa vinculada e histórico de preços. */
function normalizeProductName(value){
 return String(value||"").toLocaleLowerCase("pt-BR").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g," ").trim().replace(/\s+/g," ");
}
function receiptMoney(value){
 let raw=String(value||"").replace(/R\$/gi,"").replace(/\s/g,"");
 if(raw.includes(","))raw=raw.replace(/\./g,"").replace(",",".");
 else if((raw.match(/\./g)||[]).length>1)raw=raw.replace(/\./g,"");
 const number=Number(raw);
 return Number.isFinite(number)?number:0;
}
function extractReceiptMoneyMatches(line){
 return [...String(line||"").matchAll(/(?:R\$\s*)?\d+(?:\.\d{3})*(?:,\d{2}|\.\d{2})/g)].map(match=>({raw:match[0],index:match.index,value:receiptMoney(match[0])}));
}
function receiptExcludedPattern(){
 return /(SUBTOTAL|VALOR TOTAL|TOTAL A PAGAR|VALOR A PAGAR|TOTAL R\$|TOTAL DO CUPOM|DESCONTO|TROCO|DINHEIRO|CARTAO|CARTÃO|PIX|CNPJ|CPF|INSCR|DANFE|DOCUMENTO AUXILIAR|NOTA FISCAL|NFC-?E|SAT|CUPOM|TRIBUT|IMPOST|ICMS|ISS|IBPT|ECOMERCIO|E-?COMMERCE|APROXIMAD[AO]S?\s+TRIBUTOS|LEI\s*12.?741|CHAVE DE ACESSO|CONSUMIDOR|CONSULTE|QRCODE|QR CODE|PROTOCOLO|AUTORIZACAO|AUTORIZAÇÃO|OPERADOR|CAIXA|ITEM\s+COD|CODIGO\s+DESCRICAO|CÓDIGO\s+DESCRIÇÃO|FONTE\s+IBPT|TRIB\.?\s+APROX)/i;
}
function cleanReceiptProductName(value){
 let text=String(value||"").replace(/[|*_]+/g," ").replace(/\s+/g," ").trim();
 let tokens=text.split(" ").filter(Boolean),index=0;
 if(tokens[0]&&/^[OQ]$/i.test(tokens[0])&&tokens.slice(1,4).filter(token=>/^\d{2,8}$/.test(token)).length>=1)index=1;
 let numericCount=0,lastNumeric=index;
 while(index<tokens.length&&/^\d{2,14}$/.test(tokens[index])){
  numericCount++;lastNumeric=index;index++;
 }
 if(numericCount>=2||(numericCount===1&&tokens[lastNumeric].length>=8)){
  tokens=tokens.slice(index);
 }else if(tokens[0]&&/^[OQ]$/i.test(tokens[0])&&tokens[1]&&/^\d{2,8}$/.test(tokens[1])){
  tokens=tokens.slice(2);
 }
 text=tokens.join(" ").replace(/^[|*\-\s]+/,"").replace(/\s+/g," ").trim();
 return text.slice(0,100);
}
function scoreReceiptMerchant(line){
 const text=String(line||"").trim(),letters=(text.match(/[A-Za-zÀ-ÿ]/g)||[]).length;
 if(letters<4||text.length>70||receiptExcludedPattern().test(text))return -100;
 if(/\d{3,}/.test(text)||/https?:|www\.|\.com\.br/i.test(text))return -100;
 const words=text.match(/[A-Za-zÀ-ÿ]{2,}/g)||[];
 if(!words.length)return -100;
 const uppercase=(text.match(/[A-ZÀ-Ý]/g)||[]).length,upperRatio=uppercase/Math.max(letters,1);
 const noisy=(text.match(/[|<>@#$%]/g)||[]).length;
 const normalized=normalizeProductName(text);
 const known=/(supermercado|mercado|mercantil|atacarejo|atacado|mercearia|hiper|smart|amigao|amigão|comercial|distribuidora|loja)/i.test(normalized)?5:0;
 return words.length+upperRatio*5+Math.min(Math.max(...words.map(w=>w.length)),12)*0.22+known-noisy*2-(letters/text.length<0.55?4:0);
}
function chooseReceiptMerchant(lines){
 const candidates=lines.slice(0,14).map((line,index)=>({line,index,score:scoreReceiptMerchant(line)})).sort((a,b)=>b.score-a.score||a.index-b.index);
 const best=candidates[0];
 if(!best||best.score<7)return {merchant:"",recognized:false};
 return {merchant:best.line.replace(/^[^A-Za-zÀ-ÿ]+/,"").trim().slice(0,100),recognized:true};
}
function parseReceiptTotal(lines){
 const label=/(VALOR\s*(?:A\s*)?PAGAR|TOTAL\s*(?:A\s*PAGAR|DA\s*NOTA|DO\s*CUPOM|GERAL|L[IÍ]QUIDO|R\$)|VALOR\s+TOTAL)/i;
 for(let i=0;i<lines.length;i++){
  if(!label.test(lines[i]))continue;
  let matches=extractReceiptMoneyMatches(lines[i]);
  if(matches.length)return matches[matches.length-1].value;
  if(i+1<lines.length){
   matches=extractReceiptMoneyMatches(lines[i+1]);
   if(matches.length===1)return matches[0].value;
  }
 }
 return 0;
}
function parseReceiptProductLine(line){
 if(receiptExcludedPattern().test(line))return null;
 const money=extractReceiptMoneyMatches(line);
 if(!money.length)return null;
 const last=money[money.length-1],previous=money.length>1?money[money.length-2]:null;
 const cut=previous||last;
 let prefix=String(line).slice(0,cut.index).trim();
 const quantityMatch=prefix.match(/(\d{1,4}(?:[.,]\d{1,4})?)\s*(UN|UND|UNID|KG|G|GR|L|LT|ML|PCT|PAC|PC|CX|FD|DZ)\s*(?:X|\*)?\s*$/i);
 let quantity=1,unit="UN";
 if(quantityMatch){
  quantity=Number(quantityMatch[1].replace(",","."));
  unit=quantityMatch[2].toUpperCase();
  prefix=prefix.slice(0,quantityMatch.index).trim();
 }
 prefix=prefix.replace(/\b(?:X|\*)\s*$/i,"").trim();
 const name=cleanReceiptProductName(prefix);
 if(name.length<3||!/[A-Za-zÀ-ÿ]{2,}/.test(name)||receiptExcludedPattern().test(name))return null;
 if(!Number.isFinite(quantity)||quantity<=0||quantity>10000)return null;
 const lineTotal=last.value;
 const unitPrice=previous?previous.value:(quantity?lineTotal/quantity:lineTotal);
 if(!(lineTotal>0)||!(unitPrice>=0))return null;
 if(unit==="UND"||unit==="UNID")unit="UN";
 if(unit==="GR")unit="G";
 if(unit==="LT")unit="L";
 return {name,quantity,unit,unitPrice:Number(unitPrice.toFixed(4)),lineTotal:Number(lineTotal.toFixed(2))};
}
function parseReceiptText(raw){
 const lines=String(raw||"").split(/\r?\n/).map(x=>x.replace(/\s+/g," ").trim()).filter(Boolean);
 const dateMatch=String(raw||"").match(/\b(\d{2})[\/.-](\d{2})[\/.-](\d{4})\b/);
 let date=today(),dateRecognized=false;
 if(dateMatch){const candidate=dateMatch[3]+"-"+dateMatch[2]+"-"+dateMatch[1];if(validDateKey(candidate)){date=candidate;dateRecognized=true}}
 else{
  const iso=String(raw||"").match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  if(iso&&validDateKey(iso[0])){date=iso[0];dateRecognized=true}
 }
 const merchantResult=chooseReceiptMerchant(lines);
 const total=parseReceiptTotal(lines);
 const candidates=[...lines];
 for(let i=0;i<lines.length-1;i++){
  const current=lines[i],next=lines[i+1];
  const nextMoney=extractReceiptMoneyMatches(next);
  const isDateOrTime=/\b\d{2}[\/.-]\d{2}[\/.-]\d{2,4}\b|\b\d{1,2}:\d{2}\b/.test(current);
  if(i>=3&&current.length<100&&next.length<100&&!extractReceiptMoneyMatches(current).length&&nextMoney.length>0&&!isDateOrTime&&!receiptExcludedPattern().test(current)&&!receiptExcludedPattern().test(next)){
   candidates.push(current+" "+next);
  }
 }
 const products=[];
 for(const candidate of candidates){
  const parsed=parseReceiptProductLine(candidate);
  if(!parsed)continue;
  const key=normalizeProductName(parsed.name)+"|"+parsed.unit+"|"+parsed.lineTotal.toFixed(2);
  if(products.some(p=>normalizeProductName(p.name)+"|"+p.unit+"|"+p.lineTotal.toFixed(2)===key))continue;
  products.push(parsed);
 }
 const warnings=[];
 if(!merchantResult.recognized)warnings.push("Estabelecimento não identificado com segurança.");
 if(!dateRecognized)warnings.push("Data não identificada; confira a data sugerida.");
 if(!(total>0))warnings.push("Total da nota não identificado; informe o valor impresso.");
 if(!products.length)warnings.push("Nenhum produto foi identificado com segurança; adicione os itens manualmente.");
 if(total>0&&products.length){
  const sum=products.reduce((value,item)=>value+item.lineTotal,0);
  if(Math.abs(sum-total)>Math.max(0.05,total*0.01))warnings.push("A soma dos itens difere do total da nota; confira possíveis itens ausentes, descontos ou erros.");
 }
 return {merchant:merchantResult.merchant,date,total,products,dateRecognized,merchantRecognized:merchantResult.recognized,totalRecognized:total>0,warnings};
}
function prepareReceiptImageVariants(file){
 const bitmapPromise=typeof createImageBitmap==="function"?createImageBitmap(file):new Promise((resolve,reject)=>{const image=new Image();const url=URL.createObjectURL(file);image.onload=()=>{URL.revokeObjectURL(url);resolve(image)};image.onerror=()=>{URL.revokeObjectURL(url);reject(new Error("Não foi possível abrir esta imagem no navegador."))};image.src=url});
 return bitmapPromise.then(bitmap=>{
  const sourceWidth=bitmap.width,sourceHeight=bitmap.height;
  const scale=Math.min(1.8,2600/Math.max(sourceWidth,sourceHeight));
  const width=Math.max(1,Math.round(sourceWidth*scale)),height=Math.max(1,Math.round(sourceHeight*scale));
  const color=document.createElement("canvas");color.width=width;color.height=height;
  const colorContext=color.getContext("2d",{willReadFrequently:true});
  colorContext.imageSmoothingEnabled=true;colorContext.imageSmoothingQuality="high";
  colorContext.drawImage(bitmap,0,0,width,height);
  const gray=document.createElement("canvas");gray.width=width;gray.height=height;
  const grayContext=gray.getContext("2d",{willReadFrequently:true});
  grayContext.drawImage(color,0,0);
  const image=grayContext.getImageData(0,0,width,height),pixels=image.data,histogram=new Uint32Array(256);
  for(let i=0;i<pixels.length;i+=4){
   const value=Math.round(pixels[i]*0.299+pixels[i+1]*0.587+pixels[i+2]*0.114);
   histogram[value]++;pixels[i]=pixels[i+1]=pixels[i+2]=value;histogram[value]+=0;
  }
  const totalPixels=width*height;
  function percentile(target){
   let sum=0;for(let i=0;i<256;i++){sum+=histogram[i];if(sum>=target)return i}return 255;
  }
  const low=percentile(totalPixels*0.025),high=percentile(totalPixels*0.975),range=Math.max(1,high-low);
  histogram.fill(0);
  for(let i=0;i<pixels.length;i+=4){
   let value=Math.max(0,Math.min(255,Math.round((pixels[i]-low)*255/range)));
   value=Math.max(0,Math.min(255,Math.round(128+(value-128)*1.18)));
   pixels[i]=pixels[i+1]=pixels[i+2]=value;
   histogram[value]++;
  }
  grayContext.putImageData(image,0,0);
  const thresholdCanvas=document.createElement("canvas");thresholdCanvas.width=width;thresholdCanvas.height=height;
  const thresholdContext=thresholdCanvas.getContext("2d",{willReadFrequently:true});
  const thresholdImage=thresholdContext.createImageData(width,height),targetPixels=thresholdImage.data;
  let weightedSum=0,backgroundSum=0;
  for(let i=0;i<256;i++)weightedSum+=i*histogram[i];
  let backgroundWeight=0,maximumVariance=-1,threshold=160;
  for(let i=0;i<256;i++){
   backgroundWeight+=histogram[i];if(!backgroundWeight)continue;
   const foregroundWeight=totalPixels-backgroundWeight;if(!foregroundWeight)break;
   backgroundSum+=i*histogram[i];
   const meanBackground=backgroundSum/backgroundWeight;
   const meanForeground=(weightedSum-backgroundSum)/foregroundWeight;
   const variance=backgroundWeight*foregroundWeight*(meanBackground-meanForeground)**2;
   if(variance>maximumVariance){maximumVariance=variance;threshold=i}
  }
  for(let i=0;i<pixels.length;i+=4){
   const value=pixels[i]>threshold?255:0;
   targetPixels[i]=targetPixels[i+1]=targetPixels[i+2]=value;targetPixels[i+3]=255;
  }
  thresholdContext.putImageData(thresholdImage,0,0);
  if(typeof bitmap.close==="function")bitmap.close();
  return {color,gray,binary:thresholdCanvas};
 });
}
function scoreReceiptCandidate(parsed,confidence){
 const sum=parsed.products.reduce((total,item)=>total+item.lineTotal,0);
 const mismatch=parsed.totalRecognized?Math.abs(sum-parsed.total):0;
 return (Number(confidence)||0)*0.25+parsed.products.length*18+(parsed.merchantRecognized?8:0)+(parsed.dateRecognized?5:0)+(parsed.totalRecognized?10:0)-Math.min(mismatch*0.25,18)-parsed.warnings.length*2;
}
function openPurchaseEditor(data={}){
 const form=$("purchaseForm");form.reset();purchaseOcrRaw=data.raw||"";purchaseScanSource=data.source||(purchaseOcrRaw?"ocr":"manual");
 purchaseDraftItems=Array.isArray(data.products)&&data.products.length?data.products.map(p=>({...p})):[{name:"",quantity:1,unit:"UN",unitPrice:0,lineTotal:0}];
 form.elements.merchant.value=data.merchant||"";form.elements.date.value=data.date||today();form.elements.total.value=data.total>0?Number(data.total).toFixed(2):"";
 form.elements.category.value="Supermercado";form.elements.payment.value=data.payment||"Pix";
 $("purchaseOcrRaw").textContent=purchaseOcrRaw||"Nenhum texto extraído.";$("purchaseEditorPanel").hidden=false;renderPurchaseDraftItems();
 $("purchaseEditorPanel").scrollIntoView({behavior:"smooth",block:"start"});
}
function renderPurchaseDraftItems(){
 $("purchaseItemsEditor").innerHTML=purchaseDraftItems.map((item,index)=>'<div class="purchase-edit-row" data-purchase-row="'+index+'"><div class="purchase-edit-top"><b>Produto '+(index+1)+'</b><button type="button" class="text-danger" data-purchase-remove="'+index+'">Remover</button></div>'+(item.needsReview?'<small class="purchase-review-warning">Conferir este produto: '+safe(item.reviewReason||"A IA não identificou todos os campos com segurança.")+'</small>':'')+'<label>Nome do produto<input type="text" maxlength="100" data-purchase-field="name" value="'+safe(item.name||"")+'" placeholder="Ex.: Arroz tipo 1 5 kg"></label><div class="purchase-edit-grid"><label>Quantidade<input type="number" min="0.001" step="0.001" data-purchase-field="quantity" value="'+safe(item.quantity??1)+'"></label><label>Unidade<input type="text" maxlength="12" data-purchase-field="unit" value="'+safe(item.unit||"UN")+'" placeholder="UN, KG, L"></label><label>Preço por unidade (R$)<input type="number" min="0" step="0.0001" data-purchase-field="unitPrice" value="'+safe(item.unitPrice??0)+'"></label><label>Total do item (R$)<input type="number" min="0" step="0.01" data-purchase-field="lineTotal" value="'+safe(item.lineTotal??0)+'" readonly></label></div></div>').join("");
}
function updatePurchaseDraftField(event){
 const field=event.target.dataset.purchaseField,row=event.target.closest("[data-purchase-row]");
 if(!field||!row)return;
 const item=purchaseDraftItems[Number(row.dataset.purchaseRow)];if(!item)return;
 item[field]=field==="name"||field==="unit"?event.target.value:Number(event.target.value);
 if(field==="quantity"||field==="unitPrice"){item.lineTotal=Number((Number(item.quantity||0)*Number(item.unitPrice||0)).toFixed(2));const totalField=row.querySelector('[data-purchase-field="lineTotal"]');if(totalField)totalField.value=item.lineTotal.toFixed(2)}
}
function addPurchaseDraftRow(item={}){
 purchaseDraftItems.push({name:item.name||"",quantity:Number(item.quantity||1),unit:item.unit||"UN",unitPrice:Number(item.unitPrice||0),lineTotal:Number(item.lineTotal||0)});
 renderPurchaseDraftItems();
}
function renderPurchaseProductSearch(){
 const query=normalizeProductName($("purchaseSearch").value);
 if(!query){$("purchaseProductResults").innerHTML='<p class="muted">Digite o nome de um produto para consultar o último preço e o histórico.</p>';return}
 const grouped=new Map();
 for(const purchase of purchases){for(const product of purchase.products||[]){
  const normalized=normalizeProductName(product.name);if(!normalized.includes(query))continue;
  const key=normalized+"|"+String(product.unit||"UN").toUpperCase();
  if(!grouped.has(key))grouped.set(key,{name:product.name,unit:product.unit||"UN",history:[]});
  grouped.get(key).history.push({id:Number(purchase.id)||0,date:purchase.date,merchant:purchase.merchant,price:Number(product.unitPrice||0)});
 }}
 const results=[...grouped.values()].map(group=>({...group,history:group.history.sort((a,b)=>b.date.localeCompare(a.date)||b.id-a.id)})).sort((a,b)=>a.name.localeCompare(b.name,"pt-BR"));
 if(!results.length){$("purchaseProductResults").innerHTML='<p class="muted">Nenhum produto encontrado. Confira a escrita ou registre uma nova compra.</p>';return}
 $("purchaseProductResults").innerHTML=results.map(group=>{
  const last=group.history[0],previous=group.history[1],delta=previous?last.price-previous.price:0,pct=previous&&previous.price?delta/previous.price*100:0;
  const variation=previous?'<span class="'+(delta>0?"negative":delta<0?"positive":"muted")+'">'+(delta>0?"+":"")+money(delta)+' ('+(pct>0?"+":"")+pct.toFixed(1)+'%)</span>':'<span class="muted">Sem compra anterior</span>';
  return '<article class="product-price-card"><div class="product-price-head"><div><b>'+safe(group.name)+'</b><small>'+safe(group.unit)+' · '+group.history.length+' compra(s)</small></div><strong>'+money(last.price)+'</strong></div><div class="product-price-meta"><span>Último preço · '+dateFmt(last.date)+'</span>'+variation+'</div><div class="product-price-meta"><span>Estabelecimento: '+safe(last.merchant)+'</span></div><details><summary>Ver histórico de preços</summary><div class="purchase-price-history">'+group.history.map(h=>'<div><span>'+dateFmt(h.date)+' · '+safe(h.merchant)+'</span><b>'+money(h.price)+'</b></div>').join("")+'</div></details></article>';
 }).join("");
}
function renderPurchaseHistory(){
 const sorted=[...purchases].sort((a,b)=>b.date.localeCompare(a.date)||Number(b.id)-Number(a.id));
 if(!sorted.length){$("purchaseHistory").innerHTML='<p class="muted">Nenhuma compra registrada ainda.</p>';return}
 $("purchaseHistory").innerHTML=sorted.slice(0,30).map(p=>'<article class="purchase-history-card"><div class="purchase-history-main"><div><b>'+safe(p.merchant)+'</b><small>'+dateFmt(p.date)+' · '+(p.products||[]).length+' produto(s)</small></div><strong>'+money(p.total)+'</strong></div><div class="purchase-history-footer"><span>'+safe(p.payment||"Pagamento não informado")+'</span><button type="button" class="text-danger" data-purchase-delete="'+p.id+'">Excluir compra</button></div></article>').join("");
}
async function renderPurchasePage(){purchases=await getAll("purchases");renderPurchaseHistory();renderPurchaseProductSearch()}
async function loadTesseract(){
 if(window.Tesseract)return window.Tesseract;if(tesseractLoading)return tesseractLoading;
 tesseractLoading=new Promise((resolve,reject)=>{
  const script=document.createElement("script");script.src="https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/tesseract.min.js";script.async=true;
  script.onload=()=>window.Tesseract?resolve(window.Tesseract):reject(new Error("A biblioteca de leitura não foi carregada."));
  script.onerror=()=>reject(new Error("Não foi possível carregar o leitor de notas. Confira sua conexão com a internet."));
  document.head.appendChild(script);
 }).finally(()=>{tesseractLoading=null});
 return tesseractLoading;
}
async function fileToDataUrl(blob){
 return new Promise((resolve,reject)=>{
  const reader=new FileReader();
  reader.onload=()=>resolve(String(reader.result||""));
  reader.onerror=()=>reject(new Error("Não foi possível preparar a imagem da nota."));
  reader.readAsDataURL(blob);
 });
}
async function prepareImageForAi(file){
 const bitmap=typeof createImageBitmap==="function"?await createImageBitmap(file):await new Promise((resolve,reject)=>{
  const image=new Image(),url=URL.createObjectURL(file);
  image.onload=()=>{URL.revokeObjectURL(url);resolve(image)};
  image.onerror=()=>{URL.revokeObjectURL(url);reject(new Error("Não foi possível abrir a fotografia."))};
  image.src=url;
 });
 const scale=Math.min(1,2200/Math.max(bitmap.width,bitmap.height));
 const canvas=document.createElement("canvas");
 canvas.width=Math.max(1,Math.round(bitmap.width*scale));
 canvas.height=Math.max(1,Math.round(bitmap.height*scale));
 const context=canvas.getContext("2d");
 if(!context)throw new Error("O navegador não conseguiu preparar a imagem.");
 context.imageSmoothingEnabled=true;context.imageSmoothingQuality="high";
 context.drawImage(bitmap,0,0,canvas.width,canvas.height);
 if(typeof bitmap.close==="function")bitmap.close();
 const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/jpeg",0.88));
 if(!blob)throw new Error("Não foi possível compactar a fotografia.");
 if(blob.size>5*1024*1024)throw new Error("A foto ainda ficou muito grande. Tire outra foto mais próxima da nota.");
 return fileToDataUrl(blob);
}
async function analyzeReceiptWithAi(file,endpoint){
 $("purchaseOcrStatus").textContent="Preparando fotografia para o agente de IA...";
 $("scanPurchaseBtn").disabled=true;
 let fallback=false;
 try{
  const image=await prepareImageForAi(file);
  $("purchaseOcrStatus").textContent="Agente de IA analisando a nota...";
  const base=endpoint.endsWith("/")?endpoint.slice(0,-1):endpoint;
  const response=await fetch(base+"/analyze",{
   method:"POST",
   headers:{"Content-Type":"application/json"},
   body:JSON.stringify({image})
  });
  let payload;
  try{payload=await response.json()}catch{throw new Error("O agente de IA retornou uma resposta inválida.")}
  if(!response.ok||!payload?.ok||!payload?.receipt)throw new Error(payload?.error||"Não foi possível analisar a nota.");
  const receipt=payload.receipt;
  const products=(Array.isArray(receipt.products)?receipt.products:[]).map(product=>({
   name:product.name||"",
   quantity:Number(product.quantity)>0?Number(product.quantity):1,
   unit:product.unit||"UN",
   unitPrice:Number(product.unitPrice)||0,
   lineTotal:Number(product.lineTotal)||0,
   needsReview:Boolean(product.needsReview),
   reviewReason:product.reviewReason||""
  }));
  const warnings=Array.isArray(receipt.warnings)?receipt.warnings:[];
  openPurchaseEditor({
   merchant:receipt.merchant||"",
   date:receipt.date||today(),
   total:Number(receipt.total)||0,
   payment:receipt.payment||"Pix",
   products,
   source:"ai",
   raw:JSON.stringify({leitura:"IA visual Cloudflare",avisos:warnings,modelo:receipt.model||"Llama 4 Scout"},null,2)
  });
  $("purchaseOcrStatus").textContent="IA identificou "+products.length+" produto(s). "+(warnings.length?warnings.join(" "):"Confira todos os campos antes de salvar.");
  if(warnings.length)toast("A IA concluiu. Existem campos que precisam de conferência.");
 }catch(error){
  console.error("Falha no agente de IA:",error);
  $("purchaseOcrStatus").textContent="IA indisponível: "+(error?.message||"erro na leitura.");
  fallback=confirm("Não foi possível usar o agente de IA. Deseja tentar o leitor local como alternativa?");
 }finally{
  $("scanPurchaseBtn").disabled=false;
  $("purchasePhoto").value="";
 }
 if(fallback)await readPurchasePhotoWithTesseract(file);
}
async function readPurchasePhoto(file){
 if(!file||!file.type.startsWith("image/")){toast("Selecione uma foto da nota em formato de imagem.");return}
 if(file.size>15*1024*1024){toast("A imagem é muito grande. Escolha uma foto de até 15 MB.");return}
 const endpoint=String(await getSetting("purchaseAiEndpoint")||"").trim();
 if(endpoint)return analyzeReceiptWithAi(file,endpoint);
 return readPurchasePhotoWithTesseract(file);
}
async function readPurchasePhotoWithTesseract(file){
 if(!file||!file.type.startsWith("image/")){toast("Selecione uma foto da nota em formato de imagem.");return}
 if(file.size>15*1024*1024){toast("A imagem é muito grande. Escolha uma foto de até 15 MB.");return}
 $("purchaseOcrStatus").textContent="Preparando a imagem para melhorar a leitura...";
 $("scanPurchaseBtn").disabled=true;
 let worker;
 try{
  const api=await loadTesseract();
  const variants=await prepareReceiptImageVariants(file);
  worker=await api.createWorker("por",1,{logger:message=>{
   if(message.status==="recognizing text")$("purchaseOcrStatus").textContent="Reconhecendo a nota: "+Math.round((message.progress||0)*100)+"%";
   else if(message.status)$("purchaseOcrStatus").textContent="Preparando leitor: "+message.status+"...";
  }});
  const modes=[
   {image:variants.gray,mode:api.PSM?.SINGLE_COLUMN||"4",label:"colunas da nota"},
   {image:variants.binary,mode:api.PSM?.SPARSE_TEXT||"11",label:"texto separado"},
   {image:variants.color,mode:api.PSM?.SINGLE_BLOCK||"6",label:"leitura complementar"}
  ];
  let best=null;
  for(let index=0;index<modes.length;index++){
   const mode=modes[index];
   $("purchaseOcrStatus").textContent="Testando leitura "+(index+1)+" de "+modes.length+" ("+mode.label+")...";
   await worker.setParameters({tessedit_pageseg_mode:mode.mode,preserve_interword_spaces:"1",user_defined_dpi:"300"});
   const result=await worker.recognize(mode.image,{}, {blocks:true});
   const raw=result?.data?.text||"";
   if(raw.trim().length<8)continue;
   const parsed=parseReceiptText(raw);
   const confidence=Number(result?.data?.confidence||0);
   const score=scoreReceiptCandidate(parsed,confidence);
   if(!best||score>best.score)best={raw,parsed,confidence,score,label:mode.label};
  }
  if(!best)throw new Error("Não consegui ler texto suficiente. Tente outra foto, com a nota inteira, plana, bem iluminada e sem reflexos.");
  openPurchaseEditor({...best.parsed,raw:best.raw});
  const summary=best.parsed.products.length+" produto(s) sugerido(s) · confiança geral do OCR: "+Math.round(best.confidence)+"%.";
  const warnings=best.parsed.warnings.length?" "+best.parsed.warnings.join(" "):" Confira os dados antes de salvar.";
  $("purchaseOcrStatus").textContent=summary+warnings;
  if(best.parsed.warnings.length)toast("A leitura terminou. Alguns campos precisam de conferência.");
 }catch(error){
  console.error("Falha no OCR da nota:",error);
  $("purchaseOcrStatus").textContent=error?.message||"Não foi possível ler esta nota.";
 }finally{
  if(worker)try{await worker.terminate()}catch{}
  $("scanPurchaseBtn").disabled=false;
  $("purchasePhoto").value="";
 }
}
async function savePurchase(){
 const form=$("purchaseForm"),merchant=form.elements.merchant.value.trim()||"Estabelecimento não informado",date=form.elements.date.value||today(),total=Number(form.elements.total.value);
 const products=purchaseDraftItems.filter(p=>String(p.name||"").trim()).map(p=>({name:String(p.name).trim().slice(0,100),normalizedName:normalizeProductName(p.name),quantity:Number(p.quantity),unit:String(p.unit||"UN").trim().toUpperCase().slice(0,12)||"UN",unitPrice:Number(p.unitPrice),lineTotal:Number(p.lineTotal)}));
 if(!validDateKey(date)){toast("Informe uma data válida para a compra.");return}
 if(!(total>0)){toast("Informe o valor total da compra.");return}
 if(!products.length){toast("Adicione pelo menos um produto para criar o histórico de preços.");return}
 if(products.some(p=>!(p.quantity>0)||p.unitPrice<0||p.lineTotal<0)){toast("Confira quantidade e preços dos produtos.");return}
 const productsTotal=products.reduce((sum,p)=>sum+p.lineTotal,0);
 if(Math.abs(productsTotal-total)>0.02&&!confirm("A soma dos itens ("+money(productsTotal)+") está diferente do total da nota ("+money(total)+"). Pode haver desconto, acréscimo ou erro de leitura. Deseja salvar mesmo assim?"))return;
 const record={merchant,date,total,payment:form.elements.payment.value,category:form.elements.category.value,products,source:purchaseScanSource,createdAt:new Date().toISOString()};
 try{
  await withDBTransaction(["purchases","items"],"readwrite",tx=>new Promise((resolve,reject)=>{
   tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error||new Error("Não foi possível gravar a compra."));tx.onerror=()=>reject(tx.error||new Error("Não foi possível gravar a compra."));
   const purchaseStore=tx.objectStore("purchases"),itemsStore=tx.objectStore("items"),purchaseRequest=purchaseStore.add(record);
   purchaseRequest.onsuccess=()=>{
    const purchaseId=purchaseRequest.result;
    const expense={kind:"expense",description:"Compra - "+merchant.slice(0,55),amount:total,date,dueDate:date,status:"paid",category:record.category,classification:"variable",payment:record.payment,note:"Compra registrada pelo módulo Compras. Produtos vinculados: "+products.length+".",purchaseId,createdAt:record.createdAt};
    const expenseRequest=itemsStore.add(expense);
    expenseRequest.onsuccess=()=>{record.id=purchaseId;record.expenseId=expenseRequest.result;purchaseStore.put(record)};
   };
  }));
  await refreshData();form.reset();$("purchaseEditorPanel").hidden=true;purchaseDraftItems=[];purchaseOcrRaw="";
  $("purchaseOcrStatus").textContent="Compra salva. Uma despesa foi lançada e os preços foram atualizados.";
  $("purchaseSearch").value="";await render();renderAll();await renderPurchasePage();toast("Compra registrada e despesa lançada!");
 }catch(error){console.error("Falha ao salvar compra:",error);toast(error?.message||"Não foi possível salvar a compra.")}
}
async function deletePurchase(id){
 const purchase=purchases.find(p=>Number(p.id)===Number(id));if(!purchase)return;
 await withDBTransaction(["purchases","items"],"readwrite",tx=>new Promise((resolve,reject)=>{
  tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error||new Error("Não foi possível excluir a compra."));
  const purchaseStore=tx.objectStore("purchases"),itemsStore=tx.objectStore("items");purchaseStore.delete(Number(id));
  if(purchase.expenseId)itemsStore.delete(Number(purchase.expenseId));
  else{const cursor=itemsStore.openCursor();cursor.onsuccess=()=>{const current=cursor.result;if(!current)return;if(Number(current.value.purchaseId)===Number(id))current.delete();current.continue()}}
 }));
 await refreshData();await render();renderAll();await renderPurchasePage();
}
async function savePurchaseAiEndpoint(){
 const input=$("purchaseAiEndpoint");
 const entered=String(input.value||"").trim();
 const value=entered.endsWith("/")?entered.slice(0,-1):entered;
 if(!value){
  await putRecord("settings",{key:"purchaseAiEndpoint",value:""});
  $("purchaseOcrStatus").textContent="Agente de IA desativado. O leitor local será utilizado.";
  $("purchaseAiConfigStatus").textContent="Agente desativado.";
  toast("Agente de IA desativado.");return;
 }
 let parsed;
 try{parsed=new URL(value)}catch{$("purchaseAiConfigStatus").textContent="Informe um endereço HTTPS válido.";return}
 if(parsed.protocol!=="https:"||parsed.username||parsed.password||parsed.search||parsed.hash||parsed.pathname!=="/"){
  $("purchaseAiConfigStatus").textContent="Use somente o endereço HTTPS raiz do Worker, sem caminhos ou parâmetros.";
  return;
 }
 $("purchaseAiConfigStatus").textContent="Testando conexão com o agente de IA...";
 try{
  const response=await fetch(value+"/health",{method:"GET"});
  const health=await response.json();
  if(!response.ok||!health?.ok)throw new Error("O endereço não respondeu como um agente válido.");
 }catch(error){
  $("purchaseAiConfigStatus").textContent="Não foi possível conectar. Confira se o Worker já foi publicado e se o endereço está correto.";
  return;
 }
 await putRecord("settings",{key:"purchaseAiEndpoint",value});
 input.value=value;
 $("purchaseAiConfigStatus").textContent="Conexão confirmada. Agente de IA ativo neste dispositivo.";
 $("purchaseOcrStatus").textContent="Agente de IA conectado. As próximas notas serão analisadas pela IA visual.";
 toast("Agente de IA conectado!");
}
async function loadPurchaseAiEndpoint(){
 try{
  const endpoint=String(await getSetting("purchaseAiEndpoint")||"");
  $("purchaseAiEndpoint").value=endpoint;
  $("purchaseAiConfigStatus").textContent=endpoint?"Agente de IA configurado neste dispositivo.":"Cole aqui o endereço do Worker depois de publicá-lo na Cloudflare.";
 }catch(error){console.warn("Não foi possível carregar configuração do agente:",error)}
}
function setupPurchaseModule(){
 $("savePurchaseAiEndpoint").addEventListener("click",savePurchaseAiEndpoint);
 $("scanPurchaseBtn").addEventListener("click",()=>$("purchasePhoto").click());
 $("purchasePhoto").addEventListener("change",event=>{const selected=event.target.files?.[0];if(selected)readPurchasePhoto(selected)});
 $("manualPurchaseBtn").addEventListener("click",()=>{openPurchaseEditor();$("purchaseOcrStatus").textContent="Preencha os dados da compra e adicione os produtos manualmente."});
 $("addPurchaseProduct").addEventListener("click",()=>addPurchaseDraftRow());
 $("purchaseItemsEditor").addEventListener("input",updatePurchaseDraftField);$("purchaseItemsEditor").addEventListener("change",updatePurchaseDraftField);
 $("purchaseItemsEditor").addEventListener("click",event=>{const button=event.target.closest("[data-purchase-remove]");if(!button)return;purchaseDraftItems.splice(Number(button.dataset.purchaseRemove),1);if(!purchaseDraftItems.length)purchaseDraftItems=[{name:"",quantity:1,unit:"UN",unitPrice:0,lineTotal:0}];renderPurchaseDraftItems()});
 $("savePurchaseBtn").addEventListener("click",savePurchase);
 $("cancelPurchaseBtn").addEventListener("click",()=>{$("purchaseEditorPanel").hidden=true;purchaseDraftItems=[];purchaseOcrRaw=""});
 $("purchaseSearch").addEventListener("input",renderPurchaseProductSearch);
 $("purchaseHistory").addEventListener("click",async event=>{const button=event.target.closest("[data-purchase-delete]");if(!button)return;if(confirm("Excluir esta compra e a despesa vinculada? O histórico de preços destes itens também será removido."))await deletePurchase(button.dataset.purchaseDelete)});
}

/* Login local: PBKDF2 + SHA-256; a senha nunca é armazenada em texto puro. */
function toBase64(bytes){let binary="";bytes.forEach(b=>binary+=String.fromCharCode(b));return btoa(binary)}
function fromBase64(value){return Uint8Array.from(atob(value),c=>c.charCodeAt(0))}
async function hashPassword(password,salt){
 const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(password),"PBKDF2",false,["deriveBits"]);
 const bits=await crypto.subtle.deriveBits({name:"PBKDF2",salt,iterations:210000,hash:"SHA-256"},key,256);
 return toBase64(new Uint8Array(bits));
}
async function prepareAuth(){
 await loadPurchaseAiEndpoint();
 const saved=await getSetting("localAuth");firstAccess=!saved;
 $("authTitle").textContent=firstAccess?"Criar acesso":"Acessar Meu Controle";
 $("authMessage").textContent=firstAccess?"Defina seu nome e uma senha com pelo menos 8 caracteres. O acesso ficará protegido neste dispositivo.":"Olá, "+safe(saved.name)+". Digite sua senha para abrir seu controle financeiro.";
 $("nameWrap").hidden=!firstAccess;$("confirmWrap").hidden=!firstAccess;
 $("profileName").required=firstAccess;$("confirmPassword").required=firstAccess;
 $("authOverlay").hidden=false;document.body.classList.add("locked");
 $("password").value="";$("confirmPassword").value="";$("authError").textContent="";
}
async function submitAuth(e){
 e.preventDefault();
 const password=$("password").value;
 const submitButton=$("authForm").querySelector('button[type="submit"]');
 if(submitButton.disabled)return;
 if(password.length<8){$("authError").textContent="Use uma senha com pelo menos 8 caracteres.";return}
 submitButton.disabled=true;
 submitButton.textContent="Verificando...";
 $("authError").textContent="";
 try{
  if(!window.isSecureContext||!window.crypto||!crypto.subtle){
   throw new Error("O navegador não disponibilizou a criptografia necessária. Abra o aplicativo pelo endereço HTTPS no Safari ou Chrome.");
  }
  if(firstAccess){
   if(!$("profileName").value.trim()){$("authError").textContent="Informe seu nome.";return}
   if(password!==$("confirmPassword").value){$("authError").textContent="As senhas não coincidem.";return}
   const salt=crypto.getRandomValues(new Uint8Array(16));
   const hash=await hashPassword(password,salt);
   await putRecord("settings",{key:"localAuth",value:{name:$("profileName").value.trim(),salt:toBase64(salt),hash,createdAt:new Date().toISOString()}});
   firstAccess=false;
   $("authTitle").textContent="Acesso criado";
   $("authMessage").textContent="Acesso configurado. Carregando seus dados...";
   $("nameWrap").hidden=true;
   $("confirmWrap").hidden=true;
   $("profileName").required=false;
   $("confirmPassword").required=false;
  }else{
   const saved=await getSetting("localAuth");
   if(!saved||!saved.salt||!saved.hash){
    throw new Error("O registro de acesso local não foi encontrado ou está incompleto. Não apague os dados do navegador; precisamos recuperar o acesso sem perder seus lançamentos.");
   }
   const hash=await hashPassword(password,fromBase64(saved.salt));
   if(hash!==saved.hash){$("authError").textContent="Senha incorreta. Tente novamente.";return}
  }
  await refreshData();
  await render();
  $("authOverlay").hidden=true;
  document.body.classList.remove("locked");
  $("password").value="";
 }catch(err){
  console.error("Falha ao entrar no Meu Controle:",err);
  $("authError").textContent=err?.message||"Não foi possível abrir o aplicativo. Seus dados não foram apagados.";
 }finally{
  submitButton.disabled=false;
  submitButton.textContent="Continuar";
 }
}
function lockApp(){document.body.classList.add("locked");$("authOverlay").hidden=false;firstAccess=false;$("authTitle").textContent="Acessar Meu Controle";$("authMessage").textContent="Digite sua senha para continuar.";$("nameWrap").hidden=true;$("confirmWrap").hidden=true;$("profileName").required=false;$("confirmPassword").required=false;$("password").value="";$("authError").textContent="";}

$("authForm").addEventListener("submit",submitAuth);
setupPurchaseModule();
$("lockBtn").addEventListener("click",lockApp);
$("add").addEventListener("click",()=>{closeMenu();openTransactionForm()});
$("close").addEventListener("click",()=>$("formdlg").close());
$("form").addEventListener("submit",addTransaction);
document.querySelectorAll('input[name="kind"]').forEach(r=>r.addEventListener("change",e=>setupCategories(e.target.value)));
$("month").addEventListener("change",async e=>{month=e.target.value||thisMonth();await render()});
$("all").addEventListener("click",()=>{$("listdlg").showModal();renderAll()});
$("closeall").addEventListener("click",()=>$("listdlg").close());
$("filtermonth").addEventListener("change",renderAll);$("filtertype").addEventListener("change",renderAll);
$("searchTransactions").addEventListener("input",renderAll);
$("categoryForm").addEventListener("submit",addCustomCategory);

$("addRecurring").addEventListener("click",openRecurring);$("closeRecurring").addEventListener("click",()=>$("recurringdlg").close());
$("recurringForm").addEventListener("submit",saveRecurring);
$("addBudget").addEventListener("click",()=>openBudget());$("closeBudget").addEventListener("click",()=>$("budgetdlg").close());
$("budgetForm").addEventListener("submit",saveBudget);

$("addGoal").addEventListener("click",()=>openGoalForm());
$("closeGoal").addEventListener("click",()=>$("goalDialog").close());
$("goalForm").addEventListener("submit",saveGoal);
$("closeGoalContribution").addEventListener("click",()=>$("goalContributionDialog").close());
$("goalContributionForm").addEventListener("submit",addGoalContribution);

$("closereport").addEventListener("click",()=>$("reportdlg").close());
$("openReport").addEventListener("click",showReport);
$("export").addEventListener("click",exportBackup);
$("import").addEventListener("change",e=>{if(e.target.files[0])importBackup(e.target.files[0]);e.target.value=""});
const VIEW_LABELS={dashboard:"DASHBOARD",transactions:"LANÇAMENTOS",purchases:"COMPRAS E PREÇOS",bills:"CONTAS A PAGAR",budget:"ORÇAMENTO",categories:"CATEGORIAS",goals:"METAS FINANCEIRAS",recurring:"DESPESAS RECORRENTES",alerts:"ALERTAS FINANCEIROS",closing:"FECHAMENTO MENSAL",suggestions:"SUGESTÕES",data:"BACKUP E SEGURANÇA"};
function openMenu(){
 const overlay=$("menuOverlay");
 overlay.hidden=false;
 requestAnimationFrame(()=>overlay.classList.add("open"));
 document.body.classList.add("menu-open");
 $("menuToggle").setAttribute("aria-expanded","true");
}
function closeMenu(){
 const overlay=$("menuOverlay");
 overlay.classList.remove("open");
 document.body.classList.remove("menu-open");
 $("menuToggle").setAttribute("aria-expanded","false");
 window.setTimeout(()=>{overlay.hidden=true},180);
}
function switchView(name){
 const view=$("view-"+name);
 if(!view)return;
 document.querySelectorAll(".page-view").forEach(x=>x.classList.remove("active"));
 view.classList.add("active");
 document.querySelectorAll("[data-menu-view]").forEach(b=>b.classList.toggle("active",b.dataset.menuView===name));
 $("currentViewLabel").textContent=VIEW_LABELS[name]||"MEU CONTROLE";
 closeMenu();
 if(name==="closing")renderClosing();if(name==="purchases")renderPurchasePage();
 window.scrollTo({top:0,behavior:"smooth"});
}
$("openAlerts").addEventListener("click",()=>switchView("alerts"));
$("closingMonth").value=thisMonth();
$("closingMonth").addEventListener("change",renderClosing);
$("completeClosing").addEventListener("click",saveMonthlyClosing);
$("refreshClosing").addEventListener("click",saveMonthlyClosing);
$("reopenClosing").addEventListener("click",reopenMonthlyClosing);
$("printClosing").addEventListener("click",()=>window.print());
$("menuToggle").addEventListener("click",openMenu);
$("menuClose").addEventListener("click",closeMenu);
$("menuOverlay").addEventListener("click",e=>{if(e.target===$("menuOverlay"))closeMenu()});
document.querySelectorAll("[data-menu-view]").forEach(button=>button.addEventListener("click",()=>switchView(button.dataset.menuView)));
document.querySelector('[data-menu-action="reports"]').addEventListener("click",()=>{
 document.querySelectorAll("[data-menu-view]").forEach(b=>b.classList.remove("active"));
 closeMenu();showReport();
});
document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!$("menuOverlay").hidden)closeMenu()});
document.addEventListener("click",async e=>{
 const alertAction=e.target.closest("[data-alert-view]");if(alertAction){switchView(alertAction.dataset.alertView);return}
 const edit=e.target.closest("[data-edit]");if(edit){const record=items.find(x=>Number(x.id)===Number(edit.dataset.edit));if($("listdlg").open)$("listdlg").close();if(record)openTransactionForm(record);return}
 const favoriteToggle=e.target.closest("[data-favorite-toggle]");if(favoriteToggle){await toggleFavorite(favoriteToggle.dataset.favoriteToggle);return}
 const useFav=e.target.closest("[data-use-favorite]");if(useFav){useFavorite(useFav.dataset.useFavorite);return}
 const removeFav=e.target.closest("[data-remove-favorite]");if(removeFav){favorites=favorites.filter(x=>String(x.id)!==String(removeFav.dataset.removeFavorite));await putRecord("settings",{key:"favorites",value:favorites});await render();renderAll();toast("Favorito removido.");return}
 const categoryDelete=e.target.closest("[data-category-delete]");if(categoryDelete&&confirm("Excluir a categoria personalizada "+categoryDelete.dataset.categoryDelete+"?")){await removeCustomCategory(categoryDelete.dataset.categoryKind,categoryDelete.dataset.categoryDelete);return}
 const goalAdd=e.target.closest("[data-goal-add]");if(goalAdd){openGoalContribution(goalAdd.dataset.goalAdd);return}
 const goalDelete=e.target.closest("[data-goal-delete]");if(goalDelete&&confirm("Excluir esta meta? O histórico de contribuições dela também será removido.")){await deleteRecord("goals",goalDelete.dataset.goalDelete);goals=await getAll("goals");await render();toast("Meta excluída.");return}
 const suggestedBudget=e.target.closest("[data-suggest-budget]");if(suggestedBudget){openBudget(suggestedBudget.dataset.suggestBudget,Number(suggestedBudget.dataset.suggestAmount));return}
 const suggestedGoal=e.target.closest("[data-suggest-goal]");if(suggestedGoal){openGoalForm(Number(suggestedGoal.dataset.suggestGoal));return}
 const paid=e.target.closest("[data-paid]");if(paid){await markPaid(paid.dataset.paid);renderAll();return}
 const del=e.target.closest("[data-del]");if(del){const target=items.find(x=>Number(x.id)===Number(del.dataset.del));const message=target?.purchaseId?"Excluir esta despesa também removerá a compra e o histórico de preços dos produtos. Continuar?":"Excluir este lançamento?";if(confirm(message)){if(target?.purchaseId)await deletePurchase(target.purchaseId);else{await deleteRecord("items",del.dataset.del);items=await getAll("items");await render();renderAll()}toast("Lançamento excluído.");}return}
 const editBudget=e.target.closest("[data-budget-edit]");if(editBudget){openBudget(editBudget.dataset.budgetEdit);return}
 const removeBudget=e.target.closest("[data-budget-delete]");if(removeBudget&&confirm("Remover este limite mensal?")){await deleteRecord("budgets",removeBudget.dataset.budgetDelete);budgets=await getAll("budgets");await render();toast("Limite removido.");return}
 const toggle=e.target.closest("[data-recurring-toggle]");if(toggle){const r=recurrings.find(x=>Number(x.id)===Number(toggle.dataset.recurringToggle));if(r){r.active=!r.active;await putRecord("recurring",r);recurrings=await getAll("recurring");await render();toast(r.active?"Recorrência ativada.":"Recorrência pausada.");}return}
 const removeRec=e.target.closest("[data-recurring-delete]");if(removeRec&&confirm("Excluir este modelo recorrente? Os lançamentos já criados serão mantidos.")){await deleteRecord("recurring",removeRec.dataset.recurringDelete);recurrings=await getAll("recurring");await render();toast("Modelo recorrente excluído.");}
});
window.addEventListener("beforeinstallprompt",e=>{e.preventDefault();installPrompt=e;$("install").hidden=false});
$("install").addEventListener("click",async()=>{if(installPrompt){installPrompt.prompt();await installPrompt.userChoice;installPrompt=null}else toast("No iPhone: Safari > Compartilhar > Adicionar à Tela de Início")});
(async()=>{
 try{
  await ensureDB();
  await prepareAuth();
 }catch(err){
  console.error("Falha ao inicializar o Meu Controle:",err);
  document.body.classList.add("locked");
  $("authOverlay").hidden=false;
  $("authError").textContent=err?.message||"Não foi possível abrir o banco local do aplicativo. Seus dados não foram apagados.";
 }
 if("serviceWorker"in navigator&&location.protocol!=="file:"){
  navigator.serviceWorker.register("./sw.js").catch(err=>console.error("Falha ao atualizar o aplicativo:",err));
 }
})();