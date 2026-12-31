// S.B. SHAH Daily Expense App - Supabase + user-entered data
// Formulas (Excel parity, see js/calc.js):
//  SB Shah Total = SUM(amount where paid_by='SB Shah')
//  Cash received = SUM(cash_receipts.amount for the day)   (many receipts per day)
//  Total Available = previous_balance + cash_received + SB Shah Total
//  Running(i) = Total Available - SUM(amount up to i)
//  Total Paid = SUM(amount)
//  Closing = Total Available - Total Paid
//  Each later ledger day opens with the previous saved day's closing balance.
//
// Proof rule: every money entry needs a proof file OR a text note.

const $ = (id) => document.getElementById(id);
const fmt = (n) => "Rs. " + Number(n||0).toLocaleString("en-US", {maximumFractionDigits:2});
function todayISO(){
  const date=new Date();
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`;
}
const fmtDate = (iso) => {
  const d = new Date(iso + "T00:00:00");
  return d.toLocaleDateString("en-GB", {day:"2-digit", month:"long", year:"numeric"}).replace(/ /g,"-");
};
const money = (n) => "Rs. " + Number(n||0).toLocaleString("en-US", {minimumFractionDigits:2, maximumFractionDigits:2});
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
function prevDateLabel(iso){
  const d = new Date(iso + "T00:00:00");
  d.setDate(d.getDate() - 1);
  return `${String(d.getDate()).padStart(2,"0")}-${String(d.getMonth()+1).padStart(2,"0")}-${d.getFullYear()}`;
}
function toast(msg){ const t=$("toast"); t.textContent=msg; t.classList.remove("hidden"); setTimeout(()=>t.classList.add("hidden"), 2600); }
function showErr(el, msg){
  let message=String(msg||"Something went wrong.");
  if(/PGRST202|could not find the function|function .* does not exist/i.test(message)){
    message="Apply db-migrations/20261225_ledger_hardening.sql in Supabase, then reload the app.";
  }
  el.textContent=message;
  el.classList.remove("hidden");
}
function hideErr(el){ el.classList.add("hidden"); }

let supabaseClient = null;
let user = null;
let days = []; // {id, day_date, previous_balance, cash_received, cash_description, receipts:[], expenses:[]}
let attachments = [];
let attachmentMap = new Map();
let currentDayId = null;
let editingId = null;
let editingReceiptId = null;
let loginLoadPromise = null;
let receiptsEnabled = true;
let attachmentsEnabled = true;
let monthScope = "";
let viewMode = "day";

function calc(day){ return window.SBShahCalc.calc(day); }

function supabasePublicKey(){
  return window.SUPABASE_PUBLISHABLE_KEY || window.SUPABASE_ANON_KEY || "";
}
function isConfigured(){
  const key=supabasePublicKey();
  return typeof window.SUPABASE_URL === "string" && /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(window.SUPABASE_URL)
    && typeof key === "string" && key.length > 20
    && !/YOUR-|service_role|sb_secret_/i.test(key);
}

// ---------- AUTH ----------
function setAuthTab(mode){
  $("tabSignin").classList.toggle("active", mode==="signin");
  $("tabSignup").classList.toggle("active", mode==="signup");
  $("tabSignin").setAttribute("aria-selected", String(mode==="signin"));
  $("tabSignup").setAttribute("aria-selected", String(mode==="signup"));
  $("signinForm").classList.toggle("hidden", mode!=="signin");
  $("signupForm").classList.toggle("hidden", mode!=="signup");
  $("authTitle").textContent=mode==="signin"?"Welcome back":"Create your account";
  $("authIntro").textContent=mode==="signin"?"Sign in to open your daily expense ledger.":"Create a secure account for your daily ledger.";
  hideErr($("authError"));
}
$("tabSignin").onclick=()=>setAuthTab("signin");
$("tabSignup").onclick=()=>setAuthTab("signup");
document.querySelectorAll(".eye").forEach(b=>{ b.onclick=()=>{ const inp=$(b.dataset.target); inp.type = inp.type==="password"?"text":"password"; b.textContent = inp.type==="password"?"Show":"Hide"; }; });

function validateEmail(e){ return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e); }
function validatePassword(p){ return p.length>=8 && /[A-Za-z]/.test(p) && /[0-9]/.test(p); }
async function authRequest(button,busy,idle,action){
  if(button.disabled) return null;
  button.disabled=true; button.textContent=busy;
  try {
    if(!isConfigured() || !supabaseClient) throw new Error("Set Supabase_URL and Supabase_Publishable_key in .env, then restart the app server.");
    const result=await action();
    if(result?.error) throw result.error;
    return result;
  } catch(error){ showErr($("authError"),error.message||String(error)); return null; }
  finally { button.disabled=false; button.textContent=idle; }
}

$("signinForm").addEventListener("submit", async (e)=>{
  e.preventDefault(); hideErr($("authError"));
  const email=$("signinEmail").value.trim(), pw=$("signinPassword").value;
  if(!validateEmail(email)) return showErr($("authError"), "Enter a valid email.");
  if(!pw) return showErr($("authError"), "Enter your password.");
  const result=await authRequest($("signinBtn"),"Signing in...","Sign In",()=>supabaseClient.auth.signInWithPassword({email,password:pw}));
  if(result?.data?.user){ user=result.data.user; toast("Welcome"); await afterLogin(); }
});

$("signupForm").addEventListener("submit", async (e)=>{
  e.preventDefault(); hideErr($("authError"));
  const name=$("signupName").value.trim(), email=$("signupEmail").value.trim(), pw=$("signupPassword").value, cf=$("signupConfirm").value;
  if(name.length<2) return showErr($("authError"), "Enter your full name.");
  if(!validateEmail(email)) return showErr($("authError"), "Enter a valid email.");
  if(!validatePassword(pw)) return showErr($("authError"), "Password must be 8+ characters with a letter and a number.");
  if(pw!==cf) return showErr($("authError"), "Passwords do not match.");
  const result=await authRequest($("signupBtn"),"Creating...","Create Account",()=>supabaseClient.auth.signUp({email,password:pw,options:{data:{full_name:name}}}));
  if(!result) return;
  const {data}=result;
  if(data.user && !data.session){
    $("authSuccess").textContent="Account created. Check your email to confirm, then Sign In.";
    $("authSuccess").classList.remove("hidden"); setAuthTab("signin"); return;
  }
  if(data.session){ user=data.user; await afterLogin(); }
});

$("forgotBtn").onclick = async ()=>{
  const email=$("signinEmail").value.trim();
  if(!validateEmail(email)) return showErr($("authError"), "Enter your email above first, then tap Forgot password.");
  const result=await authRequest($("forgotBtn"),"Sending...","Forgot password?",()=>supabaseClient.auth.resetPasswordForEmail(email,{redirectTo:window.location.href})); if(!result)return;
  $("authSuccess").textContent="Password reset link sent. Check your inbox and spam folder."; $("authSuccess").classList.remove("hidden");
};

$("signoutBtn").onclick = async ()=>{
  const button=$("signoutBtn");
  if(button.disabled) return;
  button.disabled=true;
  try {
    const {error}=await supabaseClient.auth.signOut();
    if(error) return showErr($("appError"),error.message);
    resetState(); showAuth(); toast("Signed out");
  } catch(error) { showErr($("appError"),error.message||String(error)); }
  finally { button.disabled=false; }
};

function resetState(){
  user=null; days=[]; attachments=[]; attachmentMap=new Map(); currentDayId=null; editingId=null; editingReceiptId=null;
}
function showAuth(){ $("authView").classList.remove("hidden"); $("appView").classList.add("hidden"); }
function showApp(){ $("authView").classList.add("hidden"); $("appView").classList.remove("hidden"); $("userEmail").textContent = user?.email || ""; }

async function afterLogin(){
  if(loginLoadPromise) return loginLoadPromise;
  loginLoadPromise=(async()=>{
    showApp();
    $("daysLoading").classList.remove("hidden");
    try {
      try { await cleanupPendingProofs(); }
      catch(error) { showErr($("appError"),`Proof cleanup will retry later: ${error.message||String(error)}`); }
      await loadDays();
      monthScope = initialScope();
      applyScope();
      setView("day");
      renderAll();
      renderMonth();
    }
    catch(error) { showErr($("appError"),error.message); }
    finally { $("daysLoading").classList.add("hidden"); }
  })().finally(()=>{ loginLoadPromise=null; });
  return loginLoadPromise;
}

// ---------- DATA ----------
function groupBy(rows, key){
  const map = new Map();
  for (const row of rows || []) {
    if (!map.has(row[key])) map.set(row[key], []);
    map.get(row[key]).push(row);
  }
  return map;
}
function isMissingTable(error){
  return /could not find the table|schema cache|does not exist|relation .* does not exist/i.test((error && error.message) || "");
}
async function selectMany(table, ids){
  const rows=[];
  for(let dayIndex=0;dayIndex<ids.length;dayIndex+=100){
    const dayIds=ids.slice(dayIndex,dayIndex+100);
    let offset=0;
    while(true){
      const {data,error}=await supabaseClient.from(table).select("*").eq("user_id",user.id)
        .in("day_id",dayIds).order("id",{ascending:true}).range(offset,offset+499);
      if(error) throw error;
      const page=data||[];
      rows.push(...page);
      if(page.length<500) break;
      offset+=500;
    }
  }
  return rows;
}
async function selectAllDays(){
  const rows=[];
  let offset=0;
  while(true){
    const {data,error}=await supabaseClient.from("expense_days").select("*").eq("user_id",user.id)
      .order("day_date",{ascending:true}).range(offset,offset+499);
    if(error) throw error;
    const page=data||[];
    rows.push(...page);
    if(page.length<500) return rows;
    offset+=500;
  }
}
async function selectOptional(table, ids){
  if(!ids.length) return {enabled:true, rows:[]};
  try {
    const rows = await selectMany(table, ids);
    return {enabled:true, rows};
  } catch(error) {
    if(isMissingTable(error)) return {enabled:false, rows:[]};
    throw error;
  }
}

function mapExpense(row){
  return {id:row.id, sr_no:row.sr_no, particular:row.particular, site:row.site, amount:Number(row.amount), paid_by:row.paid_by, signature:row.signature, proof_note:row.proof_note||""};
}
function mapReceipt(row){
  return {id:row.id, amount:Number(row.amount), source:row.source||"", method:row.method||"Cash", reference:row.reference||"", description:row.description||"", created_at:row.created_at||""};
}
function legacyReceipts(dayRow){
  const amount = Number(dayRow.cash_received)||0;
  if(amount <= 0) return [];
  return [{id:"legacy-"+dayRow.id, amount, source:dayRow.cash_description||"Migrated entry", method:"Cash", reference:"", description:"", created_at:"", legacy:true}];
}
function attachmentsFor(type, parentId){
  return attachmentMap.get(type+":"+parentId) || [];
}
function buildAttachmentMap(){
  const map = new Map();
  for(const row of attachments){
    const key = row.parent_type+":"+row.parent_id;
    if(!map.has(key)) map.set(key, []);
    map.get(key).push(row);
  }
  return map;
}
function proofState(type, parentId, note){
  if(attachmentsFor(type, parentId).length) return "proof";
  if(String(note||"").trim().length >= 3) return "note";
  return "missing";
}

async function loadDays(){
  const dayRows=await selectAllDays();
  const ids = (dayRows||[]).map(d=>d.id);
  const [expenseRows, receiptData, attachmentData] = await Promise.all([
    ids.length ? selectMany("expenses", ids) : Promise.resolve([]),
    selectOptional("cash_receipts", ids),
    selectOptional("attachments", ids)
  ]);
  receiptsEnabled = receiptData.enabled;
  attachmentsEnabled = attachmentData.enabled;
  attachments = attachmentData.rows;
  attachmentMap = buildAttachmentMap();

  const expensesByDay = groupBy(expenseRows, "day_id");
  const receiptsByDay = groupBy(receiptData.rows, "day_id");
  days = (dayRows||[]).map(d=>({
    id:d.id,
    day_date:d.day_date,
    previous_balance:Number(d.previous_balance),
    cash_received:Number(d.cash_received),
    cash_description:d.cash_description||"",
    receipts: receiptData.enabled ? (receiptsByDay.get(d.id)||[]).map(mapReceipt) : legacyReceipts(d),
    expenses: (expensesByDay.get(d.id)||[]).map(mapExpense)
  }));
  days.sort((a,b)=>a.day_date.localeCompare(b.day_date));
  if(!days.some(d=>d.id===currentDayId)) currentDayId = defaultDayId();
}

function currentDay(){ return days.find(d=>d.id===currentDayId); }
function previousLedgerDay(dayDate){
  for(let i=days.length-1;i>=0;i--) if(days[i].day_date<dayDate) return days[i];
  return null;
}
function visibleDays(){
  if(monthScope === "all") return days;
  return days.filter(d => d.day_date.slice(0,7) === monthScope);
}
function initialScope(){
  const current = todayISO().slice(0,7);
  if(days.some(d=>d.day_date.slice(0,7)===current)) return current;
  return days.length ? days[days.length-1].day_date.slice(0,7) : current;
}
function defaultDayId(){
  const today=todayISO();
  const list = visibleDays();
  const todayDay=list.find(d=>d.day_date===today);
  if(todayDay) return todayDay.id;
  for(let i=list.length-1;i>=0;i--) if(list[i].day_date<today) return list[i].id;
  return list.length?list[0].id:null;
}
function applyScope(){
  const value = monthScope === "all" ? "" : monthScope;
  $("monthFilter").value = value;
  $("monthPicker").value = value;
  if(!visibleDays().some(d=>d.id===currentDayId)) currentDayId = defaultDayId();
}
async function cleanupPendingProofs(){
  let cleaned=0;
  while(true){
    const {data,error}=await supabaseClient.from("proof_cleanup_queue").select("id,storage_path")
      .eq("user_id",user.id).order("created_at",{ascending:true}).limit(100);
    if(error){ if(isMissingTable(error)) return cleaned; throw error; }
    const rows=data||[];
    if(!rows.length) return cleaned;
    await window.SBShahProofs.remove(supabaseClient,rows.map(row=>row.storage_path));
    const {error:clearError}=await supabaseClient.from("proof_cleanup_queue").delete()
      .in("id",rows.map(row=>row.id)).eq("user_id",user.id);
    if(clearError) throw clearError;
    cleaned+=rows.length;
  }
}
function attachmentPayload(files){
  return (files||[]).map(file=>({
    storage_path:file.storage_path,file_name:file.file_name,mime_type:file.mime_type,size_bytes:file.size_bytes
  }));
}
async function cleanupUnlinkedProofs(files){
  if(!files?.length) return null;
  const paths=files.map(file=>file.storage_path);
  const {data:linkedRows,error:lookupError}=await supabaseClient.from("attachments").select("storage_path")
    .eq("user_id",user.id).in("storage_path",paths);
  if(lookupError&&!isMissingTable(lookupError)) return {error:lookupError,queued:false};
  const linked=new Set((linkedRows||[]).map(row=>row.storage_path));
  const unlinked=files.filter(file=>!linked.has(file.storage_path));
  if(!unlinked.length) return null;
  const {error}=await supabaseClient.rpc("queue_unlinked_proof_cleanup",{p_files:attachmentPayload(unlinked)});
  if(error){
    try { await window.SBShahProofs.remove(supabaseClient,unlinked.map(file=>file.storage_path)); return null; }
    catch(cleanupError) { return {error:cleanupError,queued:false}; }
  }
  try { await cleanupPendingProofs(); return null; }
  catch(cleanupError) { return {error:cleanupError,queued:true}; }
}
async function reloadCurrent(){ const id=currentDayId; await loadDays(); if(days.some(d=>d.id===id)) currentDayId=id; renderAll(); renderMonth(); }

// ---------- VIEW SWITCH ----------
function setView(mode){
  viewMode = mode;
  const isDay = mode === "day";
  $("dayView").classList.toggle("hidden", !isDay);
  $("monthlyView").classList.toggle("hidden", isDay);
  $("viewDayBtn").classList.toggle("active", isDay);
  $("viewMonthBtn").classList.toggle("active", !isDay);
  $("viewDayBtn").setAttribute("aria-pressed", String(isDay));
  $("viewMonthBtn").setAttribute("aria-pressed", String(!isDay));
  if(isDay) renderAll(); else renderMonth();
  window.scrollTo({top:0, behavior:"smooth"});
}
function setScope(scope){
  monthScope = scope || "all";
  applyScope();
  renderAll();
  renderMonth();
}

// ---------- RENDER: DAY ----------
function renderAll(){
  const day = currentDay();
  const hasDay=Boolean(day);
  $("emptyDays").classList.toggle("hidden",hasDay);
  $("deleteDayBtn").classList.toggle("hidden",!hasDay);
  document.querySelectorAll(".day-data").forEach(section=>section.classList.toggle("hidden",!hasDay));
  if(!hasDay){
    $("dayTabs").innerHTML="";
    $("emptyDays").querySelector("h2").textContent = days.length ? "No days in this month" : "No days in this ledger yet";
    $("emptyDays").querySelector("p").textContent = days.length ? "Choose another month, or create a day for this period." : "Choose a date above and create the first day to start recording expenses.";
    $("proofSummary").textContent = "";
    return;
  }
  renderDayTabs();
  $("dayTitle").textContent = `Daily expense sheet: ${fmtDate(day.day_date)}`;
  const previousDay=previousLedgerDay(day.day_date);
  $("prevInput").readOnly=Boolean(previousDay);
  $("prevBalanceHelp").textContent=previousDay
    ? `Linked to ${fmtDate(previousDay.day_date)} closing balance.`
    : "No earlier ledger day. Set this day's starting balance here.";
  $("saveOpeningBtn").classList.toggle("hidden", Boolean(previousDay));
  $("prevInput").value = day.previous_balance;
  const c = calc(day);
  $("statPrev").textContent = fmt(day.previous_balance);
  $("statAvail").textContent = fmt(c.avail);
  $("statPaid").textContent = fmt(c.paid);
  $("statClosing").textContent = fmt(c.closing);
  $("splitLine").textContent = `Cash received: ${money(c.received)}; SB Shah paid: ${fmt(c.sb)}; Moazam paid: ${fmt(c.mo)}.`;
  $("footPaid").textContent = fmt(c.paid); $("footClosing").textContent = fmt(c.closing);
  renderReceipts(day);
  renderExpenseTable(day, c);
  renderProofSummary(day);
  renderProofControls();
}

function renderDayTabs(){
  const tabs=$("dayTabs"); tabs.innerHTML="";
  visibleDays().forEach(d=>{
    const b=document.createElement("button");
    b.className="day-tab"+(d.id===currentDayId?" active":"");
    b.type="button";
    b.textContent=fmtDate(d.day_date);
    b.onclick=()=>{ currentDayId=d.id; editingId=null; editingReceiptId=null; resetForm(); resetReceiptForm(); renderAll(); };
    tabs.appendChild(b);
  });
}

function proofBadge(type, parentId, note){
  const state=proofState(type, parentId, note);
  const span=document.createElement("span");
  span.className="proof-chip proof-chip--"+state;
  span.textContent = state==="proof" ? "Proof" : state==="note" ? "Note" : "Missing";
  if(state==="missing") span.title="No proof file and no note.";
  return span;
}

function fileButtons(type, parentId){
  const files=attachmentsFor(type, parentId);
  if(!files.length) return null;
  const wrap=document.createElement("div");
  wrap.className="file-links";
  files.forEach(file=>{
    const b=document.createElement("button");
    b.type="button";
    b.className="link-btn file-link";
    b.textContent=file.file_name;
    b.title=`Open ${file.file_name}`;
    b.onclick=()=>openProof(file.storage_path);
    wrap.appendChild(b);
  });
  return wrap;
}

async function openProof(path){
  try {
    const url=await window.SBShahProofs.signedUrl(supabaseClient, path);
    if(url) window.open(url, "_blank", "noopener");
  } catch(error) { showErr($("appError"), error.message||String(error)); }
}

function renderReceipts(day){
  const list=$("receiptList"); list.innerHTML="";
  const receipts=day.receipts||[];
  $("receiptsEmpty").classList.toggle("hidden", receipts.length>0);
  $("receiptsTotal").textContent = "Total received: " + money(receipts.reduce((s,r)=>s+Number(r.amount),0));
  $("receiptsDisabled").classList.toggle("hidden", receiptsEnabled);
  const form=$("receiptForm");
  form.querySelectorAll("input, select, button").forEach(el=>{ el.disabled = !receiptsEnabled; });

  receipts.forEach(receipt=>{
    const item=document.createElement("li");
    item.className="receipt-item";
    const main=document.createElement("div"); main.className="receipt-main";
    const amount=document.createElement("strong"); amount.className="receipt-amount"; amount.textContent=money(receipt.amount);
    const meta=document.createElement("span"); meta.className="receipt-meta";
    meta.textContent=[receipt.source, receipt.method, receipt.reference].filter(Boolean).join(" · ");
    main.append(amount, meta);
    if(receipt.description){ const note=document.createElement("p"); note.className="receipt-note muted small"; note.textContent=receipt.description; main.appendChild(note); }
    const side=document.createElement("div"); side.className="receipt-side";
    side.appendChild(proofBadge("receipt", receipt.id, receipt.description));
    const files=fileButtons("receipt", receipt.id); if(files) side.appendChild(files);
    if(!receipt.legacy){
      const edit=document.createElement("button"); edit.type="button"; edit.className="table-action"; edit.textContent="Edit"; edit.onclick=()=>startReceiptEdit(receipt.id);
      const remove=document.createElement("button"); remove.type="button"; remove.className="table-action table-action--danger"; remove.textContent="Delete"; remove.onclick=()=>deleteReceipt(receipt, remove);
      side.append(edit, remove);
    } else {
      const tag=document.createElement("span"); tag.className="muted small"; tag.textContent="Legacy entry"; side.appendChild(tag);
    }
    item.append(main, side);
    list.appendChild(item);
  });
}

function renderExpenseTable(day, c){
  const q = $("searchInput").value.trim().toLowerCase();
  const pf = $("paidFilter").value;
  const labels=["Sr.","Particular","Site","Paid amount","Paid by","Balance","Signature","Proof","Actions"];
  const tbody=$("expenseBody"); tbody.innerHTML="";
  let visible=0;
  c.ex.forEach((e,idx)=>{
    if(q && !(String(e.particular).toLowerCase().includes(q) || String(e.site).toLowerCase().includes(q))) return;
    if(pf!=="All" && e.paid_by!==pf) return;
    visible++;
    const tr=document.createElement("tr");
    const cell=(value,className="")=>{ const td=document.createElement("td"); td.textContent=String(value ?? ""); if(className) td.className=className; tr.appendChild(td); return td; };
    cell(e.sr_no,"expense-index"); cell(e.particular,"expense-particular"); cell(e.site,"expense-site"); cell(fmt(e.amount),"expense-amount");
    const paidCell=cell("","expense-payer");
    const payer=document.createElement("span"); payer.className="payer-chip "+(e.paid_by==="SB Shah"?"payer-chip--company":"payer-chip--staff");
    const paidDot=document.createElement("span"); paidDot.className="dot "+(e.paid_by==="SB Shah"?"blue":"gold"); paidDot.setAttribute("aria-hidden","true");
    const payerName=document.createElement("span"); payerName.textContent=e.paid_by;
    payer.append(paidDot,payerName); paidCell.appendChild(payer);
    cell(fmt(c.running[idx]),"expense-balance");
    const signatureCell=cell("","expense-signature");
    const signature=document.createElement("span"); signature.className="signature-chip "+(e.signature==="Signed"?"signature-chip--signed":"signature-chip--pending"); signature.textContent=e.signature;
    signatureCell.appendChild(signature);
    const proofCell=cell("","expense-proof");
    proofCell.appendChild(proofBadge("expense", e.id, e.proof_note));
    const actions=cell("","expense-actions");
    const edit=document.createElement("button"); edit.type="button"; edit.className="table-action"; edit.textContent="Edit"; edit.setAttribute("aria-label",`Edit expense: ${e.particular}`); edit.dataset.edit=e.id;
    const remove=document.createElement("button"); remove.type="button"; remove.className="table-action table-action--danger"; remove.textContent="Delete"; remove.setAttribute("aria-label",`Delete expense: ${e.particular}`); remove.dataset.del=e.id;
    actions.append(edit,document.createTextNode(" "),remove);
    tr.querySelectorAll("td").forEach((td,index)=>td.dataset.label=labels[index]);
    tbody.appendChild(tr);
  });
  $("ledgerCount").textContent = visible === c.ex.length
    ? `${visible} ${visible === 1 ? "entry" : "entries"}`
    : `Showing ${visible} of ${c.ex.length} entries`;
  $("filterSummaryValue").textContent = pf === "All" ? "Everyone" : pf;
  $("emptyState").classList.toggle("hidden", visible!==0);
  tbody.querySelectorAll("[data-edit]").forEach(b=>b.onclick=()=>startEdit(b.dataset.edit));
  tbody.querySelectorAll("[data-del]").forEach(b=>b.onclick=()=>deleteExpense(b.dataset.del,b));
}

function renderProofSummary(day){
  const c=calc(day);
  const items=[
    ...c.ex.map(e=>({type:"expense", id:e.id, note:e.proof_note})),
    ...c.receipts.filter(r=>!r.legacy).map(r=>({type:"receipt", id:r.id, note:r.description}))
  ];
  if(!items.length){ $("proofSummary").textContent=""; return; }
  const missing=items.filter(i=>proofState(i.type,i.id,i.note)==="missing").length;
  $("proofSummary").textContent = missing
    ? `${items.length-missing} of ${items.length} money entries have a proof. ${missing} still missing.`
    : `${items.length} of ${items.length} money entries have a proof.`;
}

function renderProofControls(){
  const disabled = !attachmentsEnabled;
  $("fProof").disabled = disabled;
  $("rProof").disabled = disabled;
  const help = disabled ? "Attachments are off. Run supabase-attachments.sql in Supabase." : "";
  if(help){
    const fh=$("fProof").parentElement.querySelector(".small");
    const rh=$("rProof").parentElement.querySelector(".small");
    if(fh) fh.textContent=help;
    if(rh) rh.textContent=help;
  }
}

// ---------- FORMS ----------
function resetForm(){
  editingId=null;
  $("formTitle").textContent="Add expense";
  $("saveExpenseBtn").textContent="Add expense";
  $("cancelEditBtn").classList.add("hidden");
  $("expenseForm").reset();
  $("fPaidBy").value="Moazam";
  $("expenseFiles").innerHTML="";
  $("expenseDisclosure").open=false;
  hideErr($("appError"));
}
function startEdit(id){
  const day=currentDay(); if(!day) return;
  const e=day.expenses.find(x=>x.id===id); if(!e) return;
  editingId=id;
  $("expenseDisclosure").open=true;
  $("formTitle").textContent="Edit expense";
  $("saveExpenseBtn").textContent="Save changes";
  $("cancelEditBtn").classList.remove("hidden");
  $("fParticular").value=e.particular;
  $("fSite").value=e.site;
  $("fAmount").value=e.amount;
  $("fPaidBy").value=e.paid_by;
  $("fSigned").checked=(e.signature==="Signed");
  $("fProofNote").value=e.proof_note||"";
  $("fProof").value="";
  renderExpenseFiles(id);
  window.scrollTo({top:document.body.scrollHeight, behavior:"smooth"});
}
function renderExpenseFiles(expenseId){
  const box=$("expenseFiles"); box.innerHTML="";
  const files=attachmentsFor("expense", expenseId);
  files.forEach(file=>{
    const row=document.createElement("div"); row.className="file-row";
    const name=document.createElement("button"); name.type="button"; name.className="link-btn file-link"; name.textContent=file.file_name;
    name.onclick=()=>openProof(file.storage_path);
    const size=document.createElement("span"); size.className="muted small"; size.textContent=window.SBShahProofs.formatSize(file.size_bytes);
    const remove=document.createElement("button"); remove.type="button"; remove.className="table-action table-action--danger"; remove.textContent="Remove";
    remove.onclick=()=>removeAttachment(file);
    row.append(name, size, remove);
    box.appendChild(row);
  });
}

function resetReceiptForm(){
  editingReceiptId=null;
  $("saveReceiptBtn").textContent="Add receipt";
  $("cancelReceiptBtn").classList.add("hidden");
  $("receiptForm").reset();
  $("receiptFiles").innerHTML="";
  $("receiptsDisclosure").open=false;
  hideErr($("receiptError"));
}
function startReceiptEdit(id){
  const day=currentDay(); if(!day) return;
  const receipt=(day.receipts||[]).find(r=>r.id===id); if(!receipt) return;
  editingReceiptId=id;
  $("receiptsDisclosure").open=true;
  $("saveReceiptBtn").textContent="Save receipt";
  $("cancelReceiptBtn").classList.remove("hidden");
  $("rAmount").value=receipt.amount;
  $("rSource").value=receipt.source;
  $("rMethod").value=receipt.method||"Cash";
  $("rReference").value=receipt.reference||"";
  $("rDescription").value=receipt.description||"";
  $("rProof").value="";
  renderReceiptFiles(id);
  $("receiptForm").scrollIntoView({behavior:"smooth", block:"center"});
}
function renderReceiptFiles(receiptId){
  const box=$("receiptFiles"); box.innerHTML="";
  attachmentsFor("receipt", receiptId).forEach(file=>{
    const row=document.createElement("div"); row.className="file-row";
    const name=document.createElement("button"); name.type="button"; name.className="link-btn file-link"; name.textContent=file.file_name;
    name.onclick=()=>openProof(file.storage_path);
    const remove=document.createElement("button"); remove.type="button"; remove.className="table-action table-action--danger"; remove.textContent="Remove";
    remove.onclick=()=>removeAttachment(file);
    row.append(name, remove);
    box.appendChild(row);
  });
}

async function removeAttachment(file){
  if(!confirm(`Remove ${file.file_name}?`)) return;
  let removed=false;
  try {
    const {data,error}=await supabaseClient.rpc("delete_proof_attachment",{p_attachment_id:file.id});
    if(error) throw error;
    if(!data?.deleted) return showErr($("appError"),"The proof file was not found in this account.");
    removed=true;
    await reloadCurrent();
    try { await cleanupPendingProofs(); }
    catch(cleanupError) { showErr($("appError"),`The proof record was removed; file cleanup will retry: ${cleanupError.message||String(cleanupError)}`); }
    if(editingId) renderExpenseFiles(editingId);
    if(editingReceiptId) renderReceiptFiles(editingReceiptId);
    toast("File removed");
  } catch(error) {
    const message=error.message||String(error);
    showErr($("appError"),removed?`Proof record removed, but the view could not refresh: ${message}`:message);
  }
}

// ---------- EVENTS: OPENING + RECEIPTS ----------
$("saveOpeningBtn").onclick = async ()=>{
  const button=$("saveOpeningBtn"); if(button.disabled) return;
  const day=currentDay(); if(!day) return;
  const prev=parseFloat($("prevInput").value);
  if(isNaN(prev)||prev<0) return showErr($("appError"), "Opening balance must be 0 or more.");
  hideErr($("appError"));
  button.disabled=true; button.textContent="Saving...";
  let saved=false;
  try {
    const {error}=await supabaseClient.rpc("save_expense_day_opening_balance",{p_day_id:day.id,p_balance:prev});
    if(error) throw error;
    saved=true;
    await reloadCurrent(); toast("Opening saved.");
  } catch(error) {
    const message=error.message||String(error);
    showErr($("appError"),saved?`Opening balance saved, but the ledger could not refresh: ${message}`:message);
  }
  finally { button.disabled=false; button.textContent="Save opening"; }
};

$("newDayBtn").onclick = async ()=>{
  const button=$("newDayBtn"); if(button.disabled) return;
  const nextDate=$("newDayDate").value||todayISO();
  if(days.some(d=>d.day_date===nextDate)) return showErr($("appError"), "That day already exists. Tap its tab.");
  const previousDay=previousLedgerDay(nextDate);
  const hasExistingDays=days.length>0;
  const previousBalance=previousDay?calc(previousDay).closing:(days.length?days[0].previous_balance:0);
  hideErr($("appError"));
  button.disabled=true; button.textContent="Creating...";
  let created=false;
  try {
    const {data,error}=await supabaseClient.from("expense_days").insert({user_id:user.id,day_date:nextDate,previous_balance:previousBalance,cash_received:0,cash_description:""}).select().single();
    if(error) throw error;
    if(!data) throw new Error("The day could not be created.");
    created=true;
    currentDayId=data.id;
    const month=nextDate.slice(0,7);
    if(monthScope!=="all" && month!==monthScope){ monthScope=month; applyScope(); currentDayId=data.id; }
    await reloadCurrent();
    toast(previousDay
      ? `New day linked to ${fmtDate(previousDay.day_date)}.`
      : hasExistingDays
        ? "Earlier date created. The ledger starting balance was preserved."
        : "First day created. Set its starting balance.");
  } catch(error) {
    const message=error.message||String(error);
    showErr($("appError"),created?`Day created, but the ledger could not refresh: ${message}`:message);
  }
  finally { button.disabled=false; button.textContent="New day"; }
};

$("deleteDayBtn").onclick = async ()=>{
  const day=currentDay();
  const button=$("deleteDayBtn");
  if(!day||button.disabled) return;
  const date=fmtDate(day.day_date);
  const nextDay=days.find(candidate=>candidate.day_date>day.day_date);
  const balanceNotice=nextDay
    ? `Its closing balance of ${money(calc(day).closing)} currently carries into ${fmtDate(nextDay.day_date)}. Deleting this day will recalculate balances from ${fmtDate(nextDay.day_date)} onward.`
    : "No later day currently carries this day's closing balance forward.";
  const confirmation=`Delete ${date} and all of its expenses, receipts, and proof files?\n\n${balanceNotice}\n\nThis cannot be undone. Continue?`;
  if(!confirm(confirmation)) return;
  hideErr($("appError"));
  button.disabled=true; button.textContent="Deleting...";
  let wasDeleted=false;
  try {
    const {data,error}=await supabaseClient.rpc("delete_expense_day",{p_day_id:day.id});
    if(error) throw error;
    if(!data?.deleted) throw new Error("The selected day was not found in this account.");
    wasDeleted=true;
    if(editingId&&day.expenses.some(expense=>expense.id===editingId)) resetForm();
    if(editingReceiptId&&day.receipts.some(receipt=>receipt.id===editingReceiptId)) resetReceiptForm();
    currentDayId=null;
    await reloadCurrent();
    try {
      const cleaned=await cleanupPendingProofs();
      toast(cleaned?`Deleted ${date} and its records; removed ${cleaned} proof file(s).`:`Deleted ${date} and its records.`);
    } catch(cleanupError) {
      showErr($("appError"),`${date} was deleted. Proof file cleanup is queued and will retry: ${cleanupError.message||String(cleanupError)}`);
    }
  } catch(error) {
    const message=error.message||String(error);
    showErr($("appError"),wasDeleted?`${date} was deleted, but the ledger could not refresh: ${message}`:`Unable to delete ${date}: ${message}`);
  } finally {
    button.disabled=false; button.textContent="Delete day";
  }
};

$("receiptForm").addEventListener("submit", async (e)=>{
  e.preventDefault();
  const button=$("saveReceiptBtn"); if(button.disabled) return;
  const day=currentDay(); if(!day) return;
  if(!receiptsEnabled) return showErr($("receiptError"), "Run supabase-cash-receipts.sql in Supabase first.");
  const amount=parseFloat($("rAmount").value);
  const source=$("rSource").value.trim();
  const method=$("rMethod").value;
  const reference=$("rReference").value.trim();
  const description=$("rDescription").value.trim();
  const files=attachmentsEnabled ? Array.from($("rProof").files||[]) : [];
  const existing=editingReceiptId ? attachmentsFor("receipt", editingReceiptId) : [];
  if(isNaN(amount)||amount<=0) return showErr($("receiptError"), "Amount must be greater than 0.");
  if(!source) return showErr($("receiptError"), "Enter who the money came from.");
  if(!files.length && !existing.length && description.length<3) return showErr($("receiptError"), "Attach a proof file or write a note about it.");
  const badFile=files.map(f=>window.SBShahProofs.validate(f)).find(Boolean);
  if(badFile) return showErr($("receiptError"), badFile);
  hideErr($("receiptError"));
  const idle=editingReceiptId?"Save receipt":"Add receipt";
  button.disabled=true; button.textContent="Saving...";
  let uploaded=[];
  let savedSuccessfully=false;
  try {
    uploaded=files.length?await window.SBShahProofs.upload(supabaseClient,user.id,day.id,files):[];
    const {data,error}=await supabaseClient.rpc("save_cash_receipt",{
      p_receipt_id:editingReceiptId||null,p_day_id:day.id,p_amount:amount,p_source:source,
      p_method:method,p_reference:reference,p_description:description,p_files:attachmentPayload(uploaded)
    });
    if(error) throw error;
    if(!data) throw new Error("The receipt could not be saved.");
    savedSuccessfully=true;
    toast(editingReceiptId?"Receipt updated":"Receipt added");
    resetReceiptForm();
    await reloadCurrent();
  } catch(error) {
    const orphaned=[...uploaded,...(error.unlinkedProofs||[])];
    const cleanupError=savedSuccessfully?null:await cleanupUnlinkedProofs(orphaned);
    const message=error.message||String(error);
    const cleanupMessage=cleanupError?(cleanupError.queued?"Proof cleanup is queued for retry.":`Proof cleanup also failed: ${cleanupError.error.message||String(cleanupError.error)}`):"";
    showErr($("receiptError"),savedSuccessfully?`Receipt saved, but the ledger could not refresh: ${message}`:cleanupMessage?`${message}. ${cleanupMessage}`:message);
  }
  finally { button.disabled=false; button.textContent=idle; }
});
$("cancelReceiptBtn").onclick=()=>resetReceiptForm();

async function deleteReceipt(receipt, button){
  if(!confirm(`Delete the receipt of ${money(receipt.amount)}?`)||button.disabled) return;
  button.disabled=true; button.textContent="Deleting…";
  try {
    const {data,error}=await supabaseClient.rpc("delete_ledger_entry",{p_entry_type:"receipt",p_entry_id:receipt.id});
    if(error) throw error;
    if(!data?.deleted) throw new Error("The receipt was not found in this account.");
    if(editingReceiptId===receipt.id) resetReceiptForm();
    await reloadCurrent();
    try { await cleanupPendingProofs(); toast("Receipt deleted"); }
    catch(cleanupError) { showErr($("appError"),`Receipt deleted; proof cleanup will retry: ${cleanupError.message||String(cleanupError)}`); }
  } catch(error) { showErr($("appError"),error.message||String(error)); }
  finally { button.disabled=false; button.textContent="Delete"; }
}

// ---------- EVENTS: EXPENSES ----------
$("expenseForm").addEventListener("submit", async (e)=>{
  e.preventDefault();
  const button=$("saveExpenseBtn"); if(button.disabled) return;
  const day=currentDay(); if(!day) return;
  const particular=$("fParticular").value.trim(), site=$("fSite").value.trim(), amount=parseFloat($("fAmount").value);
  const paidBy=$("fPaidBy").value, sig=$("fSigned").checked?"Signed":"Pending";
  const proofNote=$("fProofNote").value.trim();
  const files=attachmentsEnabled ? Array.from($("fProof").files||[]) : [];
  const existing=editingId ? attachmentsFor("expense", editingId) : [];
  if(!particular) return showErr($("appError"), "Enter Particular.");
  if(!site) return showErr($("appError"), "Enter Site.");
  if(isNaN(amount)||amount<=0) return showErr($("appError"), "Amount must be greater than 0.");
  if(!files.length && !existing.length && proofNote.length<3) return showErr($("appError"), "Attach a proof file or write a note about it.");
  const badFile=files.map(f=>window.SBShahProofs.validate(f)).find(Boolean);
  if(badFile) return showErr($("appError"), badFile);
  hideErr($("appError"));
  const idleLabel=editingId?"Save changes":"Add expense";
  button.disabled=true; button.textContent=editingId?"Saving...":"Adding...";
  let uploaded = [];
  let savedSuccessfully=false;
  try {
    uploaded = files.length ? await window.SBShahProofs.upload(supabaseClient, user.id, day.id, files) : [];
    const {data,error}=await supabaseClient.rpc("save_expense",{
      p_expense_id:editingId||null,p_day_id:day.id,p_particular:particular,p_site:site,
      p_amount:amount,p_paid_by:paidBy,p_signature:sig,p_proof_note:proofNote,p_files:attachmentPayload(uploaded)
    });
    if(error) throw error;
    if(!data) throw new Error("The expense could not be saved.");
    savedSuccessfully=true;
    toast(editingId?"Expense updated":"Expense added");
    resetForm(); await reloadCurrent();
  } catch(error) {
    const orphaned=[...uploaded,...(error.unlinkedProofs||[])];
    const cleanupError=savedSuccessfully?null:await cleanupUnlinkedProofs(orphaned);
    const message=error.message||String(error);
    const cleanupMessage=cleanupError?(cleanupError.queued?"Proof cleanup is queued for retry.":`Proof cleanup also failed: ${cleanupError.error.message||String(cleanupError.error)}`):"";
    showErr($("appError"),savedSuccessfully?`Expense saved, but the ledger could not refresh: ${message}`:cleanupMessage?`${message}. ${cleanupMessage}`:message);
  } finally {
    button.disabled=false;
    button.textContent=idleLabel;
  }
});

$("cancelEditBtn").onclick=()=>resetForm();
$("searchInput").addEventListener("input", renderAll);
$("paidFilter").addEventListener("change", renderAll);
$("viewDayBtn").onclick=()=>setView("day");
$("viewMonthBtn").onclick=()=>setView("month");
$("monthFilter").addEventListener("change", ()=>setScope($("monthFilter").value||"all"));
$("monthPicker").addEventListener("change", ()=>setScope($("monthPicker").value||"all"));
$("monthFilterAll").onclick=()=>setScope("all");
$("monthAllBtn").onclick=()=>setScope("all");
$("showReceiptsToggle").addEventListener("change", renderMonth);
$("monthSearch").addEventListener("input", renderMonth);
$("monthPaidFilter").addEventListener("change", renderMonth);

async function deleteExpense(id,button){
  if(!confirm("Delete this expense?")||button.disabled) return;
  button.disabled=true;
  button.dataset.state="loading";
  button.textContent="Deleting…";
  button.setAttribute("aria-label","Deleting expense");
  try {
    const {data,error}=await supabaseClient.rpc("delete_ledger_entry",{p_entry_type:"expense",p_entry_id:id});
    if(error) return showErr($("appError"),error.message);
    if(!data?.deleted) throw new Error("The expense was not found in this account.");
    if(editingId===id) resetForm();
    await reloadCurrent();
    try { await cleanupPendingProofs(); toast("Expense deleted"); }
    catch(cleanupError) { showErr($("appError"),`Expense deleted; proof cleanup will retry: ${cleanupError.message||String(cleanupError)}`); }
  } catch(error) { showErr($("appError"),error.message||String(error)); }
  finally { button.disabled=false; delete button.dataset.state; button.textContent="Delete"; button.removeAttribute("aria-label"); }
}

// ---------- MONTH VIEW ----------
function renderMonth(){
  const totals = window.SBShahMonthly.monthTotals(days, monthScope);
  $("mOpen").textContent=fmt(totals.opening);
  $("mReceipts").textContent=fmt(totals.receipts);
  $("mFunding").textContent=fmt(totals.funding);
  $("mPaid").textContent=fmt(totals.expenses);
  $("mClosing").textContent=fmt(totals.closing);
  $("mFootPaid").textContent=fmt(totals.expenses);
  $("mFootClosing").textContent=fmt(totals.closing);
  $("monthTitle").textContent = `Monthly summary — ${window.SBShahMonthly.monthLabel(monthScope)}`;
  $("monthSubtitle").textContent = `${totals.days} ${totals.days===1?"day":"days"} · ${totals.entries} ${totals.entries===1?"entry":"entries"}`;

  const includeReceipts=$("showReceiptsToggle").checked;
  const rows=window.SBShahMonthly.monthRows(days, monthScope, {includeReceipts});
  const q=$("monthSearch").value.trim().toLowerCase();
  const pf=$("monthPaidFilter").value;
  const tbody=$("monthBody"); tbody.innerHTML="";
  let visible=0;
  rows.forEach(row=>{
    const haystack=`${row.particular} ${row.site}`.toLowerCase();
    if(q && !haystack.includes(q)) return;
    if(pf!=="All" && row.paid_by!==pf) return;
    visible++;
    const tr=document.createElement("tr");
    if(row.kind!=="expense") tr.className="month-row month-row--"+row.kind;
    const cell=(value,className="")=>{ const td=document.createElement("td"); td.textContent=String(value ?? ""); if(className) td.className=className; tr.appendChild(td); return td; };
    cell(fmtDate(row.date),"month-date");
    cell(row.particular, row.kind==="expense" ? "expense-particular" : "month-label");
    cell(row.site,"expense-site");
    cell(fmt(row.amount),"expense-amount");
    const paidCell=cell("","expense-payer");
    if(row.kind==="expense"){
      const payer=document.createElement("span"); payer.className="payer-chip "+(row.paid_by==="SB Shah"?"payer-chip--company":"payer-chip--staff");
      const dot=document.createElement("span"); dot.className="dot "+(row.paid_by==="SB Shah"?"blue":"gold"); dot.setAttribute("aria-hidden","true");
      const name=document.createElement("span"); name.textContent=row.paid_by;
      payer.append(dot,name); paidCell.appendChild(payer);
    } else {
      const tag=document.createElement("span"); tag.className="payer-chip payer-chip--"+(row.kind==="receipt"?"staff":"company"); tag.textContent=row.kind==="receipt"?"Receipt":"Funding";
      paidCell.appendChild(tag);
    }
    cell(fmt(row.balance),"expense-balance");
    cell("","expense-signature");
    tbody.appendChild(tr);
  });
  $("monthEmpty").classList.toggle("hidden", visible!==0);
}

function buildProofRows(scoped){
  const rows=[];
  scoped.forEach(day=>{
    const c=calc(day);
    c.ex.forEach(e=>{
      const files=attachmentsFor("expense", e.id);
      const state=proofState("expense", e.id, e.proof_note);
      rows.push({
        date:day.day_date, type:"Expense", particular:e.particular, amount:e.amount,
        proof: state==="proof"?"File":state==="note"?"Note":"Missing",
        detail: [e.proof_note, files.map(f=>f.file_name).join(", ")].filter(Boolean).join(" | ")
      });
    });
    c.receipts.forEach(r=>{
      const files=attachmentsFor("receipt", r.id);
      const state=r.legacy ? "note" : proofState("receipt", r.id, r.description);
      rows.push({
        date:day.day_date, type:"Receipt", particular:r.source || "Cash received", amount:r.amount,
        proof: state==="proof"?"File":state==="note"?"Note":"Missing",
        detail: [r.description, files.map(f=>f.file_name).join(", ")].filter(Boolean).join(" | ")
      });
    });
  });
  return rows;
}

$("monthExportBtn").onclick = async ()=>{
  const button=$("monthExportBtn"); if(button.disabled) return;
  button.disabled=true; button.dataset.state="loading"; button.textContent="Preparing..."; hideErr($("appError"));
  try {
    const scoped=window.SBShahMonthly.scopedDays(days, monthScope);
    if(!scoped.length) throw new Error("There are no days in this month to export.");
    const rows=window.SBShahMonthly.monthRows(days, monthScope, {includeReceipts:false});
    const totals=window.SBShahMonthly.monthTotals(days, monthScope);
    const dayTotals=scoped.map(day=>{ const c=calc(day); return {date:day.day_date, opening:c.previous, receipts:c.received, funding:c.sb, available:c.avail, expenses:c.paid, closing:c.closing}; });
    const buffer=await window.SBMonthExport.buildWorkbook({rows, dayTotals, totals, proofRows:buildProofRows(scoped)});
    const name=monthScope==="all"?"All":monthScope;
    downloadBlob(new Blob([buffer], {type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}), `SB-Shah-Monthly-Summary-${name}.xlsx`);
    toast("Monthly summary downloaded");
  } catch(error) {
    showErr($("appError"), `Unable to export the monthly summary: ${error.message||String(error)}`);
  } finally {
    button.disabled=false; delete button.dataset.state; button.textContent="Export Excel";
  }
};

function buildMonthSheetHTML(){
  const scoped=window.SBShahMonthly.scopedDays(days, monthScope);
  const totals=window.SBShahMonthly.monthTotals(days, monthScope);
  const rows=window.SBShahMonthly.monthRows(days, monthScope, {includeReceipts:true});
  const body=rows.map(row=>`<tr>
      <td class="sheet-center">${esc(fmtDate(row.date))}</td>
      <td class="sheet-particular">${esc(row.kind==="expense"?row.particular:(row.kind==="receipt"?"Cash received: "+row.particular:"Paid by SB Shah"))}</td>
      <td class="sheet-site">${esc(row.site)}</td>
      <td class="sheet-num">${esc(sheetNum(row.amount))}</td>
      <td class="sheet-center">${esc(row.kind==="expense"?row.paid_by:(row.kind==="receipt"?"Receipt":"SB Shah"))}</td>
      <td class="sheet-num sheet-balance">${esc(sheetNum(row.balance))}</td>
      <td class="sheet-center"></td>
    </tr>`).join("");
  return `<article class="sheet-paper sheet-paper--month" aria-label="Monthly summary ${esc(window.SBShahMonthly.monthLabel(monthScope))}">
    <header class="sheet-head">
      <img class="sheet-logo" src="assets/logo.png" alt="S.B. Shah logo" />
      <div class="sheet-heading">
        <h3 class="sheet-company">S.B SHAH GOVERNMENT CONTRACTOR</h3>
        <p class="sheet-subtitle">MONTHLY SUMMARY : ${esc(window.SBShahMonthly.monthLabel(monthScope))}</p>
      </div>
    </header>
    <div class="sheet-table-wrap">
      <table class="sheet-table">
        <colgroup>
          <col class="sheet-col-date" /><col class="sheet-col-particular" /><col class="sheet-col-site" />
          <col class="sheet-col-amount" /><col class="sheet-col-paidby" /><col class="sheet-col-balance" /><col class="sheet-col-signature" />
        </colgroup>
        <thead><tr>
          <th scope="col">Date</th><th scope="col">Particular / Name</th><th scope="col">Site/Location</th>
          <th scope="col">Paid<br>Amount<br>(Rs.)</th><th scope="col">Paid by</th><th scope="col">Balance</th><th scope="col">Signature</th>
        </tr></thead>
        <tbody>${body || `<tr><td colspan="7" class="sheet-center">No entries</td></tr>`}</tbody>
        <tfoot><tr class="sheet-total">
          <td></td><td class="sheet-total-label">TOTAL:</td><td></td>
          <td class="sheet-num">${esc(sheetNum(totals.expenses))}</td><td></td>
          <td class="sheet-num">${esc(sheetNum(totals.closing))}</td><td></td>
        </tr></tfoot>
      </table>
    </div>
    <footer class="sheet-signatures">
      <span>KPO: Sign_____________</span>
      <span>Acct:/Admin Sign_________</span>
      <span>SB Shah Sign________</span>
    </footer>
  </article>`;
}

$("monthPdfBtn").onclick = ()=>{
  const scoped=window.SBShahMonthly.scopedDays(days, monthScope);
  if(!scoped.length) return showErr($("appError"), "There are no days in this month to print.");
  printWithPage(buildMonthSheetHTML(), {title:`SB-Shah-Monthly-${monthScope==="all"?"All":monthScope}`, landscape:true});
};

function printWithPage(html, options){
  const settings=options||{};
  $("printSheet").innerHTML=html;
  $("printPageStyle").textContent = settings.landscape
    ? "@page { size: A4 landscape; margin: 10mm 10mm 12mm 10mm; }"
    : "@page { size: A4 portrait; margin: 18mm 16mm 25mm 14mm; }";
  const previousTitle=document.title;
  document.title=settings.title||previousTitle;
  window.setTimeout(()=>{ window.print(); document.title=previousTitle; }, 60);
}

// ---------- SHEET PREVIEW + DAY EXPORT ----------
const SHEET_COL_WIDTHS = [5.28515625, 23.140625, 19.140625, 12.85546875, 11.140625, 13.28515625, 12.28515625];
function sheetNum(n){
  const v = Number(n || 0);
  return Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100);
}
function wrapLineCount(text, maxChars){
  const words = String(text ?? "").trim().split(/\s+/).filter(Boolean);
  if(!words.length) return 1;
  let lines = 1, len = 0;
  for(const word of words){
    if(len === 0) len = word.length;
    else if(len + 1 + word.length <= maxChars) len += 1 + word.length;
    else { lines++; len = word.length; }
  }
  return lines;
}
function expenseRowHeight(particular, site){
  const lines = Math.max(wrapLineCount(particular, 18), wrapLineCount(site, 18), 1);
  return Math.max(18.75, lines * 18.75);
}
function xmlEsc(v){
  return String(v ?? "").replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[ch]));
}
function receiptSheetLabel(receipt){
  return [receipt.source || "Cash received", receipt.method, receipt.reference].filter(Boolean).join(" · ");
}
let exportLogoPromise = null;
function getExportLogoPng(){
  if(exportLogoPromise) return exportLogoPromise;
  exportLogoPromise = new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const size = 256;
        const canvas = document.createElement("canvas");
        canvas.width = size; canvas.height = size;
        const ctx = canvas.getContext("2d");
        ctx.clearRect(0, 0, size, size);
        const scale = Math.min(size / img.naturalWidth, size / img.naturalHeight);
        const w = img.naturalWidth * scale, h = img.naturalHeight * scale;
        ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
        resolve(canvas.toDataURL("image/png").split(",")[1]);
      } catch(error){ reject(error); }
    };
    img.onerror = () => reject(new Error("The logo image could not be loaded."));
    img.src = "assets/logo.png";
  }).catch(error => { exportLogoPromise = null; throw error; });
  return exportLogoPromise;
}
function buildSheetHTML(day){
  const c = calc(day);
  const prevDate = prevDateLabel(day.day_date);
  const receipts = c.receipts;
  const receiptRows = receipts.length
    ? receipts.map(r => `<tr class="sheet-opening sheet-opening-cash">
      <td></td>
      <td class="sheet-label">${esc(receiptSheetLabel(r))}</td>
      <td></td>
      <td class="sheet-num">${esc(sheetNum(r.amount))}</td>
      <td></td><td></td><td></td>
    </tr>`).join("")
    : `<tr class="sheet-opening sheet-opening-cash">
      <td></td><td class="sheet-label">Cash received</td><td></td>
      <td class="sheet-num">0</td><td></td><td></td><td></td>
    </tr>`;
  const rows = c.ex.map((e, i) => `<tr>
      <td class="sheet-center">${esc(e.sr_no)}</td>
      <td class="sheet-particular">${esc(e.particular)}</td>
      <td class="sheet-site">${esc(e.site)}</td>
      <td class="sheet-num">${esc(sheetNum(e.amount))}</td>
      <td class="sheet-center">${esc(e.paid_by)}</td>
      <td class="sheet-num sheet-balance">${esc(sheetNum(c.running[i]))}</td>
      <td class="sheet-center"></td>
    </tr>`).join("");
  const dataRows = rows || `<tr class="sheet-empty-row"><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr>`;
  return `<article class="sheet-paper" aria-label="Daily expense sheet for ${esc(fmtDate(day.day_date))}">
    <header class="sheet-head">
      <img class="sheet-logo" src="assets/logo.png" alt="S.B. Shah logo" />
      <div class="sheet-heading">
        <h3 class="sheet-company">S.B SHAH GOVERNMENT CONTRACTOR</h3>
        <p class="sheet-subtitle">DAILY EXPENSE SHEET : ${esc(fmtDate(day.day_date))}</p>
      </div>
    </header>
    <div class="sheet-table-wrap">
      <table class="sheet-table">
        <colgroup>
          <col class="sheet-col-sr" /><col class="sheet-col-particular" /><col class="sheet-col-site" />
          <col class="sheet-col-amount" /><col class="sheet-col-paidby" /><col class="sheet-col-balance" /><col class="sheet-col-signature" />
        </colgroup>
        <thead>
          <tr>
            <th scope="col">Sr.<br>No.</th>
            <th scope="col">Particular / Name</th>
            <th scope="col">Site/Location</th>
            <th scope="col">Paid<br>Amount<br>(Rs.)</th>
            <th scope="col">Paid by</th>
            <th scope="col">Balance</th>
            <th scope="col">Signature</th>
          </tr>
        </thead>
        <tbody>
          <tr class="sheet-opening sheet-opening-prev">
            <td></td>
            <td class="sheet-label">previous balance on dated ${esc(prevDate)}</td>
            <td></td>
            <td class="sheet-num">${esc(sheetNum(day.previous_balance))}</td>
            <td></td><td></td><td></td>
          </tr>
          ${receiptRows}
          <tr class="sheet-opening sheet-opening-sb">
            <td></td>
            <td class="sheet-label">Paid By SB Shah</td>
            <td></td>
            <td class="sheet-num">${esc(sheetNum(c.sb))}</td>
            <td class="sheet-num">${esc(sheetNum(c.avail))}</td>
            <td></td><td></td>
          </tr>
          ${dataRows}
          <tr class="sheet-blank"><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr>
          <tr class="sheet-total">
            <td></td><td></td>
            <td class="sheet-total-label">TOTAL:</td>
            <td class="sheet-num">${esc(sheetNum(c.paid))}</td>
            <td class="sheet-num">${esc(sheetNum(c.avail))}</td>
            <td class="sheet-num">${esc(sheetNum(c.closing))}</td>
            <td></td>
          </tr>
        </tbody>
      </table>
    </div>
    <footer class="sheet-signatures">
      <span>KPO: Sign_____________</span>
      <span>Acct:/Admin Sign_________</span>
      <span>SB Shah Sign________</span>
    </footer>
  </article>`;
}
async function injectWorkbookExtras(buffer, { sheetName, totalRow, logoBase64 }){
  if(typeof JSZip === "undefined") return buffer;
  const zip = await JSZip.loadAsync(buffer);
  const sheetPath = "xl/worksheets/sheet1.xml";
  let sheetXml = await zip.file(sheetPath).async("string");
  const footer = '&L&"Segoe UI Black,Regular"&12   KPO: Sign_____________&C&"Segoe UI Black,Regular"&12Acct:/Admin Sign_________&R&"Segoe UI Black,Regular"&12SB Shah Sign________';
  const pageSetup = `<pageSetup paperSize="9" scale="92" orientation="portrait" horizontalDpi="360" verticalDpi="360"/><headerFooter><oddFooter>${xmlEsc(footer)}</oddFooter></headerFooter>`;
  sheetXml = sheetXml.replace(/<sheetView\b([^>]*?)\/>/, '<sheetView showGridLines="0"$1/>');
  if(!/<sheetPr\b/.test(sheetXml)){
    sheetXml = sheetXml.replace(/(<worksheet\b[^>]*>)/, '$1<sheetPr><pageSetUpPr fitToPage="0"/></sheetPr>');
  }
  const colsXml = '<cols>' + SHEET_COL_WIDTHS.map((w, i) => `<col min="${i+1}" max="${i+1}" width="${w}" customWidth="1"/>`).join("") + '</cols>';
  sheetXml = sheetXml.replace(/<cols>[\s\S]*?<\/cols>/, colsXml);
  if(/<pageMargins\b[^>]*\/>/.test(sheetXml)){
    sheetXml = sheetXml.replace(/(<pageMargins\b[^>]*\/>)/, `$1${pageSetup}`);
  } else {
    sheetXml = sheetXml.replace('</worksheet>', `${pageSetup}</worksheet>`);
  }
  if(logoBase64){
    if(!/<drawing\b/.test(sheetXml)) sheetXml = sheetXml.replace('</worksheet>', '<drawing r:id="rId1"/></worksheet>');
    zip.file("xl/worksheets/_rels/sheet1.xml.rels", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/></Relationships>');
    const drawingXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><xdr:oneCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:ext cx="952500" cy="952500"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="S.B. Shah logo"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill rotWithShape="1"><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="952500" cy="952500"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>';
    zip.file("xl/drawings/drawing1.xml", drawingXml);
    zip.file("xl/drawings/_rels/drawing1.xml.rels", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image1.png"/></Relationships>');
    zip.file("xl/media/image1.png", logoBase64, { base64:true });
  }
  zip.file(sheetPath, sheetXml);
  let types = await zip.file("[Content_Types].xml").async("string");
  if(logoBase64 && !/PartName="\/xl\/drawings\/drawing1\.xml"/.test(types)){
    types = types.replace('</Types>', '<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>');
  }
  if(logoBase64 && !/Extension="png"/i.test(types)){
    types = types.replace('<Default Extension="xml"', '<Default Extension="png" ContentType="image/png"/><Default Extension="xml"');
  }
  zip.file("[Content_Types].xml", types);
  let workbookXml = await zip.file("xl/workbook.xml").async("string");
  const safeSheet = String(sheetName).replace(/'/g, "''");
  const defined = `<definedNames><definedName name="_xlnm.Print_Area" localSheetId="0">'${xmlEsc(safeSheet)}'!$A$1:$G$${totalRow}</definedName></definedNames>`;
  if(!/<definedNames\b/.test(workbookXml)) workbookXml = workbookXml.replace('</sheets>', `</sheets>${defined}`);
  if(!/<calcPr\b/.test(workbookXml)) workbookXml = workbookXml.replace('</workbook>', '<calcPr calcId="0" fullCalcOnLoad="1"/></workbook>');
  zip.file("xl/workbook.xml", workbookXml);
  return zip.generateAsync({ type:"arraybuffer", compression:"DEFLATE" });
}
async function buildExpenseWorkbook(day){
  if(typeof XLSX === "undefined") throw new Error("The spreadsheet library could not be loaded. Check your internet connection.");
  const c = calc(day);
  const prevDate = prevDateLabel(day.day_date);
  const sheetName = fmtDate(day.day_date);
  const logoBase64 = await getExportLogoPng().catch(() => null);
  const green = "FFD9EAD3", black = "FF000000";
  const font = (size, bold=false, italic=false, underline=false, name="Times New Roman") => ({ name, sz:size, bold, italic, underline, color:{ rgb:black } });
  const greenFill = { patternType:"solid", fgColor:{ rgb:green } };
  const thin = { style:"thin", color:{ rgb:black } };
  const box = { top:thin, bottom:thin, left:thin, right:thin };
  const center = { horizontal:"center", vertical:"center", wrapText:true };
  const centerNoWrap = { horizontal:"center", vertical:"center" };
  const leftTop = { horizontal:"left", vertical:"top", wrapText:true };
  const encode = (row, col) => XLSX.utils.encode_cell({ r:row-1, c:col-1 });
  const ws = {};
  const heights = [];
  const setH = (row, pt) => { heights[row-1] = { hpt: pt }; };
  const putText = (addr, value, style) => { ws[addr] = { t:"s", v:String(value ?? ""), s:style }; };
  const putNum = (addr, value, style, formula) => { ws[addr] = formula ? { t:"n", v:Number(value), f:formula, s:style } : { t:"n", v:Number(value), s:style }; };
  const putBlank = (addr, style) => { ws[addr] = { t:"s", v:"", s:style }; };
  const baseCell = { font:font(14), alignment:centerNoWrap, border:box };
  const boldCell = { font:font(14, true), alignment:centerNoWrap, border:box };
  const greenCell = { font:font(14, true), fill:greenFill, alignment:center, border:box };
  const greenLabel = { font:font(14, true), fill:greenFill, alignment:leftTop, border:box };

  // Row map: the opening block grows with the number of receipts.
  const receiptCount = Math.max(1, c.receipts.length);
  const prevRow = 5;
  const receiptStart = 6;
  const receiptEnd = receiptStart + receiptCount - 1;
  const sbRow = receiptEnd + 1;
  const firstDataRow = sbRow + 1;

  setH(1, 36.75); setH(2, 36.75); setH(4, 56.25);
  putText("A1", "        S.B SHAH GOVERNMENT CONTRACTOR", { font:font(20, true, false, false, "Stencil"), alignment:center });
  putText("A2", `DAILY EXPENSE SHEET : ${fmtDate(day.day_date)}`, { font:font(16, true, true, true), alignment:{ horizontal:"center", vertical:"top" } });
  const headers = ["Sr. No.","Particular / Name","Site/Location","Paid Amount (Rs.)","Paid by","Balance","Signature"];
  headers.forEach((label, i) => putText(encode(4, i+1), label, greenCell));

  setH(prevRow, 56.25);
  for(let col=1; col<=7; col++) putBlank(encode(prevRow, col), greenCell);
  putText(`B${prevRow}`, `previous balance on dated ${prevDate}`, greenLabel);
  putNum(`D${prevRow}`, day.previous_balance, greenCell);

  const receipts = c.receipts.length ? c.receipts : [{ source:"Cash received", method:"", reference:"", amount:0 }];
  receipts.forEach((receipt, index) => {
    const row = receiptStart + index;
    setH(row, 42.75);
    for(let col=1; col<=7; col++) putBlank(encode(row, col), greenCell);
    putText(`B${row}`, receiptSheetLabel(receipt), greenLabel);
    putNum(`D${row}`, receipt.amount, greenCell);
  });

  setH(sbRow, 30);
  for(let col=1; col<=7; col++) putBlank(encode(sbRow, col), greenCell);
  putText(`B${sbRow}`, "Paid By SB Shah", greenLabel);

  const dataCount = Math.max(1, c.ex.length);
  const lastDataRow = firstDataRow + dataCount - 1;
  putNum(`D${sbRow}`, c.sb, greenCell, `SUMIF(E${firstDataRow}:E${lastDataRow},"SB Shah",D${firstDataRow}:D${lastDataRow})`);
  putNum(`E${sbRow}`, c.avail, greenCell, `D${prevRow}+SUM(D${receiptStart}:D${receiptEnd})+D${sbRow}`);

  if(!c.ex.length){
    setH(firstDataRow, 18.75);
    for(let col=1; col<=7; col++) putBlank(encode(firstDataRow, col), baseCell);
  }
  c.ex.forEach((expense, index) => {
    const row = firstDataRow + index;
    setH(row, expenseRowHeight(expense.particular, expense.site));
    for(let col=1; col<=7; col++) putBlank(encode(row, col), baseCell);
    putNum(`A${row}`, expense.sr_no, baseCell);
    putText(`B${row}`, expense.particular, { ...baseCell, alignment:leftTop });
    putText(`C${row}`, expense.site, { ...baseCell, alignment:center });
    putNum(`D${row}`, expense.amount, baseCell);
    putText(`E${row}`, expense.paid_by, baseCell);
    const runningFormula = index === 0 ? `E${sbRow}-D${row}` : `F${row-1}-D${row}`;
    putNum(`F${row}`, c.running[index], boldCell, runningFormula);
  });

  const blankRow = lastDataRow + 1;
  const totalRow = lastDataRow + 2;
  setH(blankRow, 18.75); setH(totalRow, 18.75);
  for(let col=1; col<=7; col++) putBlank(encode(blankRow, col), baseCell);
  for(let col=1; col<=7; col++) putBlank(encode(totalRow, col), boldCell);
  putText(`C${totalRow}`, "TOTAL:", boldCell);
  putNum(`D${totalRow}`, c.paid, boldCell, `SUM(D${firstDataRow}:D${lastDataRow})`);
  putNum(`E${totalRow}`, c.avail, boldCell, `E${sbRow}`);
  putNum(`F${totalRow}`, c.closing, boldCell, `E${totalRow}-D${totalRow}`);
  ws["!ref"] = `A1:G${totalRow}`;
  ws["!merges"] = [{ s:{r:0,c:0}, e:{r:0,c:6} }, { s:{r:1,c:0}, e:{r:1,c:6} }];
  ws["!cols"] = SHEET_COL_WIDTHS.map(wch => ({ wch }));
  ws["!rows"] = heights;
  ws["!margins"] = { left:0.56, right:0.64, top:0.7, bottom:1.0, header:0.5, footer:0.5 };
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  const buffer = XLSX.write(wb, { bookType:"xlsx", type:"array" });
  return injectWorkbookExtras(buffer, { sheetName, totalRow, logoBase64 });
}
function downloadBlob(blob, filename){
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url; link.download = filename; link.style.display = "none";
  document.body.appendChild(link); link.click(); link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
function openSheetPreview(){
  const day = currentDay(); if(!day) return;
  const c = calc(day);
  $("previewTitle").textContent = `Daily expense sheet — ${fmtDate(day.day_date)}`;
  $("previewSubtitle").textContent = `${c.ex.length} ${c.ex.length === 1 ? "entry" : "entries"} · ${c.receipts.length} ${c.receipts.length === 1 ? "receipt" : "receipts"} · closing balance ${money(c.closing)}`;
  $("sheetPreview").innerHTML = buildSheetHTML(day);
  const dialog = $("sheetPreviewDialog");
  if(typeof dialog.showModal === "function") dialog.showModal(); else dialog.setAttribute("open","");
}
function closeSheetPreview(){
  const dialog = $("sheetPreviewDialog");
  if(dialog.open && typeof dialog.close === "function") dialog.close();
  else dialog.removeAttribute("open");
}
$("exportBtn").onclick = openSheetPreview;
$("closePreviewBtn").onclick = closeSheetPreview;
$("previewExportBtn").onclick = async () => {
  const day = currentDay(); if(!day) return;
  const button = $("previewExportBtn"); if(button.disabled) return;
  button.disabled = true; button.textContent = "Preparing..."; hideErr($("appError"));
  try {
    const workbook = await buildExpenseWorkbook(day);
    downloadBlob(new Blob([workbook], { type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `SB-Shah-${day.day_date}.xlsx`);
    toast("Excel file downloaded");
  } catch(error) {
    showErr($("appError"), `Unable to export the Excel sheet: ${error.message || String(error)}`);
  } finally {
    button.disabled = false; button.textContent = "Export Excel";
  }
};
$("previewPdfBtn").onclick = () => {
  const day = currentDay(); if(!day) return;
  printWithPage(buildSheetHTML(day), {title:`SB-Shah-${day.day_date}`, landscape:false});
};

// ---------- INIT ----------
(async function init(){
  $("newDayDate").value=todayISO();
  $("monthFilter").value=todayISO().slice(0,7);
  $("monthPicker").value=todayISO().slice(0,7);
  if(!isConfigured()){
    $("configWarning").classList.remove("hidden");
  } else if(typeof window.supabase?.createClient!=="function"){
    showErr($("authError"),"The authentication library did not load. Check your connection, then reload this page.");
  } else {
    try {
      supabaseClient = window.supabase.createClient(window.SUPABASE_URL, supabasePublicKey());
      const {data,error} = await supabaseClient.auth.getSession();
      if(error) showErr($("authError"),error.message);
      if(data?.session){ user=data.session.user; await afterLogin(); }
      supabaseClient.auth.onAuthStateChange((_ev, session)=>{
        if(session?.user){ user=session.user; if($("appView").classList.contains("hidden")) void afterLogin(); }
        else { resetState(); showAuth(); }
      });
    } catch(error) {
      showErr($("authError"),error.message||"Unable to connect to Supabase. Reload and try again.");
    }
  }
})();
