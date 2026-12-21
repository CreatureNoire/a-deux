import { createAccountsStore } from './firebase.js';
import { mountFoodBudget, storeName, storeKey, foodPath } from './food.js';

// A new mode gets fresh controls and listeners. Late callbacks stay with their own session.
const templates = ['login-overlay', 'app-content'].map(id => document.getElementById(id).cloneNode(true));
let activeStore = null;
// Only expose reload safety flags; account contents stay in the store.
window.ADeuxReloadState = () => ({
  ready: Boolean(activeStore),
  pendingWrites: activeStore?.pendingWrites || 0,
  temporaryData: Boolean(activeStore?.memoryOnly && Object.keys(activeStore.exportLocal()).length)
});
let epoch = 0;
let disposeSession = () => {};

async function bootAccounts(local = false, credentials = null) {
  const thisEpoch = ++epoch;
  activeStore = null;
  disposeSession();
  disposeSession = () => {};
  const isCurrent = () => thisEpoch === epoch;
  if (thisEpoch > 1) {
    for (const template of templates) {
      document.getElementById(template.id).replaceWith(template.cloneNode(true));
    }
  }

  const loginOverlay = document.getElementById('login-overlay');
  const appContent = document.getElementById('app-content');
  const loginForm = document.getElementById('login-box');
  const loginButton = document.getElementById('login-btn');
  const emailInput = document.getElementById('login-email');
  const passwordInput = document.getElementById('login-password');
  const loginError = document.getElementById('login-error');
  const sessionNote = document.getElementById('session-note');
  let submitLogin;
  document.body.classList.toggle('local-mode', local);
  document.getElementById('local-preview-btn').addEventListener('click', () => bootAccounts(true));
  loginForm.addEventListener('submit', event => {
    event.preventDefault();
    if (submitLogin) submitLogin();
    else loginError.textContent = 'Connexion en cours…';
  });
  loginButton.disabled = true;
  if (credentials) {
    emailInput.value = credentials.email;
    passwordInput.value = credentials.password;
  }
  function onStatus(message, isError = false, state = '') {
    if (!isCurrent()) return;
    sessionNote.classList.toggle('is-connected', state === 'connected' && !isError);
    sessionNote.textContent = message;
    sessionNote.classList.toggle('is-error', isError);
  }

  let store;
  try {
    store = await createAccountsStore({ local, isCurrent, onStatus });
  } catch (error) {
    if (!isCurrent()) return;
    loginError.textContent = 'Connexion indisponible. Réessaie avec Internet ou ouvre une session locale.';
    loginButton.disabled = false;
    submitLogin = () => bootAccounts(false, { email: emailInput.value.trim(), password: passwordInput.value });
    return;
  }
  if (!isCurrent()) {
    store.dispose();
    return;
  }
  activeStore = store;
  disposeSession = () => store.dispose();
  const { db, auth, ref, push, onValue, update, remove, onAuthStateChanged,
    signInWithEmailAndPassword, signOut } = store;

  async function submitOnce(button, action) {
    if (button.disabled) return;
    button.disabled = true;
    try {
      await action();
    } catch (error) {
      onStatus('Enregistrement impossible. Vérifie ta connexion ou l’espace disponible sur cet appareil.', true);
    } finally {
      button.disabled = false;
    }
  }

  const facturesRef         = ref(db, 'factures');
  const depensesRef         = ref(db, 'depenses');
  const salairesRef         = ref(db, 'salaires');
  const libellesFacturesRef = ref(db, 'libellesFactures');
  const libellesDepensesRef = ref(db, 'libellesDepenses');

  let facturesCache = {};
  let depensesCache = {};
  let rawExpenses = {}, rawBudget = {};
  let expenseReadFailed=false, budgetReadFailed=false;
  function accountWaitMessage(){
    return expenseReadFailed || budgetReadFailed ?
      'Récapitulatif indisponible. Vérifie l’accès au budget et aux dépenses.' :
      'Chargement du budget et des dépenses…';
  }
  // Les anciennes valeurs texte « false » et « 0 » ne sont pas des règlements.
  function paymentRecords(data) {
    const records = {};
    for (const [id,item] of Object.entries(data || {})) {
      if (!item || typeof item !== 'object') continue;
      const paid = item.paye;
      records[id] = {...item, paye:paid === true || paid === 1 || paid === 'true' || paid === '1'};
    }
    return records;
  }
  let depensesLoaded = false, individualPaidBusy = false;
  let libellesFacturesCache = {};
  let libellesDepensesCache = {};
  let salaires = { jason: 0, aurore: 0 };
  let moisFiltre = todayMonthISO();
  // Filtre d'affichage indépendant des pointages et des salaires.
  const excludedMonths=new Set();
  const expenseMonth=row=>row.budgetMonth||tsToMonthISO(row.date);
  function selectedRows(month){
    const rows=paidRowsFor(month);
    return month || !excludedMonths.size ? rows : rows.filter(row=>!excludedMonths.has(expenseMonth(row)));
  }
  function expensePeriodLabel(){
    if(moisFiltre)return monthName(moisFiltre);
    if(!excludedMonths.size)return 'Tous les mois';
    const included=[...new Set(selectedRows('').map(expenseMonth))];
    if(!included.length)return 'Aucun mois sélectionné';
    if(included.length===1)return monthName(included[0]);
    return included.length+' mois sélectionnés';
  }
  let salaryMonth = moisFiltre, salaryDirty = false, salarySaving = false;
  let unsubFact = null, unsubDep = null, unsubSal = null,
      unsubLibFact = null, unsubLibDep = null;

  // ===== Helpers =====
  function todayISO() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  }
  function todayMonthISO() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
  }
  function dateISOtoTimestamp(dateStr) {
    if (!dateStr) return Date.now();
    const [y, m, d] = dateStr.split('-').map(Number);
    const now = new Date();
    return new Date(y, m-1, d, now.getHours(), now.getMinutes(), now.getSeconds()).getTime();
  }
  function tsToDateISO(ts) {
    const d = new Date(ts);
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  }
  function tsToMonthISO(ts) {
    const d = new Date(ts);
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
  }
  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[m]);
  }

  // Les identifiants des onglets restent stables : personnalisation d'affichage uniquement.
  const TAB_PREFS_KEY='comptes-jason-aurore-onglets-v1';
  const tabDefaults=[{id:'factures',name:'Factures maison'},{id:'budget',name:'Budget mensuel'},{id:'prets',name:'Prêts'},{id:'depenses',name:'Dépenses'}];
  const tabNames=new Map(tabDefaults.map(t=>[t.id,t.name]));
  const tabBar=document.querySelector('.tabs');
  const tabSettings=document.getElementById('tab-settings-panel');
  const tabSettingsToggle=document.getElementById('tab-settings-toggle');
  const tabSettingsStatus=document.getElementById('tab-settings-status');
  let tabPreferences, tabDraft, tabPrefsTransient=false;
  function normaliseTabs(value){
    const result=[],seen=new Set();
    if(Array.isArray(value))for(const t of value){if(t&&tabNames.has(t.id)&&!seen.has(t.id)){const name=typeof t.name==='string'?t.name.trim():'';result.push({id:t.id,name:name&&name.length<=40?name:tabNames.get(t.id)});seen.add(t.id);}}
    for(const t of tabDefaults)if(!seen.has(t.id))result.push({...t});
    return result;
  }
  try{tabPreferences=normaliseTabs(window.accountsTabSessionPreferences||JSON.parse(localStorage.getItem(TAB_PREFS_KEY)||'null'));tabPrefsTransient=!!window.accountsTabSessionTransient;}
  catch(_){tabPreferences=normaliseTabs(window.accountsTabSessionPreferences);tabPrefsTransient=true;}
  function applyTabPreferences(){
    for(const item of tabPreferences){
      const button=tabBar.querySelector('[data-tab="'+item.id+'"]');
      if(!button)continue;
      const label = button.querySelector('[data-tab-label]') || button;
      label.textContent = item.name;
      button.title = item.name;
      tabBar.appendChild(button);
      document.querySelectorAll('[data-tab-name="'+item.id+'"]').forEach(n=>n.textContent=item.name);
    }
  }
  function tabPreferenceMessage(text,error=false){tabSettingsStatus.textContent=text;tabSettingsStatus.classList.toggle('is-error',error);}
  function renderTabDraft(){
    const list=document.getElementById('tab-settings-list');list.replaceChildren();
    tabDraft.forEach((item,index)=>{
      const row=document.createElement('div');row.className='tab-settings-row';row.dataset.tabSetting=item.id;
      row.innerHTML='<span class="tab-settings-index">'+(index+1)+'</span><label for="tab-name-'+item.id+'">'+escapeHtml(tabNames.get(item.id))+'<input type="text" id="tab-name-'+item.id+'" data-tab-name-input="'+item.id+'" maxlength="40" autocomplete="off" required></label><button type="button" data-tab-move="up" aria-label="Déplacer '+escapeHtml(item.name)+' vers la gauche" title="Avancer dans la barre d’onglets">↑</button><button type="button" data-tab-move="down" aria-label="Déplacer '+escapeHtml(item.name)+' vers la droite" title="Reculer dans la barre d’onglets">↓</button>';
      row.querySelector('input').value=item.name;
      row.querySelector('[data-tab-move="up"]').disabled=index===0;
      row.querySelector('[data-tab-move="down"]').disabled=index===tabDraft.length-1;
      list.appendChild(row);
    });
  }
  function openTabSettings(){
    tabDraft=tabPreferences.map(t=>({...t}));
    renderTabDraft();
    tabSettings.hidden=false;
    tabSettingsToggle.setAttribute('aria-expanded','true');
    tabPreferenceMessage(tabPrefsTransient?'Le navigateur bloque la sauvegarde des réglages. Les changements resteront valables pour cette session.':'');
    tabSettings.focus({preventScroll:true});
    const bounds=document.getElementById('tab-settings-title').getBoundingClientRect();
    if(bounds.top<0 || bounds.bottom>window.innerHeight)tabSettings.scrollIntoView({block:'start'});
  }
  function closeTabSettings(){tabSettings.hidden=true;tabSettingsToggle.setAttribute('aria-expanded','false');tabSettingsToggle.focus();}
  tabSettingsToggle.addEventListener('click',()=>{if(tabSettings.hidden)openTabSettings();else closeTabSettings();});
  document.getElementById('tab-settings-close').addEventListener('click',closeTabSettings);
  document.getElementById('tab-settings-cancel').addEventListener('click',closeTabSettings);
  tabSettings.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();closeTabSettings();}});
  document.getElementById('tab-settings-list').addEventListener('input',e=>{const id=e.target.dataset.tabNameInput;if(id){const item=tabDraft.find(t=>t.id===id);if(item)item.name=e.target.value;}});
  document.getElementById('tab-settings-list').addEventListener('click',e=>{
    const button=e.target.closest('[data-tab-move]');if(!button||button.disabled)return;
    const id=button.closest('[data-tab-setting]').dataset.tabSetting,index=tabDraft.findIndex(t=>t.id===id),next=index+(button.dataset.tabMove==='up'?-1:1);
    if(next<0||next>=tabDraft.length)return;
    [tabDraft[index],tabDraft[next]]=[tabDraft[next],tabDraft[index]];renderTabDraft();
    const row=document.querySelector('[data-tab-setting="'+id+'"]');
    const moved=row.querySelector('[data-tab-move="'+button.dataset.tabMove+'"]');
    (moved.disabled?row.querySelector('[data-tab-move]:enabled'):moved).focus();
    tabPreferenceMessage('Nouvel ordre préparé. Clique sur Enregistrer pour l’appliquer.');
  });
  document.getElementById('tab-settings-reset').addEventListener('click',()=>{tabDraft=tabDefaults.map(t=>({...t}));renderTabDraft();tabPreferenceMessage('Noms et ordre d’origine préparés. Clique sur Enregistrer pour les appliquer.');});
  document.getElementById('tab-settings-form').addEventListener('submit',e=>{
    e.preventDefault();
    // Lire les champs même si le navigateur les a remplis sans événement input.
    for(const t of tabDraft)t.name=document.getElementById('tab-name-'+t.id).value.trim();
    const empty=tabDraft.find(t=>!t.name||t.name.length>40);
    if(empty){tabPreferenceMessage('Chaque onglet doit avoir un nom de 1 à 40 caractères.',true);document.getElementById('tab-name-'+empty.id).focus();return;}
    const keys=tabDraft.map(t=>t.name.normalize('NFC').toLocaleLowerCase('fr-FR'));
    if(new Set(keys).size!==keys.length){tabPreferenceMessage('Choisis un nom différent pour chaque onglet.',true);return;}
    const next=tabDraft.map(t=>({...t}));
    try{localStorage.setItem(TAB_PREFS_KEY,JSON.stringify(next));tabPrefsTransient=false;}
    catch(_){tabPrefsTransient=true;}
    window.accountsTabSessionPreferences=next;window.accountsTabSessionTransient=tabPrefsTransient;tabPreferences=next;applyTabPreferences();
    tabPreferenceMessage(tabPrefsTransient?'Réglages appliqués pour cette session. Le navigateur empêche leur sauvegarde.':'Réglages enregistrés sur cet appareil.');
  });
  applyTabPreferences();

  // Mémoriser seulement l'affichage sur cet appareil, indépendamment des comptes.
  function setRecapOpen(button, open, persist=true) {
    const target=button.getAttribute('aria-controls');
    document.getElementById(target).hidden=!open;
    button.setAttribute('aria-expanded',String(open));
    button.textContent=open?'Réduire':'Afficher';
    button.setAttribute('aria-label',button.textContent+' '+button.dataset.recapToggle);
    if(persist)try{localStorage.setItem('a-deux:reduit:'+target,open?'0':'1');}catch{}
  }
  for(const button of appContent.querySelectorAll('[data-recap-toggle]')){
    let open=button.getAttribute('aria-expanded')!=='false';
    try{
      const saved=localStorage.getItem('a-deux:reduit:'+button.getAttribute('aria-controls'));
      if(saved!==null)open=saved!=='1';
    }catch{}
    setRecapOpen(button,open,false);
    button.addEventListener('click',()=>{
      const open=button.getAttribute('aria-expanded')!=='true';
      setRecapOpen(button,open);
      if(open && button.id==='budget-lines-toggle' && button.getBoundingClientRect().bottom>window.innerHeight/2){
        button.scrollIntoView({block:'center'});
      }
    });
  }

  // ===== ONGLETS =====
  document.querySelectorAll('.tab').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach(b => {
        b.classList.remove('active');
        b.removeAttribute('aria-current');
      });
      document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
      btn.classList.add('active');
      btn.setAttribute('aria-current', 'page');
      document.getElementById('tab-' + btn.dataset.tab).classList.add('active');
      document.dispatchEvent(new CustomEvent('accounts:tab', { detail: { tab: btn.dataset.tab } }));
    });
  });

// Montants du budget en centimes ; aucune écriture lors de la lecture d'un mois.
const BudgetModel = (() => {
  const validMonth = m => /^\d{4}-(0[1-9]|1[0-2])$/.test(m || '');
  const cents = v => v === '' || v == null ? null : Math.round(Number(v) * 100);
  const valueAt = (versions, month) => {
    const key = Object.keys(versions || {}).filter(k => validMonth(k) && k <= month).sort().pop();
    return key ? versions[key] : null;
  };
  function autoSetting(schedule, month) {
    if (!schedule) return null;
    const dates = Object.keys(schedule.periods || {}).filter(validMonth).sort();
    const current = dates.filter(date => date <= month).pop();
    let start = current;
    // Afficher le choix à venir sur la ligne d'origine, dès son enregistrement.
    if (schedule.origin === month && (!current || !schedule.periods[current].enabled)) {
      start = dates.find(date => date >= month && schedule.periods[date].enabled);
    }
    const setting = schedule.periods?.[start];
    return setting?.enabled ? {enabled:true, start, payeur:setting.payeur || null} : null;
  }
  function splitScheduleMonths(data) {
    const result = new Set();
    for (const schedule of Object.values(data.autoBudget || {})) {
      for (const month of Object.keys(schedule.periods || {})) if (validMonth(month)) result.add(month);
    }
    return [...result].sort();
  }
  function lines(data, month) {
    const m = data.months?.[month] || {}, result = [];
    const ids = new Set([...Object.keys(data.templates || {}), ...Object.keys(m.lines || {})]);
    for (const id of ids) {
      const template = data.templates?.[id], own = m.lines?.[id], override = m.overrides?.[id];
      // Un achat réel se trouve dans le détail mensuel. Il remplace une éventuelle
      // occurrence du même identifiant ce mois-ci, sans changer les autres mois.
      if (own?.budgetOnly === true) continue;
      const schedule = data.autoBudget?.[id];
      const setting = autoSetting(schedule, month);
      const effective = !!setting && setting.start <= month;
      const managed = !!schedule?.managedFrom && month >= schedule.managedFrom;
      const canRepeat = template && valueAt(template.repetition,month) !== false && (!managed || effective);
      const base = canRepeat ? valueAt(template.versions,month) : null;
      const recurring = !!canRepeat && (!own || (managed && effective)) && !!(override || base);
      const pendingOnly = !!schedule?.newSource && schedule.origin === month && !!setting && !effective;
      const firstOccurrence = pendingOnly ? data.months?.[setting.start]?.overrides?.[id] || valueAt(template?.versions,setting.start) : null;
      const line = firstOccurrence && firstOccurrence.active !== false ? firstOccurrence : recurring ? override || base : own;
      if (!line || line.active === false || line.budgetOnly === true) continue;
      const payeur = effective ? setting.payeur : null;
      result.push({...line, id, recurring, overridden:recurring && !!override, autoBudget:setting, pendingOnly,
        includeInSplit:line.kind === 'expense' && ['Jason','Aurore'].includes(payeur), payeur});
    }
    return result;
  }
  function pendingFieldsPatch(month,id,fields,start) {
    const frequency = fields.frequency === 'variable' ? 'variable' : 'fixed';
    const first = {label:fields.label,kind:fields.kind,amount:fields.amount ?? null,frequency,active:true};
    return {
      ['months/' + month + '/lines/' + id]:{...first,frequency:frequency === 'variable' ? 'variable' : 'once'},
      ['templates/' + id + '/versions/' + start]:{...first,amount:frequency === 'variable' ? null : first.amount,fromSetupMonth:month},
      ['months/' + start + '/overrides/' + id]:frequency === 'variable' ? {...first,fromSetupMonth:month} : null
    };
  }
  function autoBudgetPatch(data, month, line, choice) {
    if (!validMonth(month) || !line.id) throw Error('Choisis un mois et une ligne valides.');
    const id = line.id, template = data.templates?.[id], schedule = data.autoBudget?.[id];
    const path = 'autoBudget/' + id, templatePath = 'templates/' + id, period = 'months/' + month;
    const current = autoSetting(schedule, month);
    const frequency = line.frequency === 'variable' || line.amount == null ? 'variable' : 'fixed';
    const fields = {label:line.label, kind:line.kind, amount:line.amount ?? null, active:true, frequency};
    const existing = data.months?.[month]?.lines?.[id];
    const newSource = !existing && !template && !schedule;
    const patch = {};
    if (!choice.enabled) {
      if (!current) return patch;
      for (const date of Object.keys(schedule.periods || {})) {
        if (date >= month) patch[path + '/periods/' + date] = null;
      }
      if (current.start <= month || valueAt(schedule.periods,month)?.enabled) {
        patch[path + '/periods/' + month] = {enabled:false};
        if (schedule.managedFrom && month >= schedule.managedFrom) {
          patch[period + '/lines/' + id] = {...fields,frequency:frequency === 'variable' ? 'variable' : 'once'};
        }
      }
      return patch;
    }
    const start = choice.start, payeur = line.kind === 'expense' ? choice.payeur : null;
    if (!validMonth(start)) throw Error('Choisis le mois de début.');
    if (line.kind === 'expense' && !['Jason','Aurore'].includes(payeur)) throw Error('Indique qui paie cette dépense.');
    if (current?.start === start && current.payeur === payeur) return patch;
    const event = {enabled:true};
    if (payeur) event.payeur = payeur;
    if (!schedule?.origin) patch[path + '/origin'] = month;
    if (newSource) patch[path + '/newSource'] = true;
    // Un changement de payeur dans un mois ultérieur conserve les soldes précédents.
    const payeurOnly = current && current.start === start && current.payeur !== payeur;
    const effectiveStart = payeurOnly && month > start ? month : start;
    if (current && current.start !== start) {
      if (current.start >= month || start <= current.start) patch[path + '/periods/' + current.start] = null;
      if (current.start < month && start > month) patch[path + '/periods/' + month] = {enabled:false};
    }
    patch[path + '/periods/' + effectiveStart] = event;

    const nativeBase = valueAt(template?.versions,start);
    const nativeActive = nativeBase && nativeBase.active !== false && valueAt(template?.repetition,start) !== false;
    const resumeFromSingle = !current && existing && schedule?.managedFrom;
    if (!nativeActive || schedule?.managedFrom) {
      const managedFrom = schedule?.managedFrom;
      if (!managedFrom || start < managedFrom) patch[path + '/managedFrom'] = start;
      if (!nativeActive || resumeFromSingle) {
        patch[templatePath + '/versions/' + start] = {...fields,amount:frequency === 'variable' ? null : fields.amount};
        if (valueAt(template?.repetition,start) === false) patch[templatePath + '/repetition/' + start] = true;
      }
    }
    if (existing || (!template && !line.recurring)) {
      patch[period + '/lines/' + id] = {...fields,frequency:frequency === 'variable' ? 'variable' : 'once'};
    }
    if ((newSource || schedule?.newSource && schedule.origin === month) && start > month) {
      Object.assign(patch,pendingFieldsPatch(month,id,fields,start));
    }
    if (schedule?.newSource && schedule.origin === month && current?.start > month && current.start !== start) {
      const oldMonth = data.months?.[current.start];
      const recorded = oldMonth?.settledBudgetLines?.[id] || Object.values(oldMonth?.links || {}).includes(id);
      if (!recorded && oldMonth?.overrides?.[id]?.fromSetupMonth === month) patch['months/' + current.start + '/overrides/' + id] = null;
      if (!recorded && start < current.start && template?.versions?.[current.start]?.fromSetupMonth === month) {
        patch[templatePath + '/versions/' + current.start] = null;
      }
    }
    if (start <= month && (line.recurring || existing || !template)) {
      const original = lines(data,month).find(item => item.id === id);
      const amountChanged = fields.amount !== (original?.amount ?? null);
      if ((frequency === 'variable' && (!original?.recurring || amountChanged)) ||
          (original?.recurring && (fields.label !== original.label || amountChanged))) {
        patch[period + '/overrides/' + id] = fields;
      }
    }
    return patch;
  }
  function salaries(data,month) {
    return data.months?.[month]?.salaries || valueAt(data.salaryRules,month) || {jason:null,aurore:null};
  }
  function salarySplit(data,month,legacy={}) {
    const own=data.months?.[month]?.salaries, rule=valueAt(data.salaryRules,month);
    const valid=v=>v!==null && v!==undefined && v!=='' && Number.isFinite(Number(v)) && Number(v)>=0;
    let values=own||rule, source=own?'month':'rule';
    // La base historique n'est utilisée que si aucun salaire du budget n'existe.
    if(!values){values={jason:cents(legacy.jason),aurore:cents(legacy.aurore)};source='legacy';}
    const complete=valid(values.jason)&&valid(values.aurore);
    const total=complete?Number(values.jason)+Number(values.aurore):0;
    if(!complete || total<=0) return {partJason:0.5,source:'equal',provisional:true,reason:!complete?'missing':'zero',salaries:values};
    return {partJason:Number(values.jason)/total,source,provisional:false,salaries:values};
  }
  function purchase(label, amount, payeur, date, commentaire) {
    return {label, kind:'expense', amount, frequency:'once', active:true, budgetOnly:true,
      payeur, date, ...(commentaire ? {commentaire} : {})};
  }
  // budgetOnly identifie le format de stockage ponctuel du widget.
  function purchases(data,month) {
    const rows=[];
    for(const [id,line] of Object.entries(data.months?.[month]?.lines||{})){
      if(line?.budgetOnly!==true || line.kind!=='expense' || line.active===false ||
         !['Jason','Aurore'].includes(line.payeur) || !Number.isSafeInteger(line.amount) ||
         line.amount<=0 || !Number.isFinite(line.date))continue;
      rows.push({purchaseId:id, budgetMonth:month, legacyPair:line.legacyPair===true,
        date:line.date, payeur:line.payeur, description:line.label, amount:line.amount,
        montant:line.amount/100, commentaire:line.commentaire||'', paye:line.paye===true});
    }
    return rows;
  }
  function transactions(depenses,month) {
    return Object.entries(depenses||{}).flatMap(([id,f])=>{
      if(f.type==='pret'||!Number.isFinite(Number(f.date))||!Number.isFinite(Number(f.montant)))return [];
      const d=new Date(Number(f.date)), key=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
      return key===month?[{...f,id,source:'depenses',key:'depenses~'+id,amount:Math.round(Number(f.montant)*100)*(f.remboursement?-1:1)}]:[];
    }).sort((a,b)=>b.date-a.date);
  }
  function summary(data,month,depenses) {
    const displayed=lines(data,month), ls=displayed.filter(l=>!l.pendingOnly), ss=salaries(data,month),tx=transactions(depenses,month);
    const mapping=data.months?.[month]?.links||{},expenseIDs=new Set(ls.filter(l=>l.kind==='expense').map(l=>l.id)),actualByLine={};
    for(const t of tx){const target=mapping[t.key];if(target&&expenseIDs.has(target))actualByLine[target]=(actualByLine[target]||0)+t.amount;}
    const linked=id=>Object.hasOwn(actualByLine,id);
    const income=(ss.jason||0)+(ss.aurore||0)+ls.filter(l=>l.kind==='income').reduce((sum,l)=>sum+(l.amount||0),0);
    const receipts=purchases(data,month);
    const payments=tx.concat(receipts);
    const actual=payments.reduce((sum,t)=>sum+t.amount,0);
    const planned=ls.filter(l=>l.kind==='expense'&&!linked(l.id)).reduce((sum,l)=>sum+(l.amount||0),0);
    const missing=ls.filter(l=>l.amount==null&&!(l.kind==='expense'&&linked(l.id))).length+['jason','aurore'].filter(p=>ss[p]==null).length;
    return {lines:displayed,salaries:ss,income,actual,planned,expenses:actual+planned,remaining:income-actual-planned,missing,transactions:tx,actualByLine};
  }
  return {validMonth,cents,valueAt,lines,autoBudgetPatch,pendingFieldsPatch,splitScheduleMonths,salaries,salarySplit,purchase,purchases,transactions,summary};
})();

  const budgetRef=ref(db,'budgetMensuel');
  let budgetCache={}, budgetMonth=todayMonthISO(), unsubBudget=null, budgetLoaded=false, budgetBusy=false, editingBudget=null;
  // L'identifiant et le mois déterminent aussi l'emplacement exact d'un pointage.
  const monthlyPurchases = new Map();
  function purchaseKey(month,id){return month+'/'+id;}
  // L'ancien widget et l'ancienne saisie rapide créaient une ligne et une dépense
  // liées par le même identifiant. Les lire comme un seul achat, sans écrire en base.
  function refreshAccountViews() {
    monthlyPurchases.clear();
    depensesCache = individualPaidReady() ? {...rawExpenses} : {};
    budgetCache = rawBudget;
    renderPaymentHistory(individualPaidReady()?rawBudget.paiementsGroupes:null);
    if (!individualPaidReady()) {
      food.unavailable(accountWaitMessage());
      return;
    }
    const months = {...rawBudget.months};
    for (const [month,period] of Object.entries(months)) {
      if (!BudgetModel.validMonth(month) || !period?.links) continue;
      const links = Object.entries(period.links);
      const counts = new Map();
      for (const [,id] of links) counts.set(id,(counts.get(id)||0)+1);
      let view;
      for (const [key,id] of links) {
        if (typeof id !== 'string' || !id.startsWith('b_') || key !== 'depenses~'+id || counts.get(id)!==1) continue;
        const line = period.lines?.[id], expense = depensesCache[id];
        if (!line || line.kind !== 'expense' || !['once','variable'].includes(line.frequency) || line.active !== true ||
            line.budgetOnly ||
            !expense || expense.type === 'pret' || expense.remboursement || !['Jason','Aurore'].includes(expense.payeur) ||
            tsToMonthISO(Number(expense.date)) !== month) continue;
        const cents = Math.round(Number(expense.montant)*100);
        if (!Number.isSafeInteger(cents) || cents<=0) continue;
        if (!view) {
          view = {...period, lines:{...period.lines}, links:{...period.links}};
          months[month] = view;
        }
        // Comme avant, le montant effectivement saisi remplace le montant prévu.
        view.lines[id] = {...BudgetModel.purchase(line.label || expense.description, cents, expense.payeur,
          Number(expense.date), expense.commentaire), legacyPair:true, paye:expense.paye};
        delete view.links[key];
        delete depensesCache[id];
      }
    }
    budgetCache = {...rawBudget, months};
    for(const month of Object.keys(months)){
      if(!BudgetModel.validMonth(month))continue;
      for(const row of BudgetModel.purchases(budgetCache,month)){
        monthlyPurchases.set(purchaseKey(month,row.purchaseId),row);
      }
    }
    food.refresh(individualExpenseRows('',false),budgetCache.enseignesNourriture);
  }
  const $b=id=>document.getElementById(id);
  const euro=c=>new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format((c||0)/100);
  const houseSplit=Object.freeze({partJason:0.70,house:true});
  // Arrondir par opération. Les deux parts reconstituent le montant, même pour les avoirs.
  function jasonShareCents(gross,split){
    if(split.house)return Math.round(gross*7/10);
    if(split.salaries){
      const jason=Number(split.salaries.jason), total=jason+Number(split.salaries.aurore);
      if(Number.isSafeInteger(gross) && Number.isSafeInteger(jason) && Number.isSafeInteger(total) && total>0){
        return Number((BigInt(gross)*BigInt(jason)+BigInt(Math.floor(total/2)))/BigInt(total));
      }
    }
    return Math.round(gross*split.partJason);
  }
  // Solde signé en centimes : positif quand Aurore rembourse Jason.
  function expenseDebtCents(amount, payer, split) {
    const gross=Math.abs(amount), shareJason=jasonShareCents(gross,split);
    const debt=payer==='Jason' ? gross-shareJason : -shareJason;
    return amount<0 ? -debt : debt;
  }
  function transferLabel(net) {
    if(!net)return 'Tout est équilibré';
    return net>0 ? `Aurore doit ${euro(net)} à Jason` : `Jason doit ${euro(-net)} à Aurore`;
  }
  function monthlyForecasts(data, month, summary) {
    const settled=data.months?.[month]?.settledBudgetLines || {};
    return summary.lines.filter(l=>l.kind==='expense' && !l.pendingOnly && l.includeInSplit===true &&
      !Object.hasOwn(summary.actualByLine,l.id)).map(l=>({
      budgetLineId:l.id, budgetMonth:month, description:l.label, payeur:l.payeur,
      date:new Date(month+'-01T12:00:00').getTime(), montant:l.amount==null ? null : l.amount/100,
      paye:settled[l.id]===true
    }));
  }
  const monthName=m=>new Date(Number(m.slice(0,4)),Number(m.slice(5,7))-1,1).toLocaleDateString('fr-FR',{month:'long',year:'numeric'});
  const percent=p=>new Intl.NumberFormat('fr-FR',{style:'percent',maximumFractionDigits:2}).format(p);
  function expenseSplit(month){
    if(!budgetLoaded)return {partJason:0.5,source:'unavailable',provisional:true};
    return BudgetModel.salarySplit(budgetCache,month,salaires);
  }
  function splitDescription(split){
    const ratios=`Jason ${percent(split.partJason)} · Aurore ${percent(1-split.partJason)}`;
    if(split.source==='unavailable')return `Salaires indisponibles : répartition provisoire 50/50. Vérifie le chargement du budget.`;
    if(split.source==='equal')return `${split.reason==='zero'?'Total des salaires nul':'Salaires à compléter'} · répartition provisoire à 50/50. Indique 0 en cas d’absence de salaire.`;
    const origin=split.source==='legacy'?'Anciens salaires utilisés, faute de salaires enregistrés pour ce mois':split.source==='rule'?'Salaires repris de la référence mensuelle':'Salaires du mois';
    return `${ratios}. ${origin} : Jason ${euro(split.salaries.jason)} · Aurore ${euro(split.salaries.aurore)}.`;
  }
  const bID=()=> 'b_'+(crypto.randomUUID?crypto.randomUUID():Date.now().toString(36)+Math.random().toString(36).slice(2));
  const bMonthPath=()=>`months/${budgetMonth}`;
  const food=mountFoodBudget({
    initialMonth:budgetMonth, monthName, euro, tsToMonthISO, validMonth:BudgetModel.validMonth,
    favorites:()=>Object.values(libellesDepensesCache).map(item=>item?.nom),
    save:changes=>update(budgetRef,changes)
  });
  function budgetMessage(text,error=false){ $b('budget-status').textContent=text; $b('budget-status').classList.toggle('is-error',error); }
  function salaryMessage(text,error=false){
    if(!isCurrent())return;
    const status=$b('depenses-salary-status');
    status.textContent=text;
    status.classList.toggle('is-error',error);
  }
  async function budgetWrite(patch,message,notify=budgetMessage,target=budgetRef){
    if(!budgetLoaded || budgetBusy){notify(budgetBusy?'Enregistrement en cours…':'Les données du budget ne sont pas encore disponibles.',true);return false;}
    budgetBusy=true;
    try{await update(target,patch);notify(store.memoryOnly?'Modifications conservées pour cette session. Exporte-les avant de fermer.':message||'Modifications enregistrées.');return true;}
    catch(e){notify('Enregistrement impossible. Tes valeurs restent affichées. Vérifie la connexion et les autorisations Firebase.',true);return false;}
    finally{budgetBusy=false;}
  }
  // Les achats récents restent au chemin du widget. Les anciennes paires sont
  // modifiées ensemble, uniquement sur demande, sans perdre leur pointage.
  async function saveMonthlyPurchase(row, nextMonth, purchase) {
    const {purchaseId:id,budgetMonth:month}=row;
    const current=monthlyPurchases.get(purchaseKey(month,id));
    if(!current || !individualPaidReady() || individualPaidBusy || budgetBusy ||
       ['montant','description','date','payeur','commentaire','legacyPair'].some(k=>current[k]!==row[k]))
      throw Error('Cette dépense a changé. Ferme puis rouvre sa fiche.');
    const before='budgetMensuel/months/'+month, after='budgetMensuel/months/'+nextMonth;
    const path='/lines/'+id, link='/links/depenses~'+id, patch={};
    const destination=rawBudget.months?.[nextMonth];
    const original=rawBudget.months[month].lines[id];
    const hasSchedule=rawBudget.templates?.[id] || rawBudget.autoBudget?.[id];
    if(purchase && nextMonth!==month && (destination?.lines?.[id] || destination?.links?.['depenses~'+id] ||
        destination?.overrides?.[id] || (hasSchedule && BudgetModel.lines(budgetCache,nextMonth).some(l=>l.id===id))))
      throw Error('Une ligne existe déjà à cette date. Choisis un autre mois.');
    if(!purchase || nextMonth!==month){
      patch[before+path]=null;
      if(row.legacyPair)patch[before+link]=null;
      // Ne pas faire réapparaître la prévision remplacée à la suppression de l'achat.
      if(hasSchedule)patch[before+'/overrides/'+id]={active:false};
    }
    if(row.legacyPair){
      if(!purchase)patch['depenses/'+id]=null;
      else {
        patch[after+path]={...original,label:purchase.label,amount:purchase.amount};
        patch[after+link]=id;
        for(const [field,value] of Object.entries({description:purchase.label,montant:purchase.amount/100,
             payeur:purchase.payeur,date:purchase.date,commentaire:purchase.commentaire||null}))
          patch['depenses/'+id+'/'+field]=value;
      }
    }else if(purchase){
      if(nextMonth===month){
        for(const [field,value] of Object.entries({...purchase,commentaire:purchase.commentaire||null}))
          patch[after+path+'/'+field]=value;
      }else patch[after+path]={...original,...purchase,commentaire:purchase.commentaire||null};
    }
    try{await update(ref(db),patch);}
    catch{throw Error('Enregistrement impossible. Vérifie la connexion puis réessaie.');}
  }
  function amountInput(id){const value=$b(id).value.trim();if(value==='')return null;const n=Number(value);if(!Number.isFinite(n)||n<0||n>100000000)throw Error('Indique un montant positif ou nul, avec au plus deux décimales.');return Math.round(n*100);}
  function renderExpenseSalary(){
    $b('depenses-salary-month').value=salaryMonth;
    $b('depenses-salary-month').disabled=salarySaving;
    for(const id of ['budget-salary-jason','budget-salary-aurore','budget-save-salary']){
      $b(id).disabled=!budgetLoaded || salarySaving;
    }
    if(salaryDirty || salarySaving)return;
    const s=BudgetModel.salaries(budgetLoaded?budgetCache:{},salaryMonth);
    for(const p of ['jason','aurore'])$b('budget-salary-'+p).value=s[p]==null?'':(s[p]/100).toFixed(2);
  }
  const paidRowsCache=new Map();
  let paidDataSource, paidBudgetSource, paidCalendarMonth;
  function paidRowsFor(month){
    const now=todayMonthISO();
    if(depensesCache!==paidDataSource || budgetCache!==paidBudgetSource || now!==paidCalendarMonth){
      paidRowsCache.clear();
      paidDataSource=depensesCache;
      paidBudgetSource=budgetCache;
      paidCalendarMonth=now;
    }
    if(!paidRowsCache.has(month))paidRowsCache.set(month,individualExpenseRows(month));
    return paidRowsCache.get(month);
  }
  function renderIndividualPaid(){
    const ready=individualPaidReady();
    const disabled=!ready || individualPaidBusy;
    const rows=disabled ? [] : selectedRows(moisFiltre);
    const paid=rows.filter(row=>row.paye).length;
    const period=expensePeriodLabel();
    const check=$b('depenses-paid-check'), uncheck=$b('depenses-paid-uncheck');
    const pending=rows.filter(row=>!row.paye && canMarkIndividualPaid(row)).length;
    check.disabled=disabled || !pending;
    $b('depenses-mark-selected').disabled=check.disabled || !!moisFiltre;
    $b('depenses-selection-hint').textContent=disabled || moisFiltre ? '' :
      !rows.length ? 'Coche au moins un mois.' :
      pending ? pending+(pending===1?' ligne à pointer':' lignes à pointer') :
      rows.length===paid ? 'Les mois cochés sont déjà réglés.' : 'Complète les montants avant de les pointer.';
    check.textContent=moisFiltre?'Tout marquer payé':excludedMonths.size?
      'Marquer la sélection comme payée':'Tout marquer payé pour tous les mois';
    uncheck.disabled=disabled || !moisFiltre || !paid;
    $b('depenses-paid-count').textContent=ready && !individualPaidBusy
      ? period+' · '+paid+(paid>1?' lignes cochées':' ligne cochée')+' sur '+rows.length : '';
    $b('depenses-paid-hint').hidden=!!moisFiltre;
  }
  // Garder les mois choisis lors de la validation, même après modification des dépenses.
  function paymentMonths(months){
    const labels=months.map((month,i)=>month.slice(0,4)===months[i+1]?.slice(0,4)
      ? monthName(month).split(' ')[0] : monthName(month));
    return new Intl.ListFormat('fr-FR').format(labels);
  }

  function renderPaymentHistory(history){
    const section=$b('payment-history'), latest=$b('latest-payment'), earlier=$b('earlier-payments');
    const entries=Object.values(history||{}).filter(entry=>Number.isFinite(entry?.at) &&
      /^\d{4}-\d{2}-\d{2}$/.test(entry.date) && entry.months && typeof entry.months==='object')
      .sort((a,b)=>b.at-a.at);
    latest.replaceChildren();
    earlier.replaceChildren();
    for(const entry of entries){
      const months=Object.keys(entry.months).filter(m=>BudgetModel.validMonth(m) &&
        Number.isSafeInteger(entry.months[m]) && entry.months[m]>=0).sort();
      const count=months.reduce((sum,m)=>sum+entry.months[m],0);
      if(!count)continue;
      const isLatest=!latest.childElementCount;
      const row=document.createElement(isLatest?'div':'li');
      row.className='payment-record';
      const date=document.createElement('time');
      date.dateTime=entry.date;
      date.textContent=entry.date.split('-').reverse().join('/');
      const size=document.createElement('small');
      size.textContent=count+(count===1?' ligne pointée':' lignes pointées');
      const period=document.createElement('span');
      period.className='payment-months';
      period.textContent=paymentMonths(months);
      row.append(date,size,period);
      const unchanged=months.filter(m=>!entry.months[m]);
      if(unchanged.length){
        const note=document.createElement('small');
        note.textContent='Sans nouveau pointage · '+paymentMonths(unchanged);
        row.append(note);
      }
      (isLatest?latest:earlier).append(row);
    }
    section.hidden=!latest.childElementCount;
    $b('payment-history-toggle').hidden=!earlier.childElementCount;
  }

  async function markPeriodPaid(month,paid,statusId='depenses-paid-status'){
    if(individualPaidBusy || !individualPaidReady() || (!paid && !month))return;
    const selection=selectedRows(month);
    const rows=selection.filter(row=>row.paye!==paid && canMarkIndividualPaid(row));
    if(!rows.length)return;
    const periodLabel=month?monthName(month):[...new Set(rows.map(expenseMonth))].sort().map(monthName).join(', ');
    const status=$b(statusId);
    const countLabel=rows.length+(rows.length===1?' ligne':' lignes');
    const question=(paid?'Tout marquer payé pour ':'Tout décocher pour ')+periodLabel+' ?';
    if(!confirm(question+'\n\n'+countLabel+' · Seules les cases de cette sélection changeront. Aucun montant ne sera supprimé.'))return;
    $b('depenses-selection-status').textContent='';
    $b('depenses-paid-status').textContent='';
    status.classList.remove('is-error');
    status.textContent='Enregistrement en cours…';
    try{
      const write=writeIndividualPaid(rows,paid,selection);
      renderIndividualPaid();
      const count=await write;
      if(!isCurrent())return;
      const noun=count===1?' ligne ':' lignes ';
      status.textContent=count?count+noun+(paid?'cochée':'décochée')+(count>1?'s':'')+' · '+periodLabel+'.':'Les dépenses sont déjà à jour.';
      if(store.memoryOnly)status.textContent+=' Session temporaire. Exporte tes données avant de fermer.';
    }catch(error){
      if(!isCurrent())return;
      status.classList.add('is-error');
      status.textContent=error.message || 'Le pointage a échoué. Vérifie la connexion puis réessaie.';
    }finally{
      if(isCurrent())renderIndividualPaid();
    }
  }
  $b('depenses-paid-check').addEventListener('click',()=>markPeriodPaid(moisFiltre,true));
  $b('depenses-mark-selected').addEventListener('click',()=>{
    if(!moisFiltre)markPeriodPaid('',true,'depenses-selection-status');
  });
  $b('depenses-paid-uncheck').addEventListener('click',()=>markPeriodPaid(moisFiltre,false));
  function renderBudget(){
    renderIndividualPaid();
    $b('budget-month').value=budgetMonth;
    $b('budget-month-title').textContent=monthName(budgetMonth);
    renderBulkControl();
    if(!individualPaidReady()){
      $b('budget-summary').textContent=accountWaitMessage();
      for(const id of ['budget-expense-list','budget-income-list','budget-transactions'])$b(id).replaceChildren();
      $b('budget-matching').hidden=true;
      $b('budget-lines-total').textContent='—';
      $b('budget-lines-total-label').textContent='Total des lignes du mois';
      return;
    }
    const s=BudgetModel.summary(budgetCache,budgetMonth,depensesCache);
    const metrics=[['Revenus',s.income,'Salaires et autres rentrées','income'],['Dépenses du mois',s.expenses,`${euro(s.actual)} saisies + ${euro(s.planned)} encore prévues`,'actual'],['Reste estimé',s.remaining,'Revenus − dépenses de ce budget',s.remaining<0?'negative':'remaining']];
    $b('budget-summary').innerHTML=metrics.map(([name,value,note,kind])=>`<div class="budget-metric ${kind}"><span class="budget-metric-label">${name}</span><strong>${euro(value)}</strong><small>${note}</small></div>`).join('');
    for(const kind of ['income','expense']){
      const ls=s.lines.filter(l=>l.kind===kind);
      $b(kind==='income'?'budget-income-list':'budget-expense-list').innerHTML=ls.length?ls.map(l=>{
        const linked=Object.hasOwn(s.actualByLine,l.id);
        const frequency=l.pendingOnly?'Programmée · hors total de ce mois':
          l.recurring?(l.frequency==='variable'?'Prévision mensuelle · montant variable':'Prévision mensuelle · montant fixe'):'Prévision du mois';
        const auto=l.autoBudget;
        const enrollment=auto?.enabled
          ? `<span class="budget-row-meta">Reprise dès ${escapeHtml(monthName(auto.start))}${l.kind==='expense'?' · avancée par '+escapeHtml(auto.payeur):''}</span>`:'';
        return `<div class="budget-row"><div class="budget-row-name"><strong>${escapeHtml(l.label)}</strong><span class="budget-row-meta">${frequency}${l.overridden?' · ajusté ce mois':''}</span>${enrollment}${linked?'<span class="budget-row-meta">Dépense rattachée · montant prévu remplacé</span>':''}</div><div class="budget-row-amount ${l.amount==null&&!linked?'is-missing':''}">${linked?euro(s.actualByLine[l.id]):l.amount==null?'À compléter':euro(l.amount)}</div><div class="budget-row-actions"><label class="budget-check budget-row-repeat"><input type="checkbox" data-budget-repeat="${escapeHtml(l.id)}" aria-label="Reprendre chaque mois : ${escapeHtml(l.label)}" ${auto?.enabled?'checked':''}><span>Reprendre chaque mois</span></label><button type="button" data-budget-edit="${escapeHtml(l.id)}" aria-label="Modifier ${escapeHtml(l.label)}">Modifier</button></div></div>`;
      }).join(''):`<p class="budget-empty">${kind==='income'?'Ajoute ici les autres revenus : aides, primes…':'Ajoute tes charges fixes, tes dépenses variables ou une ligne pour ce mois uniquement.'}</p>`;
    }

    const expenses=s.lines.filter(l=>l.kind==='expense' && !l.pendingOnly), links=budgetCache.months?.[budgetMonth]?.links||{};
    $b('budget-matching').hidden=!s.transactions.length||editingBudget?.kind!=='expense';
    $b('budget-transactions').innerHTML=s.transactions.map(t=>`<div class="budget-transaction"><div><strong>${escapeHtml(t.description||'Sans libellé')}</strong><span class="budget-row-meta">${new Date(Number(t.date)).toLocaleDateString('fr-FR')}${t.remboursement?' · avoir':''}</span></div><strong class="budget-tx-amount">${euro(t.amount)}</strong><label class="budget-link-label">Remplace une prévision<select data-budget-link="${escapeHtml(t.key)}" aria-label="Rattacher ${escapeHtml(t.description)}"><option value="">Aucune · dépense supplémentaire</option>${expenses.map(l=>`<option value="${escapeHtml(l.id)}" ${links[t.key]===l.id?'selected':''}>${escapeHtml(l.label)}</option>`).join('')}</select></label></div>`).join('');
    const lineTotal=expenses.reduce((sum,l)=>sum+(Object.hasOwn(s.actualByLine,l.id)?s.actualByLine[l.id]:(l.amount||0)),0);
    const missingLines=expenses.filter(l=>l.amount==null&&!Object.hasOwn(s.actualByLine,l.id)).length;
    $b('budget-lines-total').textContent=euro(lineTotal);
    $b('budget-lines-total-label').textContent=missingLines?'Total partiel des lignes · '+missingLines+' à compléter':'Total des lignes du mois';
  }

  const HouseModel = (() => {
    function number(value) {
      if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
      const parsed = Number(value);
      return Number.isFinite(parsed) ? parsed : null;
    }

    function cents(value) {
      const parsed = number(value);
      return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
    }

    function loanCost(principalCents, annualRate, months) {
      const principal = cents(principalCents);
      const rate = number(annualRate);
      const term = number(months);
      if (principal === null || rate === null || rate < 0 || rate > 100 ||
          !Number.isInteger(term) || term < 1 || term > 1200) return null;
      const monthlyRate = rate / 1200;
      const payment = monthlyRate === 0 ? principal / term :
        principal * monthlyRate / -Math.expm1(-term * Math.log1p(monthlyRate));
      const total = monthlyRate === 0 ? principal : Math.max(principal, Math.round(payment * term));
      if (!Number.isSafeInteger(total)) return null;
      return {monthly: Math.round(payment), interest: total - principal, total};
    }

    function calendarDay(value) {
      if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
        const check = new Date(value + 'T12:00:00Z');
        return Number.isFinite(check.getTime()) && check.toISOString().slice(0, 10) === value ? value : '';
      }
      const timestamp = number(value);
      if (timestamp === null) return '';
      const date = new Date(timestamp);
      if (!Number.isFinite(date.getTime())) return '';
      const pad = n => String(n).padStart(2, '0');
      return String(date.getFullYear()).padStart(4, '0') + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
    }

    function summary(invoices, house, todayISOString) {
      const today = calendarDay(todayISOString) || calendarDay(Date.now());
      let currentPrincipal = 0, plannedPrincipal = 0;
      let invoiceNet = 0, extraNet = 0, future = 0, interest = 0;
      for (const invoice of Object.values(invoices || {})) {
        if (!invoice || invoice.type === 'pret') continue;
        const euros = number(invoice.montant);
        if (euros === null || euros <= 0) continue;
        const amount = cents(Math.round(euros * 100));
        if (amount === null) continue;
        const signed = invoice.remboursement ? -amount : amount;
        if (calendarDay(invoice.date) > today) future += signed;
        else invoiceNet += signed;
      }
      for (const extra of Object.values(house?.extras || {})) {
        const amount = cents(extra?.amount);
        if (amount === null) continue;
        if (calendarDay(extra.date) > today) future += amount;
        else extraNet += amount;
      }
      for (const loan of Object.values(house?.loans || {})) {
        if (!loan) continue;
        const principal = cents(loan.principal);
        if (principal === null) continue;
        if (loan.stage === 'planned') plannedPrincipal += principal;
        else currentPrincipal += principal;
        const cost = loanCost(principal, loan.rate, loan.months);
        if (cost) interest += cost.interest;
      }
      const current = currentPrincipal + invoiceNet + extraNet;
      const projected = current + plannedPrincipal + future + interest;
      return {currentPrincipal, plannedPrincipal, invoiceNet, extraNet, future, interest, current, projected};
    }

    return {loanCost, summary};
  })();

  const houseForms = {loan: $b('house-loan-form'), extra: $b('house-extra-form')};
  const houseCollections = {loan: 'loans', extra: 'extras'};
  const houseActions = {loan: 'Ajouter le crédit', extra: 'Ajouter l’achat'};
  const houseEdits = {loan: null, extra: null};
  let houseInvoicesLoaded = false;
  let houseInvoicesFailed = false;
  const houseData = () => budgetCache.houseCost || {};

  function houseMessage(section, message, error = false) {
    if (!isCurrent()) return;
    const el = $b('house-' + section + '-status');
    el.textContent = message;
    el.classList.toggle('is-error', error);
  }
  function resetHouseForm(section) {
    const form = houseForms[section];
    form.reset();
    if (section === 'extra') form.elements.date.value = todayISO();
    houseEdits[section] = null;
    $b('house-' + section + '-save').textContent = houseActions[section];
    $b('house-' + section + '-cancel').hidden = true;
  }
  function houseFigure(label, value) {
    return '<div><dt>' + label + '</dt><dd>' + escapeHtml(value) + '</dd></div>';
  }
  let invoiceRows = [];
  function searchText(value) {
    return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('fr-FR').replace(/œ/g,'oe').trim();
  }
  function listView(section, entries, describe, amount) {
    const query = searchText($b(section + '-search').value);
    const order = $b(section + '-sort').value;
    const terms = query ? query.split(/\s+/) : [];
    let rows = entries;
    if (terms.length) rows = entries.filter(row => {
      const text = searchText(describe(row));
      return terms.every(term => text.includes(term));
    });
    if (order === 'default') return rows;
    const direction = order === 'amount-asc' ? 1 : -1;
    return [...rows].sort((a,b) => direction * (amount(a) - amount(b)));
  }
  function filterInvoiceRows() {
    if (!houseInvoicesLoaded || !invoiceRows.length) return;
    const visible = listView('invoice',invoiceRows, row => row.text, row => row.amount);
    const tbody = $b('tbody-factures');
    const fragment = document.createDocumentFragment();
    for (const row of visible) fragment.append(row.element);
    tbody.replaceChildren(fragment);
    if (!visible.length) {
      const cell = tbody.insertRow().insertCell();
      cell.className = 'empty';
      cell.colSpan = 7;
      cell.textContent = 'Aucun résultat.';
    }
  }
  function indexInvoiceRows(factures) {
    const rows = $b('tbody-factures').rows;
    invoiceRows = factures.map((item,i) => {
      const amount = Number(item.montant);
      const date = new Date(item.date).toLocaleDateString('fr-FR');
      const text = [item.description,item.payeur,item.commentaire,date,amount.toFixed(2),amount.toFixed(2).replace('.',','),
        item.remboursement ? 'avoir remboursement' : 'facture'].join(' ');
      return {element:rows[i],text,amount};
    });
    filterInvoiceRows();
  }
  for (const section of ['invoice','loan','extra']) {
    const redraw = () => section === 'invoice' ? filterInvoiceRows() : houseEntries(section,todayISO());
    $b(section + '-search').addEventListener('input',redraw);
    $b(section + '-sort').addEventListener('change',redraw);
  }
  function houseEntries(section, today) {
    const list = $b('house-' + section + '-list');
    const entries = Object.entries(houseData()[houseCollections[section]] || {}).filter(([,v]) => v && typeof v === 'object');
    if (!budgetLoaded || !entries.length) {
      list.innerHTML = '';
      if (budgetLoaded) {
        const p = document.createElement('p');
        p.className = 'house-empty';
        p.textContent = section === 'loan' ? 'Aucun crédit enregistré.' : 'Aucun achat supplémentaire.';
        list.append(p);
      }
      return;
    }
    if (section === 'extra') entries.sort((a,b) => String(b[1].date).localeCompare(String(a[1].date)));
    else entries.sort((a,b) => Number(a[1].stage === 'planned') - Number(b[1].stage === 'planned'));
    const visible = listView(section,entries, ([,item]) => {
      const cents = section === 'loan' ? item.principal : item.amount;
      const kind = item.kind === 'mortgage' ? 'crédit immobilier' : 'autre crédit';
      const state = item.stage === 'planned' ? 'prévu' : 'en cours';
      const date = section === 'extra' && item.date ? new Date(item.date + 'T12:00:00').toLocaleDateString('fr-FR') : '';
      return [item.label,section === 'loan' ? kind + ' ' + state : date + ' ' + (item.date || ''),
        String(cents / 100),String(cents / 100).replace('.',',')].join(' ');
    }, ([,item]) => Number(section === 'loan' ? item.principal : item.amount));
    if (!visible.length) {
      list.innerHTML = '<p class="house-empty">Aucun résultat.</p>';
      return;
    }
    list.innerHTML = visible.map(([id,item]) => {
      let subtitle, figures;
      if (section === 'loan') {
        const cost = HouseModel.loanCost(item.principal,item.rate,item.months);
        const duration = item.months % 12 === 0 ? (item.months / 12) + (item.months === 12 ? ' an' : ' ans') : item.months + ' mois';
        const rate = Number(item.rate).toLocaleString('fr-FR',{maximumFractionDigits: 3});
        subtitle = [item.kind === 'mortgage' ? 'Immobilier' : 'Autre crédit', item.stage === 'planned' ? 'Prévu' : 'En cours', duration, rate + ' %'].join(' · ');
        figures = houseFigure('Capital',euro(item.principal)) + houseFigure('Mensualité',cost ? euro(cost.monthly) : '—') +
          houseFigure('Intérêts',cost ? euro(cost.interest) : '—') + houseFigure('Total à rembourser',cost ? euro(cost.total) : '—');
      } else {
        const date = new Date(item.date + 'T12:00:00');
        const label = Number.isFinite(date.getTime()) ? date.toLocaleDateString('fr-FR') : 'Date inconnue';
        subtitle = label + (item.date > today ? ' · Prévu' : '');
        figures = houseFigure('Montant',euro(item.amount));
      }
      return '<article class="house-entry"><div class="house-entry-head"><div><strong>' + escapeHtml(item.label) +
        '</strong><small>' + escapeHtml(subtitle) + '</small></div><div class="house-entry-actions">' +
        '<button type="button" data-house-edit="' + escapeHtml(id) + '">Modifier</button>' +
        '<button type="button" data-house-delete="' + escapeHtml(id) + '">Supprimer</button></div></div>' +
        '<dl class="house-entry-figures">' + figures + '</dl></article>';
    }).join('');
  }
  function renderHouseCost() {
    const today = todayISO();
    const s = HouseModel.summary(facturesCache,houseData(),today);
    const ready = budgetLoaded && houseInvoicesLoaded;
    const values = {
      current: ready ? s.current : null, projected: ready ? s.projected : null,
      principal: budgetLoaded ? s.currentPrincipal : null,
      'planned-principal': budgetLoaded ? s.plannedPrincipal : null,
      invoices: houseInvoicesLoaded ? s.invoiceNet : null,
      extras: budgetLoaded ? s.extraNet : null, future: ready ? s.future : null, interest: budgetLoaded ? s.interest : null
    };
    for (const [key,value] of Object.entries(values)) {
      let display = value === null ? '—' : euro(value);
      if (key === 'invoices' && houseInvoicesFailed) display = 'Indisponibles';
      $b('house-' + key).textContent = display;
    }
    for (const form of Object.values(houseForms)) {
      form.querySelector('button[type="submit"]').disabled = !budgetLoaded;
    }
    if (!houseForms.extra.elements.date.value && !houseEdits.extra) houseForms.extra.elements.date.value = today;
    houseEntries('loan',today);
    houseEntries('extra',today);
  }
  function clearHouseSession() {
    invoiceRows = [];
    for (const section of ['invoice','loan','extra']) {
      $b(section + '-search').value = '';
      $b(section + '-sort').value = 'default';
    }
    $b('tbody-factures').replaceChildren();
    houseInvoicesLoaded = false;
    houseInvoicesFailed = false;
    resetHouseForm('loan');
    resetHouseForm('extra');
    $b('house-panel').open = false;
    for (const el of $b('house-panel').querySelectorAll('details')) el.open = false;
    for (const section of ['loan','extra']) houseMessage(section,'');
    renderHouseCost();
  }
  function houseMoney(field) {
    const amount = field.valueAsNumber;
    const cents = Math.round(amount * 100);
    if (!Number.isFinite(amount) || !Number.isSafeInteger(cents) || cents <= 0 ||
        Math.abs(amount * 100 - cents) > 0.00001 || !field.checkValidity()) throw Error('Vérifie le montant saisi.');
    return cents;
  }
  function getHouseRecord(section, form) {
    const f = form.elements;
    const label = f.label.value.trim();
    if (!label) throw Error('Indique un libellé.');
    if (section === 'extra') {
      if (!f.date.value || !f.date.checkValidity()) throw Error('Vérifie la date.');
      return {label,amount:houseMoney(f.amount),date:f.date.value};
    }
    const principal = houseMoney(f.principal);
    const rate = f.rate.valueAsNumber;
    const months = f.duration.valueAsNumber * (f.unit.value === 'years' ? 12 : 1);
    if (!HouseModel.loanCost(principal,rate,months) || !f.rate.checkValidity() ||
        !Number.isInteger(f.duration.valueAsNumber)) throw Error('Vérifie le taux et la durée du crédit.');
    return {label,kind:f.kind.value,principal,rate,months,stage:f.stage.value};
  }
  function editHouseRecord(section,id,item) {
    const form = houseForms[section];
    const f = form.elements;
    f.label.value = item.label;
    if (section === 'extra') {
      f.amount.value = item.amount / 100;
      f.date.value = item.date;
    } else {
      f.kind.value = item.kind;
      f.principal.value = item.principal / 100;
      f.rate.value = item.rate;
      f.unit.value = item.months % 12 === 0 ? 'years' : 'months';
      f.duration.value = f.unit.value === 'years' ? item.months / 12 : item.months;
      f.stage.value = item.stage;
    }
    houseEdits[section] = {id,original:JSON.stringify(item)};
    $b('house-' + section + '-save').textContent = 'Enregistrer la modification';
    $b('house-' + section + '-cancel').hidden = false;
    houseMessage(section,'');
    f.label.focus();
  }
  for (const [section,form] of Object.entries(houseForms)) {
    const collection = houseCollections[section];
    const message = (s,error) => houseMessage(section,s,error);
    const path = id => 'houseCost/' + collection + '/' + id;
    form.addEventListener('submit',async e => {
      e.preventDefault();
      let record;
      try { record = getHouseRecord(section,form); } catch (error) { message(error.message,true); return; }
      const edit = houseEdits[section];
      if (edit && JSON.stringify(houseData()[collection]?.[edit.id]) !== edit.original) {
        message('Cette ligne a changé. Annule puis rouvre-la.',true);
        return;
      }
      if (await budgetWrite({[path(edit ? edit.id : bID())]:record},'Enregistré.',message)) resetHouseForm(section);
    });
    $b('house-' + section + '-cancel').addEventListener('click',() => {
      resetHouseForm(section);
      message('');
    });
    $b('house-' + section + '-list').addEventListener('click',async e => {
      const button = e.target.closest('button');
      if (!button || !budgetLoaded) return;
      const id = button.dataset.houseEdit || button.dataset.houseDelete;
      const item = houseData()[collection]?.[id];
      if (!item) return;
      if (button.dataset.houseEdit) { editHouseRecord(section,id,item); return; }
      if (!button.dataset.houseDelete || !confirm('Supprimer « ' + item.label + ' » du suivi maison ?')) return;
      if (await budgetWrite({[path(id)]:null},'Supprimé.',message) && houseEdits[section]?.id === id) resetHouseForm(section);
    });
  }
  $b('house-panel').addEventListener('toggle', e => { if (e.currentTarget.open) renderHouseCost(); });

  function listenBudget(){
    if(unsubBudget)return;
    unsubBudget=onValue(budgetRef,snap=>{
      if(!isCurrent())return;
      rawBudget=snap.val()||{};
      budgetReadFailed=false;
      budgetLoaded=true;
      refreshAccountViews();
      renderHouseCost();
      rendreDepenses();
      rendrePrets();
    },()=>{
      if(!isCurrent())return;
      rawBudget={};
      budgetReadFailed=true;
      budgetLoaded=false;
      refreshAccountViews();
      renderHouseCost();
      rendreDepenses();
      salaryMessage('Salaires inaccessibles. Vérifie la connexion et les autorisations du compte.',true);
      budgetMessage('Budget non accessible. Les autorisations de la base Realtime Database doivent aussi couvrir « budgetMensuel ».',true);
    });
  }
  function markSalaryDirty(){salaryDirty=true;salaryMessage('Modifications à enregistrer pour '+monthName(salaryMonth)+'.');}
  for(const p of ['jason','aurore'])$b('budget-salary-'+p).addEventListener('input',markSalaryDirty);
  async function changeBudgetMonth(month){
    if(!BudgetModel.validMonth(month)||budgetBusy)return;
    if((!$b('budget-editor').hidden || !$b('budget-bulk-form').hidden)&&!confirm('Changer de mois sans enregistrer les champs en cours ?')){$b('budget-month').value=budgetMonth;return;}
    budgetMonth=month;food.showMonth(month);$b('budget-editor').hidden=true;$b('budget-bulk-form').hidden=true;editingBudget=null;renderBudget();budgetMessage('');
  }
  function bulkCandidates(){
    if($b('budget-bulk-scope').value==='month'){
      return BudgetModel.lines(budgetCache,budgetMonth).filter(line=>line.kind==='expense'&&!line.autoBudget?.enabled).map(line=>({month:budgetMonth,line}));
    }
    const months=new Set([budgetMonth,...Object.keys(budgetCache.months||{}),...BudgetModel.splitScheduleMonths(budgetCache)]);
    for(const template of Object.values(budgetCache.templates||{})){
      for(const month of Object.keys(template.versions||{}))months.add(month);
    }
    const candidates=new Map(), enabled=new Set();
    for(const month of [...months].filter(BudgetModel.validMonth).sort()){
      for(const line of BudgetModel.lines(budgetCache,month)){
        if(line.kind!=='expense')continue;
        if(line.autoBudget?.enabled)enabled.add(line.id);
        else if(!candidates.has(line.id))candidates.set(line.id,{month,line});
      }
    }
    return [...candidates.values()].filter(({line})=>!enabled.has(line.id));
  }
  function renderBulkControl(){
    const select=$b('budget-bulk-scope'), button=$b('budget-bulk-check');
    select.options[0].textContent=monthName(budgetMonth);
    const targets=individualPaidReady()?bulkCandidates():[];
    button.disabled=targets.length===0;
    const period=select.value==='all'?'tous les mois':monthName(budgetMonth);
    button.setAttribute('aria-label','Activer la reprise mensuelle pour '+period);
    button.title=targets.length?'Choisir le mois de départ des charges.':'Aucune nouvelle ligne à reprendre pour cette période.';
  }
  let pendingBulkIds=new Set();
  $b('budget-bulk-scope').addEventListener('change',()=>{
    $b('budget-bulk-form').hidden=true;
    renderBulkControl();
  });
  $b('budget-bulk-cancel').addEventListener('click',()=>{
    $b('budget-bulk-form').hidden=true;
    $b('budget-bulk-check').focus();
  });
  $b('budget-bulk-check').addEventListener('click',()=>{
    if(!individualPaidReady()||budgetBusy)return;
    const candidates=bulkCandidates();
    if(!$b('budget-editor').hidden){
      $b('budget-editor-status').textContent='Enregistre ou annule ta saisie avant d’activer la reprise mensuelle.';
      $b('budget-label').focus();
      return;
    }
    if(!candidates.length)return;
    pendingBulkIds=new Set(candidates.map(({line})=>line.id));
    $b('budget-bulk-help').textContent=candidates.length+' ligne'+(candidates.length>1?'s seront reprises':' sera reprise')+' chaque mois.'+ ' Le payeur choisi s’applique à toutes les dépenses sélectionnées. Tu pourras ensuite le modifier sur chaque ligne.';
    $b('budget-bulk-start').value=budgetMonth;
    $b('budget-bulk-payer').value='';
    $b('budget-bulk-status').textContent='';
    $b('budget-bulk-form').hidden=false;
    $b('budget-bulk-start').focus();
  });
  $b('budget-bulk-form').addEventListener('submit',async e=>{
    e.preventDefault();
    if(budgetBusy)return;
    try{
      const candidates=bulkCandidates().filter(({line})=>pendingBulkIds.has(line.id)),patch={};
      const choice=readBudgetChoice('budget-bulk',true);
      for(const {month,line} of candidates){
        Object.assign(patch,BudgetModel.autoBudgetPatch(budgetCache,month,line,choice));
      }
      if(Object.keys(patch).length && !await budgetWrite(patch,'Reprise enregistrée à partir de '+monthName(choice.start)+'.'))return;
      $b('budget-bulk-form').hidden=true;
      renderBulkControl();
    }catch(error){$b('budget-bulk-status').textContent=error.message;}
  });
  function shiftedMonth(delta){const [y,m]=budgetMonth.split('-').map(Number),d=new Date(y,m-1+delta,1);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;}
  $b('budget-month').addEventListener('change',e=>changeBudgetMonth(e.target.value));
  $b('budget-prev').addEventListener('click',()=>changeBudgetMonth(shiftedMonth(-1)));
  $b('budget-next').addEventListener('click',()=>changeBudgetMonth(shiftedMonth(1)));
  $b('budget-current').addEventListener('click',()=>changeBudgetMonth(todayMonthISO()));
  $b('budget-save-salary').addEventListener('click',async()=>{
    if(salarySaving)return;
    try{
      const s={jason:amountInput('budget-salary-jason'),aurore:amountInput('budget-salary-aurore'),defined:true};
      const month=salaryMonth, patch={['months/'+month+'/salaries']:s};
      salarySaving=true;
      renderExpenseSalary();
      if(await budgetWrite(patch,'Salaires enregistrés pour '+monthName(month)+'.',salaryMessage))salaryDirty=false;
    }catch(e){salaryMessage(e.message,true);}
    finally{salarySaving=false;if(isCurrent())renderExpenseSalary();}
  });
  function readBudgetChoice(prefix,isExpense){
    const start=$b(prefix+'-start').value;
    if(!BudgetModel.validMonth(start)){$b(prefix+'-start').focus();throw Error('Choisis le mois de départ.');}
    const payeur=isExpense?$b(prefix+'-payer').value:null;
    if(isExpense && !['Jason','Aurore'].includes(payeur)){$b(prefix+'-payer').focus();throw Error('Choisis qui avance la dépense pour calculer la part de chacun.');}
    return {enabled:true,start,payeur};
  }
  function sameBudgetChoice(a,b){
    if(!a?.enabled && !b?.enabled)return true;
    return !!a?.enabled===!!b?.enabled && a?.start===b?.start && (a?.payeur||null)===(b?.payeur||null);
  }
  function editorHelp(){
    const enabled=$b('budget-repeat').checked, isExpense=$b('budget-kind').value==='expense';
    const editingSeries=!!editingBudget?.recurring;
    const scheduled=!!editingBudget?.autoBudget?.enabled;
    for(const box of $b('tab-budget').querySelectorAll('[data-budget-repeat]')){
      box.checked=box.dataset.budgetRepeat===editingBudget?.id?enabled:box.defaultChecked;
    }
    $b('budget-income-list').hidden=isExpense;
    $b('budget-matching').hidden=editingBudget?.kind!=='expense'||!$b('budget-transactions').childElementCount;
    $b('budget-start-wrap').hidden=!enabled;
    $b('budget-payer-wrap').hidden=!enabled||!isExpense;
    $b('budget-frequency-wrap').hidden=!enabled && !editingSeries;
    $b('budget-frequency').disabled=editingSeries || scheduled || !enabled;
    const pending=enabled && $b('budget-start').value>budgetMonth && (!editingBudget || editingBudget.pendingOnly);
    $b('budget-amount-label').textContent=pending?'Montant du premier mois':'Montant de ce mois';
    const allowScope=editingSeries || (scheduled && enabled && !pending);
    $b('budget-scope-wrap').hidden=!allowScope;
    $b('budget-scope').disabled=!allowScope;
    if(enabled) $b('budget-editor-help').textContent=isExpense?'Dès le mois choisi, cette dépense entre dans le budget et dans le calcul de la somme que chacun doit à l’autre.':'Dès le mois choisi, ce revenu sera repris dans ton budget.';
    else if(editingBudget?.autoBudget?.enabled) $b('budget-editor-help').textContent='Enregistre pour arrêter la reprise automatique à partir du mois affiché.';
    else if(editingSeries) $b('budget-editor-help').textContent=isExpense?'Cette prévision mensuelle existe déjà. Tu peux activer sa reprise pour la compter dans la répartition des dépenses.':'Ce revenu a déjà une prévision mensuelle.';
    else $b('budget-editor-help').textContent='Cette ligne concerne seulement le mois affiché.';
  }
  function openBudgetEditor(line=null,quick=null,requestedChoice=null){
    if(!budgetLoaded)return;
    if(!$b('budget-editor').hidden&&!confirm('Remplacer la saisie de ligne en cours ?'))return;
    $b('budget-bulk-form').hidden=true;
    editingBudget=line;
    const presets={internet:{label:'Bouygues Telecom — Internet',frequency:'fixed'},electricite:{label:'Électricité',frequency:'variable'},loyer:{label:'Loyer',frequency:'fixed'}};
    const p=line||presets[quick]||{};
    $b('budget-editor-title').textContent=line?'Modifier la ligne':'Ajouter une ligne';
    $b('budget-label').value=p.label||'';$b('budget-kind').value=p.kind||'expense';
    $b('budget-repeat').checked=requestedChoice??!!line?.autoBudget?.enabled;
    $b('budget-start').value=line?.autoBudget?.start||budgetMonth;
    $b('budget-payer').value=line?.autoBudget?.payeur||'';
    $b('budget-frequency').value=p.frequency==='variable'?'variable':'fixed';
    $b('budget-kind').disabled=!!line;
    $b('budget-amount').value=p.amount==null?'':(p.amount/100).toFixed(2);
    $b('budget-scope').checked=false;
    $b('budget-delete-line').hidden=!line;
    $b('budget-editor-status').textContent='';
    $b('budget-matching').open=false;
    setRecapOpen($b('budget-lines-toggle'),true);
    $b('budget-editor').hidden=false;editorHelp();
    $b('budget-editor').scrollIntoView?.({behavior:'smooth',block:'center'});
    $b(requestedChoice===true?'budget-start':requestedChoice===false?'budget-save-line':'budget-label').focus();
    return true;
  }
  $b('budget-add').addEventListener('click',()=>openBudgetEditor());
  document.querySelectorAll('[data-budget-quick]').forEach(b=>b.addEventListener('click',()=>openBudgetEditor(null,b.dataset.budgetQuick)));
  $b('tab-budget').addEventListener('click',e=>{const b=e.target.closest('[data-budget-edit]');if(b)openBudgetEditor(BudgetModel.lines(budgetCache,budgetMonth).find(l=>l.id===b.dataset.budgetEdit));});
  $b('budget-frequency').addEventListener('change',editorHelp);
  $b('budget-kind').addEventListener('change',editorHelp);
  $b('budget-start').addEventListener('input',editorHelp);
  $b('budget-repeat').addEventListener('change',editorHelp);
  $b('tab-budget').addEventListener('change',e=>{
    const box=e.target.closest('[data-budget-repeat]');
    if(!box)return;
    const line=BudgetModel.lines(budgetCache,budgetMonth).find(l=>l.id===box.dataset.budgetRepeat);
    if(!line)return;
    const enabled=box.checked;
    if(!$b('budget-editor').hidden && editingBudget?.id===line.id){
      $b('budget-repeat').checked=enabled;
      editorHelp();
      $b(enabled?'budget-start':'budget-save-line').focus();
    }else if(!openBudgetEditor(line,null,enabled))box.checked=!!line.autoBudget?.enabled;
  });
  $b('budget-cancel-line').addEventListener('click',()=>{$b('budget-editor').hidden=true;editingBudget=null;renderBudget();$b('budget-add').focus();});
  $b('budget-editor').addEventListener('submit',async e=>{
    e.preventDefault();
    try{
      if(editingBudget){
        const current=BudgetModel.lines(budgetCache,budgetMonth).find(l=>l.id===editingBudget.id);
        if(!current ||
          current.recurring!==editingBudget.recurring || !sameBudgetChoice(current.autoBudget,editingBudget.autoBudget) || current.label!==editingBudget.label || current.amount!==editingBudget.amount)throw Error('Cette ligne a changé depuis son ouverture. Annule puis rouvre-la pour partir de la dernière version.');
      }
      const enabled=$b('budget-repeat').checked;
      const label=$b('budget-label').value.trim(),kind=$b('budget-kind').value,amount=amountInput('budget-amount');
      const frequency=enabled||editingBudget?.recurring?$b('budget-frequency').value:editingBudget?.frequency==='variable'?'variable':'once';
      if(!label)throw Error('Donne un nom à cette ligne.');
      if(!['income','expense'].includes(kind)||!['once','fixed','variable'].includes(frequency))throw Error('Choisis un type de ligne valide.');
      if(amount==null && frequency!=='variable')throw Error('Renseigne le montant de cette ligne.');
      const id=editingBudget?.id||bID(),line={label,kind,frequency,amount,active:true},patch={};
      const choice=enabled?readBudgetChoice('budget',kind==='expense'):{enabled:false,start:budgetMonth,payeur:null};
      const settingsChanged=!sameBudgetChoice(choice,editingBudget?.autoBudget);
      if(settingsChanged){
        Object.assign(patch,BudgetModel.autoBudgetPatch(budgetCache,budgetMonth,{...editingBudget,...line,id,recurring:!!editingBudget?.recurring},choice));
      }
      const detailsChanged=!!editingBudget && (editingBudget.label!==label || (editingBudget.amount??null)!==amount ||
        (enabled && !editingBudget.recurring && (editingBudget.frequency==='variable')!==(frequency==='variable')));
      if((!editingBudget && !settingsChanged) || detailsChanged || (editingBudget && !$b('budget-scope').disabled && $b('budget-scope').checked)){
        const own=bMonthPath()+'/lines/'+id, override=bMonthPath()+'/overrides/'+id;
        const stoppedHere=settingsChanged && !enabled && Object.hasOwn(patch,own);
        if(!editingBudget?.recurring || stoppedHere){
          patch[own]={...line,frequency:frequency==='variable'?'variable':'once'};
        }else if($b('budget-scope').checked){
          patch[`templates/${id}/versions/${budgetMonth}`]={...line,amount:frequency==='variable'?null:amount};
          patch[override]=frequency==='variable'?line:null;
        }else{
          patch[override]=line;
        }
        if(editingBudget?.pendingOnly && enabled && choice.start>budgetMonth){
          Object.assign(patch,BudgetModel.pendingFieldsPatch(budgetMonth,id,line,choice.start));
        }else if(editingBudget?.autoBudget?.enabled && !editingBudget.recurring && enabled && choice.start>budgetMonth && $b('budget-scope').checked){
          patch[`templates/${id}/versions/${choice.start}`]={...line,amount:frequency==='variable'?null:amount};
        }
      }
      if(!Object.keys(patch).length || await budgetWrite(patch,'Ligne enregistrée.')){$b('budget-editor').hidden=true;editingBudget=null;$b('budget-add').focus();}
    }catch(e){$b('budget-editor-status').textContent=e.message;}
  });
  $b('budget-delete-line').addEventListener('click',async()=>{
    const l=editingBudget;if(!l)return;
    const schedule=budgetCache.autoBudget?.[l.id];
    const cancelSource=!l.recurring && schedule?.origin===budgetMonth && l.autoBudget?.enabled && l.autoBudget.start>budgetMonth;
    const onward=l.recurring&&$b('budget-scope').checked;
    const question=cancelSource?'Supprimer cette ligne et annuler sa reprise programmée pour '+monthName(l.autoBudget.start)+' ?':
      onward?'Arrêter cette ligne à partir de ce mois ? Les mois antérieurs sont conservés.':'Retirer cette ligne uniquement pour ce mois ?';
    if(!confirm(question))return;
    const patch={};
    if(l.autoBudget?.enabled && (onward||cancelSource)){
      Object.assign(patch,BudgetModel.autoBudgetPatch(budgetCache,budgetMonth,l,{enabled:false,start:budgetMonth,payeur:null}));
    }
    if(!l.recurring)patch[bMonthPath()+'/lines/'+l.id]=null;
    else if(onward){
      for(const m of Object.keys(budgetCache.templates?.[l.id]?.versions||{}))if(m>budgetMonth)patch[`templates/${l.id}/versions/${m}`]=null;
      for(const m of Object.keys(budgetCache.months||{}))if(m>budgetMonth&&budgetCache.months[m].overrides?.[l.id])patch[`months/${m}/overrides/${l.id}`]=null;
      patch[`templates/${l.id}/versions/${budgetMonth}`]={label:l.label,kind:l.kind,frequency:l.frequency,amount:l.amount??null,active:false};patch[bMonthPath()+'/overrides/'+l.id]=null;
      patch[bMonthPath()+'/lines/'+l.id]=null;}
    else patch[bMonthPath()+'/overrides/'+l.id]={label:l.label,kind:l.kind,frequency:l.frequency,amount:l.amount??null,active:false};
    if(await budgetWrite(patch,'Ligne retirée.')){$b('budget-editor').hidden=true;editingBudget=null;}
  });
  $b('budget-transactions').addEventListener('change',async e=>{
    const sel=e.target.closest('[data-budget-link]');if(!sel)return;
    if(!await budgetWrite({[bMonthPath()+'/links/'+sel.dataset.budgetLink]:sel.value||null},'Rapprochement enregistré : la dépense est comptée une seule fois.'))renderBudget();
  });

  // ===== AUTHENTIFICATION =====
  let signingIn = false;
  submitLogin = async () => {
    if (signingIn) return;
    const email = emailInput.value.trim();
    const password = passwordInput.value;
    if (!email || !password) {
      loginError.textContent = 'Renseigne ton adresse e-mail et ton mot de passe.';
      return;
    }
    if (local) {
      await bootAccounts(false, { email, password });
      return;
    }
    signingIn = true;
    loginButton.disabled = true;
    loginError.textContent = '';
    try {
      await signInWithEmailAndPassword(auth, email, password);
    } catch (error) {
      if (!isCurrent()) return;
      if (['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found'].includes(error.code)) {
        loginError.textContent = 'Adresse e-mail ou mot de passe incorrect.';
      } else if (error.code === 'auth/too-many-requests') {
        loginError.textContent = 'Trop de tentatives. Réessaie plus tard.';
      } else {
        loginError.textContent = 'Connexion impossible. Vérifie ton réseau puis réessaie.';
      }
    } finally {
      signingIn = false;
      if (isCurrent()) loginButton.disabled = false;
    }
  };
  loginButton.disabled = false;
  const logoutButton = document.getElementById('logout-btn');
  if (local) logoutButton.textContent = 'Fermer';
  logoutButton.addEventListener('click', async () => {
    try {
      await signOut(auth);
    } catch (error) {
      onStatus('La déconnexion a échoué. Réessaie.', true);
    }
  });

  let sessionUid = null;
  const stopAuth=onAuthStateChanged(auth, (user) => {
    if(!isCurrent())return;
    if (!local && sessionUid && user?.uid !== sessionUid) {
      // Discard the previous account's cached totals, inputs and listeners before showing another session.
      bootAccounts(false);
      return;
    }
    sessionUid = user?.uid ?? null;
    if (user) {
      loginOverlay.hidden = true;
      appContent.hidden = false;
      loginOverlay.style.display = 'none';
      appContent.style.display = 'block';
      document.dispatchEvent(new CustomEvent('accounts:session', { detail: { authenticated: true, local } }));
      passwordInput.value = '';
      document.getElementById('date-dep-jason').value  = todayISO();
      document.getElementById('date-dep-aurore').value = todayISO();
      document.getElementById('filtre-mois').value = moisFiltre;
      document.getElementById('quick-date').value = todayISO();
      for(const p of ['jason','aurore'])document.getElementById('date-fact-'+p).value=todayISO();
      onStatus(local ? (store.storageIssue || (store.memoryOnly
        ? 'Session temporaire. Exporte tes données avant de fermer.'
        : 'Mode local · Les données restent sur cet appareil.')) : '', Boolean(store.storageIssue));
      document.getElementById('local-backup').hidden=!local;
      demarrerEcoutes();
      listenBudget();
    } else {
      appContent.hidden = true;
      loginOverlay.hidden = false;
      loginOverlay.style.removeProperty('display');
      appContent.style.display = 'none';
      document.dispatchEvent(new CustomEvent('accounts:session', { detail: { authenticated: false, local } }));
      [unsubFact, unsubDep, unsubSal, unsubLibFact, unsubLibDep, unsubBudget].forEach(u => u && u());
      unsubFact = unsubDep = unsubSal = unsubLibFact = unsubLibDep = unsubBudget = null; budgetLoaded=false;
      clearHouseSession();
      depensesLoaded=false;
      rawExpenses={};
      rawBudget={};
      libellesDepensesCache={};
      refreshAccountViews();
      salaryDirty=false;
      salaryMessage('');
      renderExpenseSalary();
    }
  });

  disposeSession = () => {
    stopAuth();
    for (const stop of [unsubFact, unsubDep, unsubSal, unsubLibFact, unsubLibDep, unsubBudget]) stop?.();
    store.dispose();
  };
  document.getElementById('local-export').addEventListener('click', () => {
    try {
      const backup = { format: 'comptes-jason-aurore', version: 1, data: store.exportLocal() };
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'comptes-sauvegarde-' + todayISO() + '.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (error) {
      onStatus(error.message, true);
    }
  });

  const quickForm = document.getElementById('quick-entry');
  const quickStatus = document.getElementById('quick-status');
  const quickDialog=$b('quick-dialog');
  const quickFields=['target','amount','payer','date','label','comment'];
  let quickSaving=false, editingPurchase=null, quickDraft=null;
  function editPurchase(row){
    if(quickSaving || quickDialog.open)return;
    quickDraft=quickFields.map(k=>$b('quick-'+k).value);
    editingPurchase=row;
    $b('quick-dialog-title').textContent='Modifier la dépense';
    $b('quick-target').value='budget';
    $b('quick-target').disabled=true;
    $b('quick-amount').value=row.montant.toFixed(2);
    $b('quick-payer').value=row.payeur;
    $b('quick-date').value=tsToDateISO(row.date);
    $b('quick-label').value=row.description;
    $b('quick-comment').value=row.commentaire;
    quickStatus.textContent='';
    quickDialog.showModal();
  }
  quickDialog.addEventListener('close',()=>{
    if(!editingPurchase)return;
    quickFields.forEach((k,i)=>{$b('quick-'+k).value=quickDraft[i];});
    $b('quick-target').disabled=false;
    $b('quick-dialog-title').textContent='Saisie rapide';
    editingPurchase=null;
    quickDraft=null;
  });
  quickDialog.addEventListener('cancel',e=>{if(quickSaving)e.preventDefault();});
  function showMonthlyDetails(month){
    changeExpensePeriod(month);
    if(moisFiltre!==month)return;
    document.querySelector('.tab[data-tab="depenses"]').click();
    setRecapOpen($b('depenses-detail-toggle'),true);
    $b('depenses-detail-title').focus({preventScroll:true});
    $b('depenses-detail-title').scrollIntoView({block:'start'});
  }
  $b('quick-view-expenses').addEventListener('click',e=>{
    quickDialog.close();
    showMonthlyDetails(e.currentTarget.dataset.month);
  });
  quickDialog.addEventListener('close',()=>{$b('quick-view-expenses').hidden=true;});
  quickForm.addEventListener('input',()=>{$b('quick-view-expenses').hidden=true;});
  quickForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (quickSaving) return;
    quickStatus.classList.remove('is-error');
    const target = $b('quick-target').value;
    const label = $b('quick-label').value.trim();
    const comment = $b('quick-comment').value.trim();
    const payer = $b('quick-payer').value;
    const date = $b('quick-date').value;
    const rawAmount = $b('quick-amount').value.trim().replace(',', '.');
    const cents = Math.round(Number(rawAmount) * 100);
    const validDate = /^\d{4}-\d{2}-\d{2}$/.test(date) && tsToDateISO(dateISOtoTimestamp(date)) === date;
    if (!['facture', 'budget'].includes(target) || !['Jason', 'Aurore'].includes(payer) ||
        !validDate || !label || label.length > 80 || comment.length > 2000 || !/^\d+(?:\.\d{1,2})?$/.test(rawAmount) ||
        !Number.isSafeInteger(cents) || cents <= 0 || cents > 10000000000) {
      quickStatus.classList.add('is-error');
      quickStatus.textContent = 'Renseigne le motif, un montant positif, une date valide et la personne qui a payé.';
      return;
    }
    if (!auth.currentUser || (target === 'facture' ? !houseInvoicesLoaded : !budgetLoaded)) {
      quickStatus.classList.add('is-error');
      quickStatus.textContent = 'Les données ne sont pas encore disponibles. Vérifie la connexion et les droits du compte.';
      return;
    }
    const submit = quickForm.querySelector('[type="submit"]');
    quickSaving = true;
    quickDialog.querySelector('[data-quick-close]').disabled=true;
    $b('quick-view-expenses').hidden=true;
    submit.disabled = true;
    quickStatus.textContent = 'Enregistrement en cours…';
    const record = { description: label, commentaire: comment || null, payeur: payer, montant: cents / 100, date: dateISOtoTimestamp(date), paye: false };
    try {
      if(editingPurchase){
        const timestamp=tsToDateISO(editingPurchase.date)===date?editingPurchase.date:record.date;
        await saveMonthlyPurchase(editingPurchase,date.slice(0,7),BudgetModel.purchase(label,cents,payer,timestamp,comment));
        if(!isCurrent())return;
        quickDialog.close();
        if(moisFiltre && moisFiltre!==date.slice(0,7))changeExpensePeriod(date.slice(0,7));
        $b('depenses-paid-status').classList.remove('is-error');
        $b('depenses-paid-status').textContent='Dépense modifiée pour '+monthName(date.slice(0,7))+'.';
        return;
      }
      if (target === 'facture') {
        await push(facturesRef, { ...record, remboursement: false });
      } else {
        const path = 'months/' + date.slice(0, 7) + '/lines/' + bID();
        await update(budgetRef, { [path]: BudgetModel.purchase(label, cents, payer, record.date, comment) });
      }
      if (!isCurrent()) return;
      $b('quick-amount').value = '';
      $b('quick-label').value = '';
      $b('quick-comment').value = '';
      quickStatus.textContent = target === 'facture' ? 'Facture maison enregistrée.' : 'Dépense enregistrée dans le détail de ' + monthName(date.slice(0, 7)) + '.';
      if(target==='budget'){
        $b('quick-view-expenses').dataset.month=date.slice(0,7);
        $b('quick-view-expenses').hidden=false;
      }
    } catch (error) {
      if (!isCurrent()) return;
      quickStatus.classList.add('is-error');
      quickStatus.textContent = editingPurchase ? error.message : 'Enregistrement impossible. Ta saisie est conservée. Vérifie ta connexion et les droits du compte.';
    } finally {
      quickSaving = false;
      quickDialog.querySelector('[data-quick-close]').disabled=false;
      submit.disabled = false;
    }
  });
  // ===== AJOUT FACTURES MAISON (70/30) =====
  async function ajouterFacture(personne) {
    const isJ = personne === 'Jason';
    const descEl = document.getElementById(isJ ? 'desc-jason' : 'desc-aurore');
    const montEl = document.getElementById(isJ ? 'montant-jason' : 'montant-aurore');
    const commEl = document.getElementById(isJ ? 'comm-jason' : 'comm-aurore');
    const rembEl = document.getElementById(isJ ? 'remb-jason' : 'remb-aurore');
    const description = descEl.value.trim();
    const montant = parseFloat(montEl.value);
    const commentaire = commEl.value.trim();
    const remboursement = rembEl.checked;
    if (!description) { alert('Indique pour quoi est la facture.'); return; }
    if (isNaN(montant) || montant <= 0) { alert('Montant invalide.'); return; }
    await push(facturesRef, {
      payeur: personne, description, montant,
      commentaire: commentaire || null,
      remboursement,
      date: dateISOtoTimestamp(document.getElementById(isJ ? 'date-fact-jason' : 'date-fact-aurore').value), paye: false
    });
    descEl.value = ''; montEl.value = ''; commEl.value = '';
    rembEl.checked = false;
    descEl.focus();
  }
  for (const payer of ['Jason', 'Aurore']) {
    const button = document.getElementById('btn-' + payer.toLowerCase());
    button.addEventListener('click', () => submitOnce(button, () => ajouterFacture(payer)));
  }

  // Les prêts gardent leur historique, mais disposent de calculs indépendants des travaux.
  const defaultLoanPeople = ['Jason','Aurore','Zack','Jayce'];
  let loanPeople = [...defaultLoanPeople], loanPersonSaving = false, loanPeopleSignature = '';
  const $loan = id => document.getElementById(id);
  let loanEditingId = null, loanSaving = false;
  const cleanLoanName = value => typeof value === 'string' ? value.trim().replace(/\s+/g,' ') : '';
  const compareLoanName = value => cleanLoanName(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('fr-FR');
  function refreshLoanPeople() {
    const registered = Object.values(budgetCache.loanPeople || {}).map(person =>
      [cleanLoanName(person?.firstName),cleanLoanName(person?.lastName)].filter(Boolean).join(' ')
    ).filter(Boolean);
    // Les noms présents dans l'historique restent disponibles même avant le chargement du carnet.
    const historical = Object.values(facturesCache).filter(item => item.type === 'pret')
      .flatMap(item => [item.preteur || item.payeur,item.emprunteur]).filter(name => typeof name === 'string' && name.trim());
    loanPeople = [...defaultLoanPeople,...[...new Set([...registered,...historical])].filter(name => !defaultLoanPeople.includes(name)).sort((a,b) => a.localeCompare(b,'fr'))];
    const signature = JSON.stringify(loanPeople);
    if(signature === loanPeopleSignature)return;
    loanPeopleSignature = signature;
    for(const id of ['loan-lender','loan-borrower','loan-filter']) {
      const select = $loan(id), current = select.value;
      select.innerHTML = '';
      function option(parent,value,label) {const node=document.createElement('option');node.value=value;node.textContent=label;parent.appendChild(node);}
      if(id === 'loan-filter') option(select,'','Tout le monde');
      for(const name of ['Jason','Aurore'])option(select,name,name);
      const children=document.createElement('optgroup');children.label='Enfants';select.appendChild(children);
      for(const name of ['Zack','Jayce'])option(children,name,name+' · enfant');
      const others=loanPeople.filter(name=>!defaultLoanPeople.includes(name));
      if(others.length){const group=document.createElement('optgroup');group.label='Autres personnes';select.appendChild(group);others.forEach(name=>option(group,name,name));}
      select.value = loanPeople.includes(current) || (id==='loan-filter'&&current==='') ? current : id==='loan-filter'?'':id==='loan-lender'?'Jason':'Aurore';
    }
    const list=$loan('loan-person-list');list.innerHTML='';
    for(const name of loanPeople){const chip=document.createElement('span');chip.textContent=name;if(['Zack','Jayce'].includes(name)){chip.textContent+=' · enfant';chip.className='loans-child';}list.appendChild(chip);}
  }
  function readLoan(id, data) {
    const lender = data.preteur || data.payeur || '';
    const borrower = data.emprunteur || (lender === 'Jason' ? 'Aurore' : lender === 'Aurore' ? 'Jason' : '');
    const amount = Math.round(Number(data.montant) * 100);
    const percentage = Math.min(100, Math.max(1, Number(data.pourcentage) || 100));
    const valid = loanPeople.includes(lender) && loanPeople.includes(borrower) && lender !== borrower && Number.isFinite(amount) && amount > 0;
    return {id, data, lender, borrower, amount, percentage, due: Number.isFinite(amount) ? Math.round(amount * percentage / 100) : 0, valid};
  }
  function allLoans() {
    return Object.entries(facturesCache).filter(([,data]) => data.type === 'pret')
      .map(([id,data]) => readLoan(id,data)).sort((a,b) => Number(b.data.date) - Number(a.data.date));
  }
  function loanBalances(loans) {
    const pairs = new Map();
    for (const loan of loans) {
      if (loan.data.paye || !loan.valid) continue;
      const names = [loan.lender,loan.borrower].sort((a,b) => loanPeople.indexOf(a) - loanPeople.indexOf(b));
      const key = JSON.stringify(names);
      const pair = pairs.get(key) || {names, amount:0};
      pair.amount += loan.lender === names[0] ? loan.due : -loan.due;
      pairs.set(key,pair);
    }
    return [...pairs.values()].filter(pair => pair.amount !== 0).map(pair => ({
      lender: pair.amount > 0 ? pair.names[0] : pair.names[1],
      borrower: pair.amount > 0 ? pair.names[1] : pair.names[0],
      amount: Math.abs(pair.amount)
    }));
  }
  function loanBalanceMarkup(balances) {
    return balances.map(b => `<div class="loan-balance loan-balance-row"><span><strong>${escapeHtml(b.borrower)}</strong> doit à ${escapeHtml(b.lender)}</span><strong>${euro(b.amount)}</strong></div>`).join('');
  }
  function rendrePrets() {
    refreshLoanPeople();
    const all = allLoans();
    const filter = $loan('loan-filter').value;
    const loans = all.filter(loan => !filter || loan.lender === filter || loan.borrower === filter);
    const open = loans.filter(loan => !loan.data.paye);
    const balances = loanBalances(loans);
    $loan('loan-count').textContent = loans.length+' prêt'+(loans.length===1?'':'s')+' · '+open.length+' à régler';
    $loan('loan-balances').innerHTML = loanBalanceMarkup(balances) || '<p class="loans-help">'+(open.length ? 'Les soldes entre personnes sont équilibrés.' : 'Aucun remboursement en attente.')+'</p>';
    if(loans.some(loan => !loan.valid)) $loan('loan-balances').innerHTML += '<p class="loan-warning">Un prêt comporte des informations à compléter. Modifie sa ligne ; il n’est pas inclus dans les soldes.</p>';
    $loan('loan-total-lent').textContent = euro(loans.reduce((sum,loan) => sum+(Number.isFinite(loan.amount)?loan.amount:0),0));
    $loan('loan-total-due').textContent = euro(balances.reduce((sum,b) => sum+b.amount,0));
    const tbody = $loan('tbody-prets');
    tbody.innerHTML = '';
    if (!loans.length) { tbody.innerHTML = '<tr><td colspan="7" class="empty">Aucun prêt pour cette sélection.</td></tr>'; return; }
    for (const loan of loans) {
      const f = loan.data;
      const row = document.createElement('tr');
      if(f.paye) row.classList.add('loan-paid');
      const date = new Date(Number(f.date)).toLocaleDateString('fr-FR');
      row.innerHTML = `<td>${escapeHtml(date)}</td><td><strong>${escapeHtml(loan.lender || 'À préciser')}</strong><span class="comment-line">vers ${escapeHtml(loan.borrower || 'À préciser')}</span></td>
        <td>${escapeHtml(f.description)}${f.commentaire ? '<span class="comment-line">'+escapeHtml(f.commentaire)+'</span>':''}</td>
        <td class="loans-amount-cell">${euro(loan.amount)}</td><td class="loans-amount-cell">${euro(loan.due)}<span class="comment-line">${loan.percentage.toLocaleString('fr-FR')} % du prêt</span></td>
        <td><input type="checkbox" data-loan-paid data-id="${escapeHtml(loan.id)}" ${f.paye?'checked':''} aria-label="Prêt remboursé : ${escapeHtml(f.description)}"></td>
        <td class="actions"><button type="button" data-loan-action="edit" data-id="${escapeHtml(loan.id)}" title="Modifier le prêt">✏️</button><button type="button" class="delete" data-loan-action="delete" data-id="${escapeHtml(loan.id)}" title="Supprimer le prêt">🗑️</button></td>`;
      tbody.appendChild(row);
    }
  }
  function loanMessage(message, error=false) {
    $loan('loan-status').textContent = message;
    $loan('loan-status').classList.toggle('is-error',error);
  }
  function previewLoan() {
    const amount = Number($loan('loan-amount').value);
    const percentage = Number($loan('loan-percentage').value);
    const lender = $loan('loan-lender').value, borrower = $loan('loan-borrower').value;
    $loan('loan-preview').textContent = amount>0 && Number.isFinite(amount) && percentage>=1 && percentage<=100 && lender!==borrower
      ? borrower+' devra '+euro(Math.round(Math.round(amount*100)*percentage/100))+' à '+lender+'.'
      : 'Le pourcentage définit la part du prêt à rembourser.';
  }
  function finishLoanEditing() {
    loanEditingId = null;
    $loan('loan-form-title').textContent = 'Ajouter un prêt';
    $loan('loan-save').textContent = '+ Ajouter le prêt';
    $loan('loan-cancel').hidden = true;
    for(const id of ['loan-description','loan-amount','loan-comment']) $loan(id).value='';
    previewLoan();
  }
  $loan('loan-date').value = todayISO();
  $loan('loan-person-form').addEventListener('submit',async e=>{
    e.preventDefault();
    if(loanPersonSaving)return;
    const status=$loan('loan-person-status');
    const message=(text,error=false)=>{status.textContent=text;status.classList.toggle('is-error',error);};
    const firstName=cleanLoanName($loan('loan-person-first').value),lastName=cleanLoanName($loan('loan-person-last').value);
    if(!firstName){message('Indique au moins le prénom.',true);return;}
    if(firstName.length>40||lastName.length>40){message('Utilise au maximum 40 caractères par champ.',true);return;}
    const fullName=[firstName,lastName].filter(Boolean).join(' ');
    refreshLoanPeople();
    if(loanPeople.some(name=>compareLoanName(name)===compareLoanName(fullName))){message('Cette personne figure déjà dans la liste.',true);return;}
    if(!budgetLoaded){message('La liste ne peut pas encore être enregistrée. Vérifie la connexion et réessaie.',true);return;}
    loanPersonSaving=true;
    const controls=[...$loan('loan-person-form').querySelectorAll('input,button')];controls.forEach(control=>control.disabled=true);
    message('Enregistrement…');
    try {
      await push(ref(db,'budgetMensuel/loanPeople'),{firstName,lastName});
      if(!isCurrent())return;
      $loan('loan-person-first').value='';$loan('loan-person-last').value='';
      message(fullName+' est ajouté à la liste des prêteurs, bénéficiaires et filtres.');
    } catch(error) {if(isCurrent())message('La personne n’a pas pu être enregistrée. Vérifie la connexion ou le stockage, puis réessaie.',true);}
    finally {loanPersonSaving=false;controls.forEach(control=>control.disabled=false);}
  });
  $loan('loan-form').addEventListener('input',previewLoan);
  $loan('loan-form').addEventListener('change',previewLoan);
  $loan('loan-filter').addEventListener('change',rendrePrets);

  $loan('loan-cancel').addEventListener('click',()=>{if(loanSaving)return;finishLoanEditing();loanMessage('Modification annulée.');});
  $loan('loan-form').addEventListener('submit',async e=>{
    e.preventDefault();
    if(loanSaving)return;
    const lender=$loan('loan-lender').value, borrower=$loan('loan-borrower').value;
    const description=$loan('loan-description').value.trim();
    const amount=Number($loan('loan-amount').value), percentage=Number($loan('loan-percentage').value);
    const date=$loan('loan-date').value;
    if(!loanPeople.includes(lender)||!loanPeople.includes(borrower)||lender===borrower){loanMessage('Choisis deux personnes différentes.',true);return;}
    if(!description){loanMessage('Indique le motif du prêt.',true);return;}
    if(!Number.isFinite(amount)||amount<=0||Math.round(amount*100)<1){loanMessage('Indique un montant supérieur à zéro.',true);return;}
    if(!Number.isFinite(percentage)||percentage<1||percentage>100){loanMessage('Le pourcentage doit être compris entre 1 et 100.',true);return;}
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||tsToDateISO(dateISOtoTimestamp(date))!==date){loanMessage('Choisis une date valide.',true);return;}
    const id=loanEditingId;
    if(id && facturesCache[id]?.type!=='pret'){loanMessage('Ce prêt n’existe plus. Annule pour commencer une nouvelle saisie.',true);return;}
    const record={type:'pret',payeur:lender,preteur:lender,emprunteur:borrower,description,montant:Math.round(amount*100)/100,pourcentage:percentage,commentaire:$loan('loan-comment').value.trim()||null,remboursement:false,date:dateISOtoTimestamp(date)};
    loanSaving=true;
    const controls=[...$loan('loan-form').querySelectorAll('input,select,textarea,button')];
    controls.forEach(control=>control.disabled=true);
    loanMessage('Enregistrement…');
    try {
      if(id) await update(ref(db,'factures/'+id),record);
      else await push(facturesRef,{...record,paye:false});
      if(!isCurrent())return;
      finishLoanEditing();loanMessage(id?'Prêt modifié.':'Prêt ajouté.');
    } catch(error) { if(isCurrent())loanMessage('Enregistrement impossible. Vérifie la connexion ou le stockage, puis réessaie.',true); }
    finally { loanSaving=false;controls.forEach(control=>control.disabled=false); }
  });
  $loan('tbody-prets').addEventListener('change',async e=>{
    const checkbox=e.target.closest('input[data-loan-paid]');
    if(!checkbox)return;
    const id=checkbox.dataset.id, item=facturesCache[id];
    if(item?.type!=='pret')return;
    checkbox.disabled=true;
    try {await update(ref(db,'factures/'+id),{paye:checkbox.checked});}
    catch(error) {checkbox.checked=!!item.paye;loanMessage('Le remboursement n’a pas été enregistré. Réessaie.',true);}
    finally {checkbox.disabled=false;}
  });
  $loan('tbody-prets').addEventListener('click',async e=>{
    const button=e.target.closest('button[data-loan-action]');
    if(!button||loanSaving)return;
    const id=button.dataset.id, item=facturesCache[id];
    if(item?.type!=='pret')return;
    if(button.dataset.loanAction==='edit') {
      const loan=readLoan(id,item);
      loanEditingId=id;
      $loan('loan-form-title').textContent='Modifier le prêt';
      $loan('loan-save').textContent='Enregistrer les modifications';
      $loan('loan-cancel').hidden=false;
      $loan('loan-lender').value=loan.lender;
      $loan('loan-borrower').value=loan.borrower;
      $loan('loan-description').value=item.description||'';
      $loan('loan-amount').value=Number.isFinite(loan.amount)?(loan.amount/100).toFixed(2):'';
      $loan('loan-percentage').value=loan.percentage;
      $loan('loan-date').value=Number.isFinite(Number(item.date))?tsToDateISO(Number(item.date)):todayISO();
      $loan('loan-comment').value=item.commentaire||'';
      previewLoan();loanMessage('Modifie les informations puis enregistre.');
      $loan('loan-form').scrollIntoView?.({behavior:'smooth',block:'start'});
      $loan('loan-description').focus();
    } else if(button.dataset.loanAction==='delete' && confirm('Supprimer ce prêt définitivement ?')) {
      button.disabled=true;
      try {await remove(ref(db,'factures/'+id));if(!isCurrent())return;if(loanEditingId===id)finishLoanEditing();loanMessage('Prêt supprimé.');}
      catch(error){button.disabled=false;loanMessage('La suppression n’a pas été enregistrée. Réessaie.',true);}
    }
  });
  previewLoan();


  // ===== AJOUT DÉPENSES (prorata + date + commentaire) =====
  async function ajouterDepense(personne) {
    const isJ = personne === 'Jason';
    const descEl = document.getElementById(isJ ? 'desc-dep-jason' : 'desc-dep-aurore');
    const montEl = document.getElementById(isJ ? 'montant-dep-jason' : 'montant-dep-aurore');
    const dateEl = document.getElementById(isJ ? 'date-dep-jason' : 'date-dep-aurore');
    const commEl = document.getElementById(isJ ? 'comm-dep-jason' : 'comm-dep-aurore');
    const description = descEl.value.trim();
    const montant = parseFloat(montEl.value);
    const dateStr = dateEl.value;
    const commentaire = commEl.value.trim();
    if (!description) { alert('Indique pour quoi est la dépense.'); return; }
    if (isNaN(montant) || montant <= 0) { alert('Montant invalide.'); return; }
    const ts = dateISOtoTimestamp(dateStr);
    await push(depensesRef, {
      payeur: personne, description, montant,
      commentaire: commentaire || null,
      date: ts, paye: false
    });
    montEl.value = ''; commEl.value = '';
    montEl.focus();
  }
  for (const payer of ['Jason', 'Aurore']) {
    const button = document.getElementById('btn-dep-' + payer.toLowerCase());
    button.addEventListener('click', () => submitOnce(button, () => ajouterDepense(payer)));
  }

  // ===== LIBELLÉS RAPIDES (2 listes séparées) =====
  function setupAddLibelle(inputId, btnId, dbRef, getCache) {
    const btn = document.getElementById(btnId);
    const input = document.getElementById(inputId);
    const include=dbRef===libellesDepensesRef ? $b('new-libelle-food') : null;
    let matched=false, chosen=false;
    if(include){
      include.addEventListener('change',()=>{chosen=true;});
      input.addEventListener('input',()=>{
        const next=food.includes(input.value);
        if(!storeName(input.value))chosen=false;
        if(!chosen || next || matched)include.checked=next;
        matched=next;
      });
    }
    btn.addEventListener('click', () => submitOnce(btn, async () => {
      const nom = storeName(input.value);
      if (!nom) return;
      const existe = Object.values(getCache()).some(l => storeKey(l?.nom)===storeKey(nom));
      if (existe) { alert('Cette enseigne existe déjà dans cet onglet.'); return; }
      if(include && chosen && include.checked!==food.includes(nom)){
        if(!individualPaidReady())throw Error('Budget indisponible');
        // Une seule écriture pour le favori et le choix explicite de classement.
        await update(ref(db),{
          ['libellesDepenses/'+bID()]:{nom},
          ['budgetMensuel/'+foodPath(nom)]:include.checked?nom:null
        });
      }else await push(dbRef,{nom});
      input.value = '';
      if(include){include.checked=false;matched=false;chosen=false;}
    }));
    input.addEventListener('keydown', e => { if (e.key === 'Enter') btn.click(); });
  }
  setupAddLibelle('new-libelle-factures', 'btn-add-libelle-factures', libellesFacturesRef, () => libellesFacturesCache);
  setupAddLibelle('new-libelle-depenses', 'btn-add-libelle-depenses', libellesDepensesRef, () => libellesDepensesCache);

  function rendreListeLibelles(cache, containerId, descJasonId, descAuroreId, dbPath, emptyMsg) {
    const items = Object.entries(cache).map(([id, l]) => ({ id, nom: storeName(l?.nom) }));
    items.sort((a, b) => a.nom.localeCompare(b.nom, 'fr', { sensitivity: 'base' }));
    const list = document.getElementById(containerId);
    if (items.length === 0) {
      list.innerHTML = `<span class="empty-libelles">${emptyMsg}</span>`;
      return;
    }
    list.innerHTML = '';
    items.forEach(l => {
      const chip = document.createElement('div');
      chip.className = 'libelle-chip';
      chip.innerHTML = `<span class="lib-name">${escapeHtml(l.nom)}</span><button class="lib-remove" title="Supprimer">×</button>`;
      chip.querySelector('.lib-name').addEventListener('click', () => {
        document.getElementById(descJasonId).value = l.nom;
        document.getElementById(descAuroreId).value = l.nom;
      });
      chip.querySelector('.lib-remove').addEventListener('click', (e) => {
        e.stopPropagation();
        if (confirm(`Supprimer "${l.nom}" ?`)) {
          submitOnce(e.currentTarget, () => remove(ref(db, dbPath + '/' + l.id)));
        }
      });
      list.appendChild(chip);
    });
  }

  function rendreLibellesFactures() {
    rendreListeLibelles(
      libellesFacturesCache, 'libelles-list-factures',
      'desc-jason', 'desc-aurore', 'libellesFactures',
      'Aucune enseigne. Ajoute "EDF", "Free", "Veolia"…'
    );
  }
  function rendreLibellesDepenses() {
    rendreListeLibelles(
      libellesDepensesCache, 'libelles-list-depenses',
      'desc-dep-jason', 'desc-dep-aurore', 'libellesDepenses',
      'Aucune enseigne. Ajoute "Lidl", "SuperU", "Engie"…'
    );
  }

  // ===== FILTRE PAR MOIS =====
  function changeExpensePeriod(month){
    if(month && !BudgetModel.validMonth(month))return;
    if(month && month!==salaryMonth){
      if(salarySaving || (salaryDirty && !confirm('Changer de mois sans enregistrer les salaires de '+monthName(salaryMonth)+' ?'))){
        $b('filtre-mois').value=moisFiltre;
        $b('depenses-salary-month').value=salaryMonth;
        return;
      }
      salaryMonth=month;
      salaryDirty=false;
      salaryMessage('');
    }
    excludedMonths.clear();
    $b('depenses-selection-status').textContent='';
    moisFiltre=month;
    $b('depenses-paid-status').textContent='';
    $b('filtre-mois').value=month;
    rendreDepenses();
  }
  $b('filtre-mois').addEventListener('change',e=>changeExpensePeriod(e.target.value));
  function showExpenseMonths(){
    changeExpensePeriod('');
    setRecapOpen($b('depenses-recap-toggle'),true);
    $b('depenses-recap').scrollIntoView({block:'start'});
  }
  $b('btn-mois-tous').addEventListener('click',showExpenseMonths);
  $b('depenses-pick-months').addEventListener('click',()=>{
    if(moisFiltre)showExpenseMonths();
    else changeExpensePeriod(salaryMonth);
  });
  $b('depenses-open-months').addEventListener('change',e=>{
    if(moisFiltre || !individualPaidReady())return;
    const input=e.target, month=input.dataset.includeMonth;
    if(input.id==='depenses-select-all'){
      excludedMonths.clear();
      if(!input.checked)for(const row of paidRowsFor(''))excludedMonths.add(expenseMonth(row));
    }else if(month){
      if(input.checked)excludedMonths.delete(month);
      else excludedMonths.add(month);
    }else return;
    $b('depenses-selection-status').textContent='';
    $b('depenses-paid-status').textContent='';
    rendreDepenses();
  });
  $b('depenses-salary-month').addEventListener('change',e=>{
    if(BudgetModel.validMonth(e.target.value))changeExpensePeriod(e.target.value);
    else e.target.value=salaryMonth;
  });

  // ===== ACTIONS sur les 2 tableaux =====
  function setupTableActions(tbodyId, dbPath, cache) {
    const tbody = document.getElementById(tbodyId);
    tbody.addEventListener('change', async e => {
      const box = e.target.closest('input[type="checkbox"][data-id]');
      if (!box || box.disabled) return;
      const item = cache()[box.dataset.id];
      if (!item) return;
      box.disabled = true;
      try {
        await update(ref(db, dbPath + '/' + box.dataset.id), { paye: box.checked });
      } catch (error) {
        box.checked = item.paye===true;
        onStatus('Le pointage a échoué. Vérifie ta connexion et réessaie.', true);
      } finally {
        box.disabled = false;
      }
    });
    tbody.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-action]');
      if (!btn) return;
      const id = btn.dataset.id;
      const item = cache()[id];
      if (!item) return;
      if (btn.dataset.action === 'edit') {
        const nd = prompt('Description :', item.description);
        if (nd === null) return;
        const nm = prompt('Montant € :', item.montant);
        if (nm === null) return;
        const m = parseFloat(nm);
        if (isNaN(m) || m <= 0) { alert('Montant invalide'); return; }
        const nc = prompt('Commentaire (laisse vide pour aucun) :', item.commentaire || '');
        if (nc === null) return;
        const updateObj = {
          description: nd.trim() || item.description,
          montant: m,
          commentaire: nc.trim() || null
        };
        if (dbPath === 'factures') {
          if (item.type === 'pret') {
            const currentPct = Number(item.pourcentage) || 100;
            const np = prompt('Pourcentage du prêt à rembourser (1 à 100) :', currentPct);
            if (np === null) return;
            const pct = parseFloat(np);
            if (isNaN(pct) || pct <= 0 || pct > 100) {
              alert('Pourcentage invalide : indique une valeur entre 1 et 100.');
              return;
            }
            updateObj.type = 'pret';
            updateObj.pourcentage = pct;
            updateObj.remboursement = false;
          } else {
            const estRemb = !!item.remboursement;
            const rep = confirm(
              estRemb
                ? 'Cette ligne est un REMBOURSEMENT.\n\nOK = garder en remboursement\nAnnuler = transformer en facture normale'
                : 'Cette ligne est une FACTURE normale.\n\nOK = garder en facture\nAnnuler = transformer en remboursement'
            );
            updateObj.remboursement = estRemb ? rep : !rep;
          }
        }
        if (dbPath === 'depenses' || dbPath === 'factures') {
          const currentDateISO = tsToDateISO(item.date);
          const ndate = prompt('Date (AAAA-MM-JJ) :', currentDateISO);
          if (ndate === null) return;
          const trimmed = ndate.trim();
          if (trimmed && /^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
            updateObj.date = dateISOtoTimestamp(trimmed);
          } else if (trimmed) {
            alert('Date au mauvais format, conservée à l\'identique.');
          }
        }
        submitOnce(btn, () => update(ref(db, dbPath + '/' + id), updateObj));
      } else if (btn.dataset.action === 'delete') {
        if (confirm('Supprimer définitivement ?')) submitOnce(btn, () => remove(ref(db, dbPath + '/' + id)));
      }
    });
  }
  setupTableActions('tbody-factures', 'factures', () => facturesCache);
  setupTableActions('tbody-depenses', 'depenses', () => depensesCache);
  const expensesTable=document.getElementById('tbody-depenses');
  async function purchaseAction(control,action){
    const row=monthlyPurchases.get(control.dataset.purchaseKey);
    if(!row || control.disabled || individualPaidBusy || budgetBusy){
      rendreDepenses();
      return;
    }
    if(action==='edit'){editPurchase(row);return;}
    if(action==='delete' && !confirm('Supprimer « '+row.description+' » du détail de '+monthName(row.budgetMonth)+' ?'))return;
    const status=$b('depenses-paid-status');
    control.disabled=true;
    status.classList.remove('is-error');
    status.textContent='';
    try{
      if(action==='paid')await update(ref(db),{[individualPaidPath(row)]:control.checked});
      else await saveMonthlyPurchase(row,null,null);
      if(isCurrent() && action==='delete')status.textContent='Dépense supprimée.';
    }catch(error){
      if(!isCurrent())return;
      rendreDepenses();
      status.classList.add('is-error');
      status.textContent=action==='paid'?'Pointage impossible. Réessaie.':error.message;
    }finally{control.disabled=false;}
  }
  expensesTable.addEventListener('click',e=>{
    const button=e.target.closest('button[data-purchase-key]');
    if(button)purchaseAction(button,button.dataset.purchaseAction);
  });
  expensesTable.addEventListener('change',e=>{
    const box=e.target.closest('input[data-purchase-key]');
    if(box)purchaseAction(box,'paid');
  });
  expensesTable.addEventListener('change',async e=>{
    const box=e.target.closest('[data-budget-paid]');
    if(!box)return;
    const {budgetPeriod:month,budgetId:id}=box.dataset;
    const checked=box.checked;
    box.disabled=true;
    const saved=await budgetWrite({[`months/${month}/settledBudgetLines/${id}`]:checked||null},
      'Le règlement de ce mois a été enregistré.');
    if(!saved){
      rendreDepenses();
      document.getElementById('depenses-budget-note').textContent='Le règlement de cette ligne n’a pas été enregistré. Réessaie.';
    }
  });
  expensesTable.addEventListener('click',async e=>{
    const button=e.target.closest('[data-show-budget-line]');
    if(!button)return;
    const month=button.dataset.budgetPeriod;
    if(budgetMonth!==month)await changeBudgetMonth(month);
    if(budgetMonth!==month)return;
    document.querySelector('.tab[data-tab="budget"]').click();
    setRecapOpen($b('budget-lines-toggle'),true);
    const edit=[...document.querySelectorAll('[data-budget-edit]')].find(el=>el.dataset.budgetEdit===button.dataset.showBudgetLine);
    edit?.focus();
  });

  // ===== RENDU TABLEAU =====
  function rendreTableau(items, tbodyId, soldeId, splitForRow) {
    const tbody = document.getElementById(tbodyId);
    tbody.replaceChildren();
    if(!items.length)tbody.innerHTML='<tr><td colspan="7" class="empty">Rien pour cette période</td></tr>';
    const paidBy={Jason:0,Aurore:0};
    let totalCents=0,net=0,provisionalBalance=false;
    items.forEach(f=>{
      const tr=document.createElement('tr');
      if(f.paye)tr.classList.add('paye');
      const date=new Date(f.date).toLocaleDateString('fr-FR',{day:'2-digit',month:'2-digit',year:'numeric'});
      const forecast=!!f.budgetLineId,missingAmount=forecast && f.montant==null;
      const split=splitForRow(f),partJ=split.partJason,partA=1-partJ;
      const amountCents=Math.round(Number(f.montant)*100);
      const isRemb=!!f.remboursement;
      const signed=isRemb?-amountCents:amountCents;
      const debt=expenseDebtCents(signed,f.payeur,split);
      const doitA=(f.payeur==='Jason')!==isRemb?'Aurore → Jason':'Jason → Aurore';
      if(!missingAmount){
        totalCents+=signed;
        if(!forecast && Object.hasOwn(paidBy,f.payeur))paidBy[f.payeur]+=signed;
        if(!f.paye){
          net+=debt;
          provisionalBalance||=!!split.provisional;
        }
      }

      const badgeClass = f.payeur === 'Jason' ? 'jason' : 'aurore';
      const tdDate = document.createElement('td'); tdDate.textContent = forecast?monthName(f.budgetMonth):date;
      const tdPay = document.createElement('td');
      tdPay.innerHTML='<span class="badge '+badgeClass+'">'+escapeHtml(f.payeur)+'</span>'+
        (isRemb?'<span class="badge remb">💶 Remb.</span>':'');
      const tdDesc = document.createElement('td');
      tdDesc.innerHTML = escapeHtml(f.description) +
        (forecast?'<span class="comment-line">Prévision du budget</span>':'') +
        (f.commentaire ? `<span class="comment-line">💬 ${escapeHtml(f.commentaire)}</span>` : '');
      const tdMont = document.createElement('td');
      if (missingAmount) {
        tdMont.textContent='À compléter';
      } else if (isRemb) {
        tdMont.innerHTML='<span class="montant-remb">'+euro(signed)+'</span>';
      } else {
        tdMont.textContent = euro(amountCents);
      }
      const tdDoit = document.createElement('td');
      tdDoit.innerHTML = missingAmount?'À calculer':`${doitA}<br><small><strong>${euro(Math.abs(debt))}</strong></small>`;
      if(!split.house){
        const detail=document.createElement('small');detail.className='comment-line';
        const source=split.provisional?' · provisoire':split.source==='legacy'?' · anciens salaires':'';
        detail.textContent=`Jason ${percent(partJ)} · Aurore ${percent(partA)}${source}`;
        detail.title=monthName(f.budgetMonth||tsToMonthISO(f.date))+' — '+splitDescription(split);
        tdDoit.appendChild(detail);
      }
      const tdChk = document.createElement('td');
      const label=document.createElement('label'), box=document.createElement('input');
      label.className='payment-check';
      box.type='checkbox';
      box.autocomplete='off';
      box.checked=f.paye===true;
      if(forecast){
        box.dataset.budgetPaid='';
        box.dataset.budgetId=f.budgetLineId;
        box.dataset.budgetPeriod=f.budgetMonth;
        box.disabled=missingAmount && !box.checked;
      }else if(f.purchaseId){
        box.dataset.purchaseKey=purchaseKey(f.budgetMonth,f.purchaseId);
      }else box.dataset.id=f.id;
      box.setAttribute('aria-label','Règlement de '+f.description+' · '+(forecast?monthName(f.budgetMonth):date));
      label.append(box,box.checked?'Payé':missingAmount?'À compléter':'À régler');
      tdChk.appendChild(label);
      const tdAct = document.createElement('td');
      tdAct.className = 'actions';
      if(forecast){
        const manage=document.createElement('button');manage.type='button';
        manage.textContent='Voir dans le budget';manage.dataset.showBudgetLine=f.budgetLineId;
        manage.dataset.budgetPeriod=f.budgetMonth;tdAct.appendChild(manage);
      } else if(f.purchaseId){
        for(const [action,title,icon] of [['edit','Modifier','✏️'],['delete','Supprimer','🗑️']]){
          const button=document.createElement('button');
          button.type='button';
          button.dataset.purchaseKey=purchaseKey(f.budgetMonth,f.purchaseId);
          button.dataset.purchaseAction=action;
          button.title=title;
          button.setAttribute('aria-label',title+' '+f.description);
          button.textContent=icon;
          if(action==='delete')button.className='delete';
          tdAct.appendChild(button);
        }
      } else tdAct.innerHTML = `
        <button data-action="edit" data-id="${escapeHtml(f.id)}" title="Modifier">✏️</button>
        <button data-action="delete" data-id="${escapeHtml(f.id)}" class="delete" title="Supprimer">🗑️</button>
      `;
      tr.append(tdDate, tdPay, tdDesc, tdMont, tdDoit, tdChk, tdAct);
      tbody.appendChild(tr);
    });

    const soldeEl=document.getElementById(soldeId);
    soldeEl.textContent=(provisionalBalance?'Estimation provisoire · ':'')+transferLabel(net);
    soldeEl.style.color=net<0?'#79580e':'#2e6046';
    return {totalCents,paidBy};
  }

  // ===== ÉCOUTES TEMPS RÉEL =====
  function demarrerEcoutes() {
    if (unsubFact) return;

    unsubSal = onValue(salairesRef, (snap) => {
      if(!isCurrent())return;
      const data=snap.val()||{};
      salaires={jason:Number(data.jason)||0,aurore:Number(data.aurore)||0};
      rendreDepenses();
    });

    unsubFact = onValue(facturesRef, (snap) => {
      if(!isCurrent())return;
      const data = paymentRecords(snap.val());
      facturesCache = data;
      houseInvoicesLoaded = true;
      houseInvoicesFailed = false;
      renderHouseCost();
      const items = Object.entries(data)
        .filter(([, f]) => f && typeof f === 'object')
        .map(([id, f]) => ({ ...f, id, montant: Number(f.montant) }))
        .filter(f => Number.isFinite(f.montant));
      items.sort((a, b) => b.date - a.date);
      const factures = items.filter(item => item.type !== 'pret');
      const stats=rendreTableau(factures,'tbody-factures','solde-factures',()=>houseSplit);
      $b('total-factures').textContent=euro(stats.totalCents);
      $b('factures-jason').textContent=euro(stats.paidBy.Jason);
      $b('factures-aurore').textContent=euro(stats.paidBy.Aurore);
      $b('factures-payers').hidden=!factures.length;
      indexInvoiceRows(factures);
      rendrePrets();
    }, () => {
      if (!isCurrent()) return;
      houseInvoicesLoaded = false;
      houseInvoicesFailed = true;
      $b('total-factures').textContent='—';
      $b('solde-factures').textContent='Factures indisponibles. Vérifie la connexion.';
      $b('factures-payers').hidden=true;
      $b('tbody-factures').replaceChildren();
      invoiceRows=[];
      renderHouseCost();
    });

    unsubDep = onValue(depensesRef, (snap) => {
      if(!isCurrent())return;
      expenseReadFailed=false;
      rawExpenses = paymentRecords(snap.val());
      depensesLoaded=true;
      refreshAccountViews();
      rendreDepenses();
    },()=>{
      if(!isCurrent())return;
      depensesLoaded=false;
      expenseReadFailed=true;
      rawExpenses={};
      refreshAccountViews();
      rendreDepenses();
    });

    unsubLibFact = onValue(libellesFacturesRef, (snap) => {
      if(!isCurrent())return;
      libellesFacturesCache = snap.val() || {};
      rendreLibellesFactures();
    });
    unsubLibDep = onValue(libellesDepensesRef, (snap) => {
      if(!isCurrent())return;
      libellesDepensesCache = snap.val() || {};
      rendreLibellesDepenses();
    });
  }

  function expenseForecastMonths(knownMonths, selectedMonth=moisFiltre) {
    if(selectedMonth)return BudgetModel.validMonth(selectedMonth)?[selectedMonth]:[];
    const changeDates=new Set(BudgetModel.splitScheduleMonths(budgetCache));
    if(!changeDates.size)return [];
    const periods=Object.values(budgetCache.autoBudget||{}).map(rule=>rule?.periods||{});
    const explicitMonths=new Set([...changeDates,...knownMonths,...Object.keys(budgetCache.months||{}),
      ...Object.keys(budgetCache.salaryRules||{})].filter(BudgetModel.validMonth));
    const templates=Object.values(budgetCache.templates||{});
    for(const template of templates){
      for(const month of Object.keys(template?.versions||{})){
        if(BudgetModel.validMonth(month))explicitMonths.add(month);
      }
    }
    const changes=[...changeDates].sort();
    const index=month=>Number(month.slice(0,4))*12+Number(month.slice(5,7))-1;
    const current=index(todayMonthISO());
    // Génère seulement les périodes actives déjà écoulées. Les mois futurs doivent être explicites.
    for(let i=0;i<changes.length;i++){
      const month=changes[i],start=index(month);
      if(start>current)break;
      const active=periods.some(p=>BudgetModel.valueAt(p,month)?.enabled);
      if(!active)continue;
      const end=i+1<changes.length?Math.min(index(changes[i+1])-1,current):current;
      for(let n=start;n<=end;n++){
        explicitMonths.add(String(Math.floor(n/12)).padStart(4,'0')+'-'+String(n%12+1).padStart(2,'0'));
      }
    }
    return [...explicitMonths];
  }
  function individualExpenseRows(selectedMonth, includeForecasts=true) {
    const items=[];
    for(const entry of monthlyPurchases.values()){
      if(!selectedMonth || entry.budgetMonth===selectedMonth)items.push(entry);
    }
    const byMonth=new Map();
    for(const [id,f] of Object.entries(depensesCache)){
      if(!f || f.type==='pret' || f.date==null || !Number.isFinite(Number(f.date)) ||
         f.montant==null || !Number.isFinite(Number(f.montant)))continue;
      const month=tsToMonthISO(Number(f.date));
      if(selectedMonth && month!==selectedMonth)continue;
      const row={...f,id,montant:Number(f.montant),date:Number(f.date)};
      delete row.purchaseId;
      delete row.budgetLineId;
      delete row.budgetMonth;
      items.push(row);
      if(!byMonth.has(month))byMonth.set(month,Object.create(null));
      byMonth.get(month)[id]=row;
    }
    if(includeForecasts && budgetLoaded){
      for(const month of expenseForecastMonths(byMonth.keys(),selectedMonth)){
        const summary=BudgetModel.summary(budgetCache,month,byMonth.get(month)||{});
        for(const row of monthlyForecasts(budgetCache,month,summary)){
          items.push(row);
        }
      }
    }
    return items.sort((a,b)=>b.date-a.date);
  }
  function individualPaidReady(){
    return depensesLoaded && budgetLoaded;
  }
  function individualPaidPath(row){
    if(row.purchaseId)return row.legacyPair?'depenses/'+row.purchaseId+'/paye':
      'budgetMensuel/months/'+row.budgetMonth+'/lines/'+row.purchaseId+'/paye';
    if(row.budgetLineId)return 'budgetMensuel/months/'+row.budgetMonth+'/settledBudgetLines/'+row.budgetLineId;
    return 'depenses/'+row.id+'/paye';
  }
  function canMarkIndividualPaid(row){
    return row.montant!=null || !!row.paye;
  }
  async function writeIndividualPaid(rows,paid,selection){
    if(!individualPaidReady())throw Error('Attends le chargement des dépenses et du budget, puis réessaie.');
    if(individualPaidBusy || budgetBusy)throw Error('Un enregistrement est en cours.');
    if(!rows.length)return 0;
    const months=new Set(rows.map(expenseMonth));
    const month=months.size===1 ? months.values().next().value : '';
    if(!paid && (!moisFiltre || moisFiltre!==month))throw Error('Choisis un mois pour décocher ses règlements.');
    const requested=new Set(rows.map(individualPaidPath));
    const monthCounts={};
    for(const row of selection)monthCounts[expenseMonth(row)]=0;
    const patch={};
    // Revalider les lignes affichées : une suppression ou un rapprochement a pu arriver entre-temps.
    for(const row of individualExpenseRows(month)){
      const path=individualPaidPath(row);
      if(!requested.has(path) || row.paye===paid || !canMarkIndividualPaid(row))continue;
      patch[path]=paid || (row.budgetLineId ? null : false);
      monthCounts[expenseMonth(row)]++;
    }
    const count=Object.keys(patch).length;
    if(!count)return 0;
    // Un seul enregistrement pour les cases et l'historique, y compris en mode local.
    if(paid){
      const at=Date.now();
      patch['budgetMensuel/paiementsGroupes/'+bID()]={at,date:tsToDateISO(at),months:monthCounts};
    }
    individualPaidBusy=true;
    try{
      await update(ref(db),patch);
      return count;
    }catch(error){
      throw Error('Le pointage n’a pas pu être enregistré. Vérifie la connexion et les droits d’accès, puis réessaie.',{cause:error});
    }finally{
      individualPaidBusy=false;
    }
  }
  function renderOpenMonths(items, monthFor, splitForMonth) {
    const section=$b('depenses-open-months'), list=$b('depenses-open-months-list');
    const focused=list.contains(document.activeElement)?document.activeElement.dataset.includeMonth:null;
    list.replaceChildren();
    section.hidden=!!moisFiltre || !individualPaidReady() || !items.length;
    if(section.hidden)return;

    const months=new Map();
    for(const row of items){
      const month=monthFor(row);
      if(!months.has(month))months.set(month,{count:0,missing:0,net:0,provisional:false});
      if(row.paye)continue;
      const balance=months.get(month);
      balance.count++;
      if(row.montant==null){balance.missing++;continue;}
      const split=splitForMonth(month);
      const cents=Math.round(row.montant*100);
      balance.net+=expenseDebtCents(row.remboursement?-cents:cents,row.payeur,split);
      balance.provisional||=split.provisional;
    }

    const master=$b('depenses-select-all');
    const count=months.size-excludedMonths.size;
    master.checked=count===months.size;
    master.indeterminate=count>0 && count<months.size;
    $b('depenses-month-count').textContent=count+' sur '+months.size;
    const rows=document.createDocumentFragment();
    for(const month of [...months.keys()].sort().reverse()){
      const {count,missing,net,provisional}=months.get(month);
      const item=document.createElement('li');
      item.dataset.month=month;
      const choice=document.createElement('label');
      const box=document.createElement('input');
      box.type='checkbox';
      box.dataset.includeMonth=month;
      box.checked=!excludedMonths.has(month);
      box.setAttribute('aria-label','Inclure '+monthName(month)+' dans le solde');
      const label=document.createElement('strong');
      label.textContent=monthName(month);
      const detail=document.createElement('small');
      detail.textContent=!count?'Tout est réglé':count===1?'1 ligne non pointée':count+' lignes non pointées';
      if(missing)detail.textContent+=' · '+(missing===1?'1 montant à compléter':missing+' montants à compléter');
      if(!box.checked)detail.textContent='Hors calcul · '+detail.textContent;
      const period=document.createElement('span');
      period.append(label,detail);
      const amount=document.createElement('span');
      if(!count)amount.textContent=euro(0);
      else if(missing===count)amount.textContent='Solde à calculer';
      else{
        amount.textContent=net?transferLabel(net):'Aucun virement à faire';
        if(missing)amount.textContent+=' (montants connus)';
        if(provisional)amount.textContent+=' · estimation à 50/50';
      }
      choice.append(box,period,amount);
      item.append(choice);
      rows.append(item);
    }
    list.append(rows);
    if(focused)list.querySelector('[data-include-month="'+focused+'"]')?.focus({preventScroll:true});
  }
  function rendreDepenses() {
    renderExpenseSalary();
    $b('depenses-pick-months').textContent=moisFiltre?'Choisir plusieurs mois':'Revenir à '+monthName(salaryMonth);
    $b('depenses-recap-title').textContent='Récapitulatif';
    if(!individualPaidReady()){
      // Ne pas présenter un solde partiel ni proposer le pointage avant le rapprochement.
      $b('tbody-depenses').replaceChildren();
      $b('depenses-open-months').hidden=true;
      $b('depenses-open-months-list').replaceChildren();
      $b('solde-depenses').textContent=accountWaitMessage();
      $b('depenses-budget-note').textContent='';
      $b('total-mois').textContent='';
      $b('depenses-bottom-total').textContent='—';
      $b('monthly-payers').hidden=true;
      renderBudget();
      return;
    }
    const allItems=paidRowsFor(moisFiltre);
    if(!moisFiltre && excludedMonths.size){
      const available=new Set(allItems.map(expenseMonth));
      for(const month of excludedMonths)if(!available.has(month))excludedMonths.delete(month);
    }
    const items=selectedRows(moisFiltre);
    const period=expensePeriodLabel();
    $b('depenses-detail-period').textContent=period;
    $b('depenses-recap-period').textContent=period;

    const splits=new Map();
    const splitForMonth=month=>{if(!splits.has(month))splits.set(month,expenseSplit(month));return splits.get(month);};
    const stats = rendreTableau(items, 'tbody-depenses', 'solde-depenses', f=>splitForMonth(expenseMonth(f)));
    renderOpenMonths(allItems,expenseMonth,splitForMonth);
    const missing=items.filter(row=>!row.paye && row.montant==null).length;
    if(!items.length && excludedMonths.size)$b('solde-depenses').textContent='Sélectionne au moins un mois';
    else if(missing)$b('solde-depenses').textContent=items.some(row=>!row.paye && row.montant!=null)
      ? 'Solde partiel · '+$b('solde-depenses').textContent : 'Solde à calculer';
    $b('depenses-budget-note').textContent=missing?'Des montants restent à compléter pour cette période.':'';
    renderBudget();
    $b('monthly-jason').textContent=euro(stats.paidBy.Jason);
    $b('monthly-aurore').textContent=euro(stats.paidBy.Aurore);
    $b('monthly-payers').hidden=!items.some(row=>!row.budgetLineId);
    $b('depenses-bottom-total').textContent=euro(stats.totalCents);
    $b('depenses-bottom-total-label').textContent=items.some(row=>row.budgetLineId)?'Total du détail, prévisions incluses':'Total du détail';
    $b('total-mois').textContent='Total des dépenses · '+euro(stats.totalCents);
  }


  if (credentials && !local) await submitLogin();
}

// Local mode can be entered without loading or contacting Firebase.
const requestedLocal = new URLSearchParams(location.search).get('local') === '1' || location.protocol === 'file:';
bootAccounts(requestedLocal).catch(error => {
  console.error(error);
  document.getElementById('login-error').textContent = 'Impossible d’ouvrir les comptes. Recharge la page et réessaie.';
});
