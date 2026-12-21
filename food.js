// Une enseigne est identifiée par le motif complet de la dépense.
export function storeName(value) {
  return typeof value==='string'
    ? value.normalize('NFC').replace(/[\u200B\u2060]/g,'').trim().replace(/\s+/gu,' ')
    : '';
}
export const storeKey=value=>storeName(value).toLocaleLowerCase('fr-FR');

// La clé est stable d'un appareil à l'autre, même en présence de points ou de barres obliques.
export function foodPath(name) {
  return 'enseignesNourriture/e_'+encodeURIComponent(storeKey(name)).replace(/\./g,'%2E');
}

const colors=['#25563e','#b18738','#647c85','#a55b3d','#738c44','#77566c','#27817c','#9e744f'];
const dateFormat=new Intl.DateTimeFormat('fr-FR',{day:'2-digit',month:'2-digit',year:'numeric'});
const compare=new Intl.Collator('fr-FR',{sensitivity:'base',numeric:true});
const $=id=>document.getElementById(id);
function element(tag,cls,text) {
  const node=document.createElement(tag);
  if(cls)node.className=cls;
  if(text!=null)node.textContent=text;
  return node;
}
function addName(map,value) {
  const name=storeName(value), key=storeKey(name);
  if(key && !map.has(key))map.set(key,name);
}
function total(rows) {
  return rows.reduce((sum,row)=>sum+row.cents,0);
}
function byMonth(rows) {
  const groups=new Map();
  for(const row of rows){
    if(!groups.has(row.month))groups.set(row.month,[]);
    groups.get(row.month).push(row);
  }
  return [...groups].sort(([a],[b])=>b.localeCompare(a));
}

export function mountFoodBudget({initialMonth,monthName,euro,tsToMonthISO,validMonth,favorites,save}) {
  const month=$('food-month'), all=$('food-all'), dialog=$('food-dialog');
  const search=$('food-search'), chooser=$('food-choose'), choices=$('food-choices');
  let period=initialMonth, lastMonth=period;
  let ready=false, saving=false;
  const known=new Map(), purchases=new Map(), selected=new Map();

  function inPeriod(key) {
    const rows=purchases.get(key)||[];
    return period ? rows.filter(row=>row.month===period) : rows;
  }
  function showMonth(value) {
    if(value && !validMonth(value))return;
    period=value;
    if(period)lastMonth=period;
    month.value=period;
    $('food-period-label').hidden=!!period;
    all.setAttribute('aria-pressed',String(!period));
    if(ready)render();
  }
  month.value=period;
  month.addEventListener('change',()=>showMonth(month.value));
  all.addEventListener('click',()=>showMonth(period?'':lastMonth));

  // Affichage en centimes signés. Les pointages concernent les remboursements entre personnes.
  function refresh(rows,stored) {
    known.clear();
    purchases.clear();
    selected.clear();
    for(const name of Object.values(stored||{}))addName(selected,name);
    for(const row of rows){
      const key=storeKey(row.description);
      const month=row.budgetMonth||tsToMonthISO(row.date);
      const cents=row.purchaseId ? row.amount : Math.round(row.montant*100)*(row.remboursement?-1:1);
      if(!key || !validMonth(month) || !Number.isSafeInteger(cents))continue;
      addName(known,row.description);
      if(!purchases.has(key))purchases.set(key,[]);
      purchases.get(key).push({month,cents,date:row.date,payer:row.payeur,comment:row.commentaire});
    }
    ready=true;
    chooser.disabled=false;
    render();
  }

  function unavailable(message) {
    ready=false;
    if(dialog.open)dialog.close();
    known.clear();
    purchases.clear();
    selected.clear();
    chooser.disabled=true;
    chooser.textContent='Choisir les enseignes';
    $('food-results').hidden=true;
    $('food-status').textContent=message;
    for(const id of ['food-total','food-stores','food-trend','food-choices'])$(id).replaceChildren();
  }

  function render() {
    const list=$('food-stores');
    const opened=new Set([...list.querySelectorAll('details[open]')].map(d=>d.dataset.store));
    list.replaceChildren();
    $('food-trend').replaceChildren();
    chooser.textContent=selected.size ? 'Enseignes ('+selected.size+')' : 'Choisir les enseignes';
    $('food-results').hidden=!selected.size;
    $('food-status').textContent=selected.size?'':'Choisis les enseignes dont tu veux suivre les achats.';
    if(!selected.size)return;
    const stores=[...selected].sort((a,b)=>compare.compare(a[1],b[1])).map(([key,name],i)=>{
      const rows=inPeriod(key);
      return {key,name,rows,amount:total(rows),color:colors[i%colors.length]};
    });
    const rows=stores.flatMap(store=>store.rows);
    const sum=total(rows);
    $('food-caption').textContent=period?monthName(period):'Tous les mois';
    $('food-total').textContent=euro(sum);
    const credits=rows.filter(row=>row.cents<0).length;
    const n=rows.length-credits;
    $('food-count').textContent=rows.length?n+' achat'+(n>1?'s':'')+
      (credits?' · '+credits+' avoir'+(credits>1?'s':''):''):'Aucun achat';

    // Pas de secteurs négatifs. Les avoirs nets restent lisibles en barres signées.
    const ring=$('food-ring'), parts=[];
    if(sum>0 && stores.every(store=>store.amount>=0)){
      let start=0;
      for(const store of stores){
        if(!store.amount)continue;
        parts.push(store.color+' '+start*100/sum+'% '+(start+store.amount)*100/sum+'%');
        start+=store.amount;
      }
    }
    ring.style.background=parts.length?'conic-gradient('+parts.join(',')+')':'';
    const months=byMonth(rows);
    $('food-months').hidden=!!period || !months.length;
    if(!period && months.length){
      const max=Math.max(1,...months.map(([,items])=>Math.abs(total(items))));
      for(const [date,items] of months){
        const amount=total(items);
        const button=element('button','food-bar');
        button.type='button';
        button.dataset.foodMonth=date;
        button.append(element('span','',monthName(date)),element('strong','',euro(amount)),bar(amount,max));
        button.addEventListener('click',()=>{
          showMonth(date);
          chooser.focus({preventScroll:true});
          $('food-title').scrollIntoView({block:'start'});
        });
        $('food-trend').append(button);
      }
    }
    const max=Math.max(1,...stores.map(s=>Math.abs(s.amount)));
    for(const store of stores.sort((a,b)=>b.amount-a.amount)){
      const details=element('details','food-store');
      details.dataset.store=store.key;
      details.style.setProperty('--store-color',store.color);
      const header=element('summary');
      header.append(element('span','food-name',store.name),element('strong','',euro(store.amount)));
      if(!parts.length && store.amount)header.append(bar(store.amount,max));
      const body=element('div','food-purchases');
      details.append(header,body);
      // Seul le détail demandé est construit, même sur plusieurs années.
      const fill=()=>{
        if(!details.open || body.childElementCount)return;
        if(!store.rows.length)body.append(element('p','','Aucun achat sur cette période.'));
        for(const [date,items] of byMonth(store.rows)){
          if(!period){
            const subtitle=element('div','food-subtotal');
            subtitle.append(element('span','',monthName(date)),element('strong','',euro(total(items))));
            body.append(subtitle);
          }
          for(const row of items){
            const line=element('div','food-receipt');
            const title=dateFormat.format(row.date)+' · '+(row.payer||'Payeur inconnu')+(row.cents<0?' · Avoir':'');
            line.append(element('span','',title),element('strong','',euro(row.cents)));
            if(row.comment)line.append(element('small','',row.comment));
            body.append(line);
          }
        }
      };
      details.addEventListener('toggle',fill);
      details.open=opened.has(store.key);
      fill();
      list.append(details);
    }
  }

  function bar(value,max){
    const track=element('span','food-track'), fill=element('span');
    fill.style.width=Math.abs(value)*100/max+'%';
    if(value<0)fill.className='is-credit';
    track.append(fill);
    track.setAttribute('aria-hidden','true');
    return track;
  }

  // Un brouillon évite d'écrire une préférence à chaque case cochée.
  let initial, draft, catalog;
  function preview(){
    const amount=[...draft.keys()].reduce((sum,key)=>sum+total(inPeriod(key)),0);
    $('food-preview').textContent=draft.size+' enseigne'+(draft.size>1?'s':'')+' · '+euro(amount);
  }
  function renderChoices(){
    const filter=storeKey(search.value);
    const rows=[...catalog].filter(([key])=>key.includes(filter));
    rows.sort(([a,nameA],[b,nameB])=>Number(initial.has(b))-Number(initial.has(a))||compare.compare(nameA,nameB));
    choices.replaceChildren();
    for(const [key,name] of rows){
      const option=element('label','food-option');
      const box=element('input');
      box.type='checkbox';
      box.checked=draft.has(key);
      box.value=key;
      box.addEventListener('change',()=>{
        if(box.checked)draft.set(key,name);
        else draft.delete(key);
        preview();
      });
      option.append(box,element('span','',name),element('strong','',euro(total(inPeriod(key)))));
      choices.append(option);
    }
    if(filter && !catalog.has(filter)){
      const name=storeName(search.value);
      const create=element('button','food-new','+ Inclure « '+name+' »');
      create.type='button';
      create.addEventListener('click',()=>{
        addName(catalog,name);
        addName(draft,name);
        renderChoices();
        preview();
      });
      choices.append(create);
    }
    if(!choices.childElementCount)choices.append(element('p','','Saisis le nom d’une première enseigne.'));
    choices.scrollTop=0;
  }
  chooser.addEventListener('click',()=>{
    if(!ready||saving)return;
    initial=new Map(selected);
    draft=new Map(selected);
    catalog=new Map(selected);
    for(const name of favorites())addName(catalog,name);
    for(const name of known.values())addName(catalog,name);
    search.value='';
    $('food-error').textContent='';
    renderChoices();
    preview();
    dialog.showModal();
  });
  search.addEventListener('input',renderChoices);
  $('food-close').addEventListener('click',()=>dialog.close());
  dialog.addEventListener('cancel',e=>{if(saving)e.preventDefault();});
  $('food-save').addEventListener('click',async()=>{
    if(!ready||saving)return;
    const patch={};
    for(const [key,name] of draft)if(!initial.has(key))patch[foodPath(name)]=name;
    for(const [key,name] of initial)if(!draft.has(key))patch[foodPath(name)]=null;
    if(!Object.keys(patch).length){dialog.close();return;}
    saving=true;
    dialog.querySelectorAll('button,input').forEach(el=>el.disabled=true);
    $('food-error').textContent='';
    try{
      await save(patch);
      dialog.close();
    }catch{
      $('food-error').textContent='Sélection non enregistrée. Vérifie ta connexion puis réessaie.';
    }finally{
      dialog.querySelectorAll('button,input').forEach(el=>el.disabled=false);
      saving=false;
    }
  });
  return {refresh,unavailable,showMonth,includes:name=>selected.has(storeKey(name))};
}
