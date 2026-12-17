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
function exportCsv(){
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
}

const rupees = (value) => "Rs. " + Number(value || 0).toLocaleString("en-US", {maximumFractionDigits:2});
function renderSheetPreview(){
  const day=currentDay(); if(!day) return;
  const c=calc(day), sheet=$("sheetPreview");
  $("previewTitle").textContent=`Daily expense sheet · ${fmtDate(day.day_date)}`;
  const date=new Date(day.day_date+"T00:00:00").toLocaleDateString("en-GB",{day:"2-digit",month:"long",year:"numeric"});
  const esc=(v)=>String(v??"").replace(/[&<>\"]/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[ch]));
  const rows=c.ex.map((e,i)=>`<tr><td class="sheet-center">${esc(e.sr_no)}</td><td>${esc(e.particular)}</td><td>${esc(e.site)}</td><td class="sheet-number">${rupees(e.amount)}</td><td class="sheet-center">${esc(e.paid_by)}</td><td class="sheet-number">${rupees(c.running[i])}</td><td class="sheet-center signature-cell">${esc(e.signature||"")}</td></tr>`).join("");
  sheet.innerHTML=`<div class="sheet-paper"><div class="sheet-brandline"><div class="sheet-brand">S.B. SHAH</div><div class="sheet-title-block"><h3>Daily expense sheet</h3><p>Daily cash movement and expense record</p></div><div class="sheet-date"><span>Date</span><strong>${esc(date)}</strong></div></div><div class="sheet-summary"><div><span>Previous balance</span><strong>${rupees(day.previous_balance)}</strong></div><div><span>Cash received</span><strong>${rupees(day.cash_received)}</strong></div><div><span>SB Shah total</span><strong>${rupees(c.sb)}</strong></div><div><span>Total available</span><strong>${rupees(c.avail)}</strong></div><div><span>Total paid</span><strong>${rupees(c.paid)}</strong></div><div class="sheet-closing"><span>Closing balance</span><strong>${rupees(c.closing)}</strong></div></div><div class="sheet-table-wrap"><table class="sheet-table"><thead><tr><th>Sr.</th><th>Particular</th><th>Site</th><th>Amount</th><th>Paid by</th><th>Balance</th><th>Signature</th></tr></thead><tbody>${rows||'<tr><td colspan="7" class="sheet-empty">No expenses recorded for this day.</td></tr>'}</tbody><tfoot><tr><td></td><td><strong>Total</strong></td><td></td><td class="sheet-number"><strong>${rupees(c.paid)}</strong></td><td></td><td class="sheet-number"><strong>${rupees(c.closing)}</strong></td><td></td></tr></tfoot></table></div><div class="sheet-footnote"><span>All amounts in Pakistani rupees</span><span>Prepared from the daily expense ledger</span></div></div>`;
  $("sheetPreviewDialog").showModal();
}

function exportExcel(){
  const day=currentDay(); if(!day) return;
  if(!window.XLSX){ showErr($("appError"),"Excel export is unavailable because the spreadsheet library did not load. Check your connection and try again."); return; }
  const c=calc(day), wb=XLSX.utils.book_new(), ws={};
  const css=getComputedStyle(document.documentElement);
  const hex=(name)=>css.getPropertyValue(name).trim().replace(/^#/,"").toUpperCase();
  const fontName=css.getPropertyValue("--font-body").trim().split(",")[0].replace(/[\"']/g,"").trim();
  const navy=hex("--color-sheet-navy"), blue=hex("--color-sheet-blue"), ink=hex("--color-ink"), pale=hex("--color-sheet-pale"), green=hex("--color-sheet-green"), rule=hex("--color-sheet-rule"), white=hex("--color-paper"), muted=hex("--color-sheet-muted");
  const set=(addr,value,style,formula)=>{ ws[addr]={t:typeof value==="number"?"n":"s",v:value,s:style||{}}; if(formula) ws[addr].f=formula; };
  const border={style:"thin",color:{rgb:rule}}, sideBorders={top:border,bottom:border,left:border,right:border};
  const titleStyle={font:{name:fontName,sz:18,bold:true,color:{rgb:white}},fill:{fgColor:{rgb:navy}},alignment:{vertical:"center",horizontal:"left"}};
  const metaLabel={font:{name:fontName,sz:10,bold:true,color:{rgb:navy}},fill:{fgColor:{rgb:pale}},border:sideBorders,alignment:{vertical:"center"}};
  const metaValue={font:{name:fontName,sz:11,color:{rgb:ink}},border:sideBorders,alignment:{vertical:"center",horizontal:"right"},numFmt:'"Rs. "#,##0.00;[Red]("Rs. "#,##0.00);-'};
  const emphasisValue={...metaValue,font:{name:fontName,sz:11,bold:true,color:{rgb:navy}},fill:{fgColor:{rgb:green}}};
  const headerStyle={font:{name:fontName,sz:10,bold:true,color:{rgb:white}},fill:{fgColor:{rgb:blue}},border:sideBorders,alignment:{horizontal:"center",vertical:"center",wrapText:true}};
  const bodyStyle={font:{name:fontName,sz:10,color:{rgb:ink}},border:{bottom:{style:"thin",color:{rgb:rule}}},alignment:{vertical:"center"}};
  const numericStyle={...bodyStyle,alignment:{horizontal:"right",vertical:"center"},numFmt:'"Rs. "#,##0.00;[Red]("Rs. "#,##0.00);-'};
  const centerStyle={...bodyStyle,alignment:{horizontal:"center",vertical:"center"}};
  const totalStyle={font:{name:fontName,sz:10,bold:true,color:{rgb:navy}},fill:{fgColor:{rgb:pale}},border:{top:{style:"medium",color:{rgb:blue}},bottom:border},alignment:{vertical:"center"}};
  const totalNum={...totalStyle,alignment:{horizontal:"right",vertical:"center"},numFmt:'"Rs. "#,##0.00;[Red]("Rs. "#,##0.00);-'};
  set("A1","S.B. SHAH | DAILY EXPENSE SHEET",titleStyle);
  set("A2","Daily cash movement and expense record",{font:{name:fontName,sz:10,italic:true,color:{rgb:muted}},alignment:{vertical:"center"}});
  const excelDate=Math.floor(Date.parse(day.day_date+"T00:00:00Z")/86400000)+25569;
  set("D2","Date",metaLabel); set("E2",excelDate,{...metaValue,numFmt:"dd-mmmm-yyyy"});
  set("A4","Previous balance",metaLabel); set("B4",Number(day.previous_balance),metaValue);
  set("A5","Cash received",metaLabel); set("B5",Number(day.cash_received),metaValue);
  set("D4","SB Shah total",metaLabel); set("E4",c.sb,metaValue,c.ex.length?`SUMIF(E9:E${8+c.ex.length},"SB Shah",D9:D${8+c.ex.length})`:"0");
  set("D5","Total available",metaLabel); set("E5",c.avail,emphasisValue,"B4+B5+E4");
  set("D6","Total paid",metaLabel); set("E6",c.paid,metaValue,c.ex.length?`SUM(D9:D${8+c.ex.length})`:"0");
  set("D7","Closing balance",{...metaLabel,fill:{fgColor:{rgb:green}}}); set("E7",c.closing,emphasisValue,"E5-E6");
  const headers=["Sr.","Particular","Site","Amount","Paid by","Balance","Signature"];
  headers.forEach((v,i)=>set(XLSX.utils.encode_cell({r:7,c:i}),v,headerStyle));
  c.ex.forEach((e,i)=>{
    const r=8+i, excelRow=r+1;
    set(XLSX.utils.encode_cell({r,c:0}),Number(e.sr_no),centerStyle);
    set(XLSX.utils.encode_cell({r,c:1}),String(e.particular||""),bodyStyle);
    set(XLSX.utils.encode_cell({r,c:2}),String(e.site||""),bodyStyle);
    set(XLSX.utils.encode_cell({r,c:3}),Number(e.amount),numericStyle);
    set(XLSX.utils.encode_cell({r,c:4}),String(e.paid_by||""),centerStyle);
    set(XLSX.utils.encode_cell({r,c:5}),c.running[i],numericStyle,`$E$5-SUM($D$9:D${excelRow})`);
    set(XLSX.utils.encode_cell({r,c:6}),String(e.signature||""),centerStyle);
  });
  const totalRow=8+c.ex.length, totalExcelRow=totalRow+1, lastExpense=8+c.ex.length;
  set(XLSX.utils.encode_cell({r:totalRow,c:1}),"TOTAL",totalStyle);
  set(XLSX.utils.encode_cell({r:totalRow,c:3}),c.paid,totalNum,c.ex.length?`SUM(D9:D${lastExpense})`:"0");
  set(XLSX.utils.encode_cell({r:totalRow,c:5}),c.closing,totalNum,`E5-D${totalExcelRow}`);
  ws["!ref"]=`A1:G${totalExcelRow}`; ws["!merges"]=[{s:{r:0,c:0},e:{r:0,c:6}},{s:{r:1,c:0},e:{r:1,c:2}}];
  ws["!cols"]=[{wch:7},{wch:30},{wch:23},{wch:18},{wch:16},{wch:19},{wch:20}];
  ws["!rows"]=[{hpt:34},{hpt:24},{hpt:9},{hpt:23},{hpt:23},{hpt:23},{hpt:23},{hpt:27},...c.ex.map(()=>({hpt:23})),{hpt:26}];
  ws["!autofilter"]={ref:`A8:G${totalExcelRow}`}; ws["!freeze"]={xSplit:0,ySplit:8,topLeftCell:"A9",activePane:"bottomLeft",state:"frozen"};
  XLSX.utils.book_append_sheet(wb,ws,day.day_date.slice(5)+" "+day.day_date.slice(0,4));
  XLSX.writeFile(wb,`SB-Shah-${day.day_date}.xlsx`,{cellStyles:true});
}
$("exportBtn").onclick=exportExcel;
$("previewExportBtn").onclick=exportExcel;
$("exportCsvBtn").onclick=exportCsv;
$("previewBtn").onclick=renderSheetPreview;
$("closePreviewBtn").onclick=()=>$("sheetPreviewDialog").close();
$("sheetPreviewDialog").addEventListener("click",(event)=>{if(event.target===$("sheetPreviewDialog")) $("sheetPreviewDialog").close();});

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



