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
function toast(msg){ const t=$("toast"); t.textContent=msg; t.classList.remove("hidden"); setTimeout(()=>t.classList.add("hidden"), 2600); }
function showErr(el, msg){ el.textContent=msg; el.classList.remove("hidden"); }
function hideErr(el){ el.classList.add("hidden"); }

let supabaseClient = null;
let user = null;
let days = []; // {id, day_date, previous_balance, cash_received, expenses:[]}
let currentDayId = null;
let editingId = null;
let loginLoadPromise = null;
let excelJsLoadPromise = null;
let exportStatusTimer = null;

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
    days.push({id:d.id, day_date:d.day_date, previous_balance:Number(d.previous_balance), cash_received:Number(d.cash_received), expenses:(exRows||[]).map(r=>({id:r.id, sr_no:r.sr_no, particular:r.particular, site:r.site, amount:Number(r.amount), paid_by:r.paid_by, signature:r.signature}))});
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
  const prev=parseFloat($("prevInput").value), cash=parseFloat($("cashInput").value);
  if((!previousDay&&(isNaN(prev)||prev<0))||isNaN(cash)||cash<0) return showErr($("appError"), "Opening values must be 0 or more.");
  hideErr($("appError"));
  button.disabled=true; button.textContent="Saving...";
  try {
    const openingValues={cash_received:cash};
    if(!previousDay) openingValues.previous_balance=prev;
    const {error}=await supabaseClient.from("expense_days").update(openingValues).eq("id",day.id).eq("user_id",user.id);
    if(error) return showErr($("appError"),error.message);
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
    const {data,error}=await supabaseClient.from("expense_days").insert({user_id:user.id,day_date:nextDate,previous_balance:previousBalance,cash_received:0}).select().single();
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
function loadExcelJS(){
  if(window.ExcelJS) return Promise.resolve(window.ExcelJS);
  if(excelJsLoadPromise) return excelJsLoadPromise;
  excelJsLoadPromise=new Promise((resolve,reject)=>{
    const script=document.createElement("script");
    script.src="https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js";
    script.integrity="sha384-Pqp51FUN2/qzfxZxBCtF0stpc9ONI6MYZpVqmo8m20SoaQCzf+arZvACkLkirlPz";
    script.crossOrigin="anonymous";
    script.onload=()=>{
      if(window.ExcelJS) resolve(window.ExcelJS);
      else { excelJsLoadPromise=null; reject(new Error("ExcelJS did not initialize.")); }
    };
    script.onerror=()=>{ excelJsLoadPromise=null; reject(new Error("The spreadsheet library could not be loaded.")); };
    document.head.appendChild(script);
  });
  return excelJsLoadPromise;
}
function exportTheme(){
  const styles=getComputedStyle(document.documentElement);
  const color=(token)=>{
    const value=styles.getPropertyValue(token).trim();
    const match=value.match(/^#([0-9a-f]{6})$/i);
    if(!match) throw new Error(`The workbook color token ${token} is unavailable.`);
    return `FF${match[1].toUpperCase()}`;
  };
  return {
    paper:color("--color-paper"), paper2:color("--color-paper-2"),
    ink:color("--color-ink"), ink2:color("--color-ink-2"), muted:color("--color-muted"),
    rule:color("--color-rule"), accent:color("--color-accent"), accentPaper:color("--color-accent-paper"),
    brandDeep:color("--color-brand-deep"), gold:color("--color-gold"), goldPaper:color("--color-gold-paper"),
    success:color("--color-success"), successPaper:color("--color-success-paper"),
    warning:color("--color-warning"), warningPaper:color("--color-warning-paper")
  };
}
function solidFill(argb){ return {type:"pattern",pattern:"solid",fgColor:{argb}}; }
function styleExportRow(row, theme, banded){
  for(let col=1;col<=7;col++){
    const cell=row.getCell(col);
    cell.style={
      fill:solidFill(banded?theme.accentPaper:theme.paper),
      font:{name:"Segoe UI",size:10,color:{argb:theme.ink}},
      border:{bottom:{style:"thin",color:{argb:theme.rule}}},
      alignment:{vertical:"middle",horizontal:col===1||col===5||col===7?"center":col===4||col===6?"right":"left",wrapText:col===2||col===3||col===7}
    };
  }
  row.getCell(4).numFmt='"Rs. "#,##0.00;[Red]"Rs. "-#,##0.00';
  row.getCell(6).numFmt='"Rs. "#,##0.00;[Red]"Rs. "-#,##0.00';
}
async function buildExpenseWorkbook(day){
  const c=calc(day);
  const numericValues=[day.previous_balance,day.cash_received,c.sb,c.avail,c.paid,c.closing,...c.ex.map(e=>e.amount),...c.running];
  if(numericValues.some(value=>!Number.isFinite(Number(value)))) throw new Error("This ledger contains a non-numeric balance or amount.");
  const [ExcelJS,templateResponse,logoResponse]=await Promise.all([
    loadExcelJS(),
    fetch("/assets/expense-export-template.xlsx"),
    fetch("/assets/expense-sheet-logo.png")
  ]);
  if(!templateResponse.ok) throw new Error(`The expense-sheet template could not be loaded (HTTP ${templateResponse.status}).`);
  if(!logoResponse.ok) throw new Error(`The expense-sheet logo could not be loaded (HTTP ${logoResponse.status}).`);
  const workbook=new ExcelJS.Workbook();
  await workbook.xlsx.load(await templateResponse.arrayBuffer());
  const worksheet=workbook.getWorksheet(1);
  if(!worksheet) throw new Error("The expense-sheet template does not contain its expected worksheet.");
  const expectedHeaders=["Sr. No.","Particular / Name","Site/Location","Paid Amount (Rs.)","Paid by","Balance","Signature"];
  if(expectedHeaders.some((value,index)=>String(worksheet.getCell(4,index+1).value??"").trim()!==value)){
    throw new Error("The expense-sheet template columns do not match the ledger.");
  }
  delete worksheet.properties.outlineProperties;
  const logoBytes=new Uint8Array(await logoResponse.arrayBuffer());
  let logoBinary="";
  for(let offset=0;offset<logoBytes.length;offset+=8192) logoBinary+=String.fromCharCode(...logoBytes.subarray(offset,offset+8192));
  const logoId=workbook.addImage({base64:`data:image/png;base64,${btoa(logoBinary)}`,extension:"png"});
  worksheet.addImage(logoId,"A1:B3");
  const theme=exportTheme();
  const moneyFormat='"Rs. "#,##0.00;[Red]"Rs. "-#,##0.00';
  worksheet.name=day.day_date;
  worksheet.getCell("A2").value=`DAILY EXPENSE SHEET : ${fmtDate(day.day_date)}`;
  worksheet.getCell("D5").value=Number(day.previous_balance);
  worksheet.getCell("D6").value=Number(day.cash_received);
  worksheet.getCell("D7").value=c.sb;
  worksheet.getCell("E7").value=c.avail;
  for(let rowIndex=5;rowIndex<=7;rowIndex++){
    const row=worksheet.getRow(rowIndex);
    row.height=27;
    for(let col=1;col<=7;col++){
      const cell=row.getCell(col);
      cell.style={
        fill:solidFill(theme.accentPaper),
        font:{name:"Segoe UI",size:10,bold:col===2||col===4||col===5,color:{argb:col===2||col===4||col===5?theme.brandDeep:theme.ink2}},
        border:{bottom:{style:"thin",color:{argb:theme.rule}}},
        alignment:{vertical:"middle",horizontal:col===2?"left":col===4||col===5?"right":"center"}
      };
    }
  }
  for(const address of ["D5","D6","D7"]){
    const cell=worksheet.getCell(address);
    cell.style={
      ...cell.style,
      fill:solidFill(theme.paper),
      font:{name:"Segoe UI",size:11,bold:true,color:{argb:theme.brandDeep}},
      border:{bottom:{style:"thin",color:{argb:theme.accent}}},
      numFmt:moneyFormat
    };
  }
  const availableCell=worksheet.getCell("E7");
  availableCell.style={
    ...availableCell.style,
    fill:solidFill(theme.goldPaper),
    font:{name:"Segoe UI",size:11,bold:true,color:{argb:theme.brandDeep}},
    numFmt:moneyFormat
  };
  const header=worksheet.getRow(4);
  header.height=38;
  for(let col=1;col<=7;col++){
    const cell=header.getCell(col);
    cell.style={
      fill:solidFill(theme.accentPaper),
      font:{name:"Segoe UI",size:10,bold:true,color:{argb:theme.brandDeep}},
      alignment:{horizontal:"center",vertical:"middle",wrapText:true},
      border:{bottom:{style:"medium",color:{argb:theme.gold}}}
    };
  }
  const totalRowIndex=Math.max(24,8+c.ex.length);
  if(totalRowIndex>24){
    const rowsToInsert=totalRowIndex-24;
    worksheet.spliceRows(24,0,...Array.from({length:rowsToInsert},()=>[]));
  }
  c.ex.forEach((expense,index)=>{
    const rowIndex=8+index;
    const row=worksheet.getRow(rowIndex);
    styleExportRow(row,theme,index%2===1);
    row.height=30;
    row.getCell(1).value=Number(expense.sr_no);
    row.getCell(2).value=String(expense.particular??"");
    row.getCell(3).value=String(expense.site??"");
    row.getCell(4).value=Number(expense.amount);
    row.getCell(5).value=String(expense.paid_by??"");
    row.getCell(6).value=c.running[index];
    row.getCell(7).value=String(expense.signature??"");
    row.getCell(2).font={name:"Segoe UI",size:10,bold:true,color:{argb:theme.ink}};
    const payer=row.getCell(5);
    payer.style={
      ...payer.style,
      fill:solidFill(expense.paid_by==="SB Shah"?theme.accentPaper:expense.paid_by==="Moazam"?theme.goldPaper:theme.paper2),
      font:{name:"Segoe UI",size:10,bold:true,color:{argb:expense.paid_by==="SB Shah"?theme.brandDeep:theme.ink2}}
    };
    const signature=row.getCell(7);
    const signed=expense.signature==="Signed";
    signature.style={
      ...signature.style,
      fill:solidFill(signed?theme.successPaper:theme.warningPaper),
      font:{name:"Segoe UI",size:10,bold:true,color:{argb:signed?theme.success:theme.warning}}
    };
  });
  const totalRow=worksheet.getRow(totalRowIndex);
  totalRow.height=30;
  totalRow.getCell(3).value="TOTAL:";
  totalRow.getCell(4).value=c.paid;
  totalRow.getCell(5).value=null;
  totalRow.getCell(6).value=c.closing;
  for(let col=1;col<=7;col++){
    const cell=totalRow.getCell(col);
    cell.style={
      fill:solidFill(theme.goldPaper),
      font:{name:"Segoe UI",size:10,bold:true,color:{argb:theme.brandDeep}},
      border:{top:{style:"medium",color:{argb:theme.gold}}},
      alignment:{horizontal:col===4||col===5||col===6?"right":"center",vertical:"middle"}
    };
  }
  totalRow.getCell(4).numFmt=moneyFormat;
  totalRow.getCell(6).numFmt=moneyFormat;
  worksheet.views=[{state:"frozen",ySplit:4}];
  worksheet.pageSetup.fitToPage=true;
  worksheet.pageSetup.fitToWidth=1;
  worksheet.pageSetup.fitToHeight=0;
  worksheet.pageSetup.printArea=`A1:G${totalRowIndex}`;
  return workbook.xlsx.writeBuffer();
}
$("exportBtn").onclick=async()=>{
  const day=currentDay(); if(!day) return;
  const button=$("exportBtn"),status=$("exportStatus");
  if(exportStatusTimer){window.clearTimeout(exportStatusTimer); exportStatusTimer=null;}
  button.disabled=true; button.dataset.state="loading"; button.textContent="Preparing...";
  button.setAttribute("aria-busy","true");
  status.dataset.state="loading"; status.textContent="Preparing your workbook...";
  hideErr($("appError"));
  try {
    const buffer=await buildExpenseWorkbook(day);
    const blob=new Blob([buffer],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
    const url=URL.createObjectURL(blob),link=document.createElement("a");
    link.href=url; link.download=`SB-Shah-${day.day_date}.xlsx`; link.style.display="none";
    document.body.appendChild(link); link.click(); link.remove();
    window.setTimeout(()=>URL.revokeObjectURL(url),1500);
    button.dataset.state="success"; status.dataset.state="success"; status.textContent="Workbook downloaded.";
    exportStatusTimer=window.setTimeout(()=>{
      if(status.dataset.state==="success"){
        status.textContent=""; status.removeAttribute("data-state"); button.removeAttribute("data-state");
      }
      exportStatusTimer=null;
    },5000);
  } catch(error) {
    const message=error instanceof Error?error.message:String(error);
    button.dataset.state="error"; status.dataset.state="error"; status.textContent="Export failed. Try again.";
    showErr($("appError"),`Unable to export the XLSX workbook: ${message}`);
  } finally {
    button.disabled=false; button.textContent="Export XLSX"; button.removeAttribute("aria-busy");
  }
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



