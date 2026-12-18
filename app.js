// S.B. SHAH Daily Expense App - Supabase + user-entered data
// Formulas (Excel parity):
//  SB Shah Total = SUM(amount where paid_by='SB Shah')
//  Moazam Total  = SUM(amount where paid_by='Moazam')
//  Total Available = previous_balance + cash_received + SB Shah Total
//  Running(i) = Total Available - SUM(amount up to i)
//  Total Paid = SUM(amount)
//  Closing = Total Available - Total Paid  (== last Running)
//  Each later ledger day opens with the previous saved day's closing balance.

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
function showErr(el, msg){ el.textContent=msg; el.classList.remove("hidden"); }
function hideErr(el){ el.classList.add("hidden"); }

let supabaseClient = null;
let user = null;
let days = []; // {id, day_date, previous_balance, cash_received, cash_description, expenses:[]}
let currentDayId = null;
let editingId = null;
let loginLoadPromise = null;

function isConfigured(){
  return typeof window.SUPABASE_URL === "string" && /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(window.SUPABASE_URL)
    && typeof window.SUPABASE_ANON_KEY === "string" && window.SUPABASE_ANON_KEY.length > 20
    && !/YOUR-|service_role|sb_secret_/i.test(window.SUPABASE_ANON_KEY);
}

function calc(day){
  const ex = [...day.expenses].sort((a,b)=>a.sr_no-b.sr_no);
  const sb = ex.filter(e=>e.paid_by==="SB Shah").reduce((s,e)=>s+Number(e.amount),0);
  const mo = ex.filter(e=>e.paid_by==="Moazam").reduce((s,e)=>s+Number(e.amount),0);
  const avail = Number(day.previous_balance)+Number(day.cash_received)+sb;
  const paid = ex.reduce((s,e)=>s+Number(e.amount),0);
  const closing = avail - paid;
  let cum=0; const running = ex.map(e=>{ cum+=Number(e.amount); return avail-cum; });
  return {ex, sb, mo, avail, paid, closing, running};
}
function currentDay(){ return days.find(d=>d.id===currentDayId); }
function previousLedgerDay(dayDate){
  for(let i=days.length-1;i>=0;i--) if(days[i].day_date<dayDate) return days[i];
  return null;
}
function defaultDayId(){
  const today=todayISO();
  const todayDay=days.find(d=>d.day_date===today);
  if(todayDay) return todayDay.id;
  for(let i=days.length-1;i>=0;i--) if(days[i].day_date<today) return days[i].id;
  return days.length?days[0].id:null;
}
async function persistBalanceChain(){
  for(let i=1;i<days.length;i++){
    const day=days[i], previousBalance=calc(days[i-1]).closing;
    if(Math.abs(Number(day.previous_balance)-previousBalance)>=0.005){
      const {error}=await supabaseClient.from("expense_days").update({previous_balance:previousBalance}).eq("id",day.id).eq("user_id",user.id);
      if(error) throw error;
    }
    day.previous_balance=previousBalance;
  }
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
    user=null; days=[]; currentDayId=null; showAuth(); toast("Signed out");
  } catch(error) { showErr($("appError"),error.message||String(error)); }
  finally { button.disabled=false; }
};

function showAuth(){ $("authView").classList.remove("hidden"); $("appView").classList.add("hidden"); }
function showApp(){ $("authView").classList.add("hidden"); $("appView").classList.remove("hidden"); $("userEmail").textContent = user?.email || ""; }

async function afterLogin(){
  if(loginLoadPromise) return loginLoadPromise;
  loginLoadPromise=(async()=>{
    showApp();
    $("daysLoading").classList.remove("hidden");
    try { await loadDays(); renderAll(); }
    catch(error) { showErr($("appError"),error.message); }
    finally { $("daysLoading").classList.add("hidden"); }
  })().finally(()=>{ loginLoadPromise=null; });
  return loginLoadPromise;
}

// ---------- DATA ----------
async function loadDays(){
  const {data: dayRows, error} = await supabaseClient.from("expense_days").select("*").eq("user_id", user.id).order("day_date", {ascending:true});
  if(error) throw error;
  days=[];
  for(const d of dayRows){
    const {data: exRows,error:expenseError} = await supabaseClient.from("expenses").select("*").eq("user_id", user.id).eq("day_id", d.id).order("sr_no", {ascending:true}); if(expenseError) throw expenseError;
    days.push({id:d.id, day_date:d.day_date, previous_balance:Number(d.previous_balance), cash_received:Number(d.cash_received), cash_description:d.cash_description||"", expenses:(exRows||[]).map(r=>({id:r.id, sr_no:r.sr_no, particular:r.particular, site:r.site, amount:Number(r.amount), paid_by:r.paid_by, signature:r.signature}))});
  }
  days.sort((a,b)=>a.day_date.localeCompare(b.day_date));
  if(!days.some(d=>d.id===currentDayId)) currentDayId=defaultDayId();
  try { await persistBalanceChain(); }
  catch(error) {
    for(let i=1;i<days.length;i++) days[i].previous_balance=calc(days[i-1]).closing;
    showErr($("appError"),`Carry-forward balances could not be fully saved: ${error.message||String(error)}`);
  }
}

// ---------- RENDER ----------
function renderAll(){
  const day = currentDay();
  const hasDay=Boolean(day);
  $("emptyDays").classList.toggle("hidden",hasDay);
  document.querySelectorAll(".day-data").forEach(section=>section.classList.toggle("hidden",!hasDay));
  if(!day){ $("dayTabs").innerHTML=""; return; }
  // tabs
  $("dayTabs").innerHTML="";
  days.forEach(d=>{
    const b=document.createElement("button"); b.className="day-tab"+(d.id===currentDayId?" active":""); b.textContent=fmtDate(d.day_date);
    b.onclick=()=>{ currentDayId=d.id; editingId=null; resetForm(); renderAll(); }; $("dayTabs").appendChild(b);
  });
  $("dayTitle").textContent = `Daily expense sheet: ${fmtDate(day.day_date)}`;
  const previousDay=previousLedgerDay(day.day_date);
  $("prevInput").readOnly=Boolean(previousDay);
  $("prevBalanceHelp").textContent=previousDay
    ? `Linked to ${fmtDate(previousDay.day_date)} closing balance.`
    : "No earlier ledger day. Set this day's starting balance here.";
  $("saveOpeningBtn").textContent=previousDay?"Save cash received":"Save opening";
  $("prevInput").value = day.previous_balance; $("cashInput").value = day.cash_received; $("cashDescInput").value = day.cash_description || "";
  const c = calc(day);
  $("statPrev").textContent = fmt(day.previous_balance);
  $("statAvail").textContent = fmt(c.avail);
  $("statPaid").textContent = fmt(c.paid);
  $("statClosing").textContent = fmt(c.closing);
  $("splitLine").textContent = `SB Shah paid: ${fmt(c.sb)}; Moazam paid: ${fmt(c.mo)}.`;
  $("footPaid").textContent = fmt(c.paid); $("footClosing").textContent = fmt(c.closing);
  // table with search/filter
  const q = $("searchInput").value.trim().toLowerCase();
  const pf = $("paidFilter").value;
  const tbody=$("expenseBody"); tbody.innerHTML="";
  let visible=0;
  c.ex.forEach((e,idx)=>{
    if(q && !(e.particular.toLowerCase().includes(q) || e.site.toLowerCase().includes(q))) return;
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
    const actions=cell("","expense-actions");
    const edit=document.createElement("button"); edit.type="button"; edit.className="table-action"; edit.textContent="Edit"; edit.setAttribute("aria-label",`Edit expense: ${e.particular}`); edit.dataset.edit=e.id;
    const remove=document.createElement("button"); remove.type="button"; remove.className="table-action table-action--danger"; remove.textContent="Delete"; remove.setAttribute("aria-label",`Delete expense: ${e.particular}`); remove.dataset.del=e.id;
    actions.append(edit,document.createTextNode(" "),remove);
    tbody.appendChild(tr);
  });
  $("emptyState").classList.toggle("hidden", visible!==0);
  tbody.querySelectorAll("[data-edit]").forEach(b=>b.onclick=()=>startEdit(b.dataset.edit));
  tbody.querySelectorAll("[data-del]").forEach(b=>b.onclick=()=>deleteExpense(b.dataset.del,b));
}
function resetForm(){ editingId=null; $("formTitle").textContent="Add Expense"; $("saveExpenseBtn").textContent="Add Expense"; $("cancelEditBtn").classList.add("hidden"); $("expenseForm").reset(); $("fPaidBy").value="Moazam"; }
function startEdit(id){ const day=currentDay(); const e=day.expenses.find(x=>x.id===id); if(!e) return; editingId=id; $("formTitle").textContent="Edit Expense"; $("saveExpenseBtn").textContent="Save Changes"; $("cancelEditBtn").classList.remove("hidden"); $("fParticular").value=e.particular; $("fSite").value=e.site; $("fAmount").value=e.amount; $("fPaidBy").value=e.paid_by; $("fSigned").checked=(e.signature==="Signed"); window.scrollTo({top:document.body.scrollHeight, behavior:"smooth"}); }
async function deleteExpense(id,button){
  if(!confirm("Delete this expense?")||button.disabled) return;
  button.disabled=true;
  button.dataset.state="loading";
  button.textContent="Deleting…";
  button.setAttribute("aria-label","Deleting expense");
  try {
    const {error}=await supabaseClient.from("expenses").delete().eq("id",id).eq("user_id",user.id);
    if(error) return showErr($("appError"),error.message);
    await reloadCurrent(); toast("Deleted");
  } catch(error) { showErr($("appError"),error.message||String(error)); }
  finally { button.disabled=false; delete button.dataset.state; button.textContent="Delete"; button.removeAttribute("aria-label"); }
}

async function reloadCurrent(){ const id=currentDayId; await loadDays(); if(days.some(d=>d.id===id)) currentDayId=id; renderAll(); }

// ---------- EVENTS ----------
$("saveOpeningBtn").onclick = async ()=>{
  const button=$("saveOpeningBtn"); if(button.disabled) return;
  const day=currentDay(); if(!day) return;
  const previousDay=previousLedgerDay(day.day_date);
  const idleLabel=previousDay?"Save cash received":"Save opening";
  const prev=parseFloat($("prevInput").value), cash=parseFloat($("cashInput").value), cashDesc=$("cashDescInput").value.trim();
  if((!previousDay&&(isNaN(prev)||prev<0))||isNaN(cash)||cash<0) return showErr($("appError"), "Opening values must be 0 or more.");
  if(cash>0 && !cashDesc) return showErr($("appError"), "Enter the cash source description.");
  hideErr($("appError"));
  button.disabled=true; button.textContent="Saving...";
  try {
    const openingValues={cash_received:cash, cash_description:cashDesc};
    if(!previousDay) openingValues.previous_balance=prev;
    const {error}=await supabaseClient.from("expense_days").update(openingValues).eq("id",day.id).eq("user_id",user.id);
    if(error) return showErr($("appError"), /cash_description/i.test(error.message||"") ? "Run supabase-cash-description.sql once in Supabase to enable the description field." : error.message);
    await reloadCurrent(); toast(previousDay?"Cash received saved.":"Opening saved.");
  } catch(error) { showErr($("appError"),error.message||String(error)); }
  finally { button.disabled=false; button.textContent=idleLabel; }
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
  try {
    const {data,error}=await supabaseClient.from("expense_days").insert({user_id:user.id,day_date:nextDate,previous_balance:previousBalance,cash_received:0,cash_description:""}).select().single();
    if(error) return showErr($("appError"),error.message);
    currentDayId=data.id; await reloadCurrent();
    toast(previousDay
      ? `New day linked to ${fmtDate(previousDay.day_date)}.`
      : hasExistingDays
        ? "Earlier date created. The ledger starting balance was preserved."
        : "First day created. Set its starting balance.");
  } catch(error) { showErr($("appError"),error.message||String(error)); }
  finally { button.disabled=false; button.textContent="New day"; }
};

$("expenseForm").addEventListener("submit", async (e)=>{
  e.preventDefault(); const button=$("saveExpenseBtn"); if(button.disabled) return; const day=currentDay(); if(!day) return;
  const particular=$("fParticular").value.trim(), site=$("fSite").value.trim(), amount=parseFloat($("fAmount").value), paidBy=$("fPaidBy").value, sig=$("fSigned").checked?"Signed":"Pending";
  if(!particular) return showErr($("appError"), "Enter Particular.");
  if(!site) return showErr($("appError"), "Enter Site.");
  if(isNaN(amount)||amount<=0) return showErr($("appError"), "Amount must be greater than 0.");
  hideErr($("appError"));
  const idleLabel=button.textContent;
  button.disabled=true; button.textContent=editingId?"Saving...":"Adding...";
  try {
    if(editingId){
      const {error}=await supabaseClient.from("expenses").update({particular,site,amount,paid_by:paidBy,signature:sig}).eq("id",editingId).eq("user_id",user.id);
      if(error) return showErr($("appError"),error.message);
      toast("Expense updated");
    } else {
      const sr=day.expenses.length?Math.max(...day.expenses.map(x=>x.sr_no))+1:1;
      const {error}=await supabaseClient.from("expenses").insert({user_id:user.id,day_id:day.id,sr_no:sr,particular,site,amount,paid_by:paidBy,signature:sig});
      if(error) return showErr($("appError"),error.message);
      toast("Expense added");
    }
    resetForm(); await reloadCurrent();
  } catch(error) {
    showErr($("appError"),error.message||String(error));
  } finally {
    button.disabled=false;
    if(button.textContent.endsWith("...")) button.textContent=idleLabel;
  }
});
$("cancelEditBtn").onclick=()=>resetForm();
$("searchInput").addEventListener("input", renderAll);
$("paidFilter").addEventListener("change", renderAll);
// ---------- SHEET PREVIEW + EXPORT ----------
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
          <tr class="sheet-opening sheet-opening-cash">
            <td></td>
            <td class="sheet-label">${esc(day.cash_description || "Moazzam from SB SHAH Cash / ubl")}</td>
            <td></td>
            <td class="sheet-num">${esc(sheetNum(day.cash_received))}</td>
            <td></td><td></td><td></td>
          </tr>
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
  // Title rows
  setH(1, 36.75); setH(2, 36.75); setH(4, 56.25);
  putText("A1", "        S.B SHAH GOVERNMENT CONTRACTOR", { font:font(20, true, false, false, "Stencil"), alignment:center });
  putText("A2", `DAILY EXPENSE SHEET : ${fmtDate(day.day_date)}`, { font:font(16, true, true, true), alignment:{ horizontal:"center", vertical:"top" } });
  // Header row
  const headers = ["Sr. No.","Particular / Name","Site/Location","Paid Amount (Rs.)","Paid by","Balance","Signature"];
  headers.forEach((label, i) => putText(encode(4, i+1), label, greenCell));
  // Opening rows 5-7
  setH(5, 56.25); setH(6, 42.75); setH(7, 30);
  for(let row=5; row<=7; row++) for(let col=1; col<=7; col++) putBlank(encode(row, col), greenCell);
  putText("B5", `previous balance on dated ${prevDate}`, greenLabel);
  putText("B6", day.cash_description || "Moazzam from SB SHAH Cash / ubl", greenLabel);
  putText("B7", "Paid By SB Shah", greenLabel);
  const firstDataRow = 8;
  const dataCount = Math.max(1, c.ex.length);
  const lastDataRow = firstDataRow + dataCount - 1;
  putNum("D5", day.previous_balance, greenCell);
  putNum("D6", day.cash_received, greenCell);
  putNum("D7", c.sb, greenCell, `SUMIF(E8:E${lastDataRow},"SB Shah",D8:D${lastDataRow})`);
  putNum("E7", c.avail, greenCell, "D5+D6+D7");
  // Expense rows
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
    const runningFormula = index === 0 ? `E7-D${row}` : `F${row-1}-D${row}`;
    putNum(`F${row}`, c.running[index], boldCell, runningFormula);
  });
  // Blank row + TOTAL row
  const blankRow = lastDataRow + 1;
  const totalRow = lastDataRow + 2;
  setH(blankRow, 18.75); setH(totalRow, 18.75);
  for(let col=1; col<=7; col++) putBlank(encode(blankRow, col), baseCell);
  for(let col=1; col<=7; col++) putBlank(encode(totalRow, col), boldCell);
  putText(`C${totalRow}`, "TOTAL:", boldCell);
  putNum(`D${totalRow}`, c.paid, boldCell, `SUM(D8:D${lastDataRow})`);
  putNum(`E${totalRow}`, c.avail, boldCell, "E7");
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
  $("previewSubtitle").textContent = `${c.ex.length} ${c.ex.length === 1 ? "entry" : "entries"} · closing balance ${money(c.closing)}`;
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
  $("printSheet").innerHTML = buildSheetHTML(day);
  const previousTitle = document.title;
  document.title = `SB-Shah-${day.day_date}`;
  window.setTimeout(() => { window.print(); document.title = previousTitle; }, 60);
};

// ---------- INIT ----------
(async function init(){
  $("newDayDate").value=todayISO();
  if(!isConfigured()){
    $("configWarning").classList.remove("hidden");
  } else {
    supabaseClient = window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY);
    const {data,error} = await supabaseClient.auth.getSession();
    if(error) showErr($("authError"),error.message);
    if(data?.session){ user=data.session.user; await afterLogin(); }
    supabaseClient.auth.onAuthStateChange((_ev, session)=>{
      if(session?.user){ user=session.user; if($("appView").classList.contains("hidden")) void afterLogin(); }
      else { user=null; days=[]; currentDayId=null; showAuth(); }
    });
  }
})();



