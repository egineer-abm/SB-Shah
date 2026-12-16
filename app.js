// S.B. SHAH Daily Expense App - Supabase + user-entered data
// Formulas (Excel parity):
//  SB Shah Total = SUM(amount where paid_by='SB Shah')
//  Moazam Total  = SUM(amount where paid_by='Moazam')
//  Total Available = previous_balance + cash_received + SB Shah Total
//  Running(i) = Total Available - SUM(amount up to i)
//  Total Paid = SUM(amount)
//  Closing = Total Available - Total Paid  (== last Running)

const $ = (id) => document.getElementById(id);
const fmt = (n) => "Rs. " + Number(n||0).toLocaleString("en-US", {maximumFractionDigits:2});
const fmtDate = (iso) => {
  const d = new Date(iso + "T00:00:00");
  return d.toLocaleDateString("en-GB", {day:"2-digit", month:"long", year:"numeric"}).replace(/ /g,"-");
};
function toast(msg){ const t=$("toast"); t.textContent=msg; t.classList.remove("hidden"); setTimeout(()=>t.classList.add("hidden"), 2600); }
function showErr(el, msg){ el.textContent=msg; el.classList.remove("hidden"); }
function hideErr(el){ el.classList.add("hidden"); }

let supabaseClient = null;
let user = null;
let days = []; // {id, day_date, previous_balance, cash_received, expenses:[]}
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
    days.push({id:d.id, day_date:d.day_date, previous_balance:Number(d.previous_balance), cash_received:Number(d.cash_received), expenses:(exRows||[]).map(r=>({id:r.id, sr_no:r.sr_no, particular:r.particular, site:r.site, amount:Number(r.amount), paid_by:r.paid_by, signature:r.signature}))});
  }
  if(!currentDayId && days.length) currentDayId = days[0].id;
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
  $("prevInput").value = day.previous_balance; $("cashInput").value = day.cash_received;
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
    const cell=(value)=>{ const td=document.createElement("td"); td.textContent=String(value ?? ""); tr.appendChild(td); return td; };
    cell(e.sr_no); cell(e.particular); cell(e.site); cell(fmt(e.amount));
    const paidCell=cell("");
    const paidDot=document.createElement("span"); paidDot.className="dot "+(e.paid_by==="SB Shah"?"blue":"gold"); paidDot.setAttribute("aria-hidden","true");
    paidCell.append(paidDot,document.createTextNode(e.paid_by));
    cell(fmt(c.running[idx])); cell(e.signature);
    const actions=cell("");
    const edit=document.createElement("button"); edit.type="button"; edit.className="link-btn"; edit.textContent="Edit"; edit.dataset.edit=e.id;
    const remove=document.createElement("button"); remove.type="button"; remove.className="link-btn"; remove.textContent="Delete"; remove.dataset.del=e.id;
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
  try {
    const {error}=await supabaseClient.from("expenses").delete().eq("id",id).eq("user_id",user.id);
    if(error) return showErr($("appError"),error.message);
    await reloadCurrent(); toast("Deleted");
  } catch(error) { showErr($("appError"),error.message||String(error)); }
  finally { button.disabled=false; }
}

async function reloadCurrent(){ const id=currentDayId; await loadDays(); if(!days.find(d=>d.id===id) && days.length) currentDayId=days[0].id; else currentDayId=id; renderAll(); }

// ---------- EVENTS ----------
$("saveOpeningBtn").onclick = async ()=>{
  const button=$("saveOpeningBtn"); if(button.disabled) return;
  const day=currentDay(); if(!day) return;
  const prev=parseFloat($("prevInput").value), cash=parseFloat($("cashInput").value);
  if(isNaN(prev)||prev<0||isNaN(cash)||cash<0) return showErr($("appError"), "Opening values must be 0 or more.");
  hideErr($("appError"));
  button.disabled=true; button.textContent="Saving...";
  try {
    const {error}=await supabaseClient.from("expense_days").update({previous_balance:prev,cash_received:cash}).eq("id",day.id).eq("user_id",user.id);
    if(error) return showErr($("appError"),error.message);
    await reloadCurrent(); toast("Opening saved");
  } catch(error) { showErr($("appError"),error.message||String(error)); }
  finally { button.disabled=false; button.textContent="Save opening"; }
};

$("newDayBtn").onclick = async ()=>{
  const button=$("newDayBtn"); if(button.disabled) return;
  const input=$("newDayDate").value;
  let nextDate = input;
  if(!nextDate && days.length){ const last=new Date(days[days.length-1].day_date); last.setDate(last.getDate()+1); nextDate=last.toISOString().slice(0,10); }
  if(!nextDate) return showErr($("appError"), "Pick a date for the new day.");
  if(days.some(d=>d.day_date===nextDate)) return showErr($("appError"), "That day already exists. Tap its tab.");
  const lastClosing = days.length ? calc(days[days.length-1]).closing : 0;
  hideErr($("appError"));
  button.disabled=true; button.textContent="Creating...";
  try {
    const {data,error}=await supabaseClient.from("expense_days").insert({user_id:user.id,day_date:nextDate,previous_balance:lastClosing,cash_received:0}).select().single();
    if(error) return showErr($("appError"),error.message);
    currentDayId=data.id; await reloadCurrent(); toast("New day created. Previous = last closing");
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
$("exportBtn").onclick=()=>{
  const day=currentDay(); if(!day) return; const c=calc(day);
  const csvText=(value)=>{
    let text=String(value ?? "");
    if(/^[\u0000-\u0020\uFEFF]*[=+\-@]/.test(text)) text="'"+text;
    return `"${text.replace(/"/g,'""')}"`;
  };
  let csv="S.B. SHAH - Daily Expense Sheet\n";
  csv+=`Date,${fmtDate(day.day_date)}\nPrevious Balance,${day.previous_balance}\nCash Received,${day.cash_received}\nSB Shah Total,${c.sb}\nTotal Available,${c.avail}\n\nSr,Particular,Site,Amount,Paid By,Balance,Signature\n`;
  c.ex.forEach((e,i)=>{ csv+=`${e.sr_no},${csvText(e.particular)},${csvText(e.site)},${e.amount},${csvText(e.paid_by)},${c.running[i]},${csvText(e.signature)}\n`; });
  csv+=`TOTAL,,,${c.paid},,${c.closing},\n`;
  const blob=new Blob([csv],{type:"text/csv"}); const a=document.createElement("a"); a.href=URL.createObjectURL(blob); a.download=`SB-Shah-${day.day_date}.csv`; a.click(); URL.revokeObjectURL(a.href);
};

// ---------- INIT ----------
(async function init(){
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



