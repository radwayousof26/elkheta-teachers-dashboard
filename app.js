(() => {
  "use strict";
  const cfg = window.ELKHETA_SUPABASE_CONFIG || {};
  // Keep this app's sign-in isolated from the Employee Exceptions dashboard.
  // Do not persist or restore a session automatically: staff must sign in here.
  const client = window.supabase && cfg.url && cfg.publishableKey ? window.supabase.createClient(cfg.url, cfg.publishableKey, {
    auth: { storageKey: "elkheta-teachers-plans-auth", persistSession: false, autoRefreshToken: true, detectSessionInUrl: false }
  }) : null;
  const $ = id => document.getElementById(id);
  const YEAR_ORDER = ["J4","J5","J6","M1","M2","M3","S1","S2","S2 (B)","S3"];
  const CONTENT_ORDER = ["Old","New","Reshoot","Old + Re - Exp"];
  const PAGE_SIZE = 30;
  let rows = [], filtered = [], page = 1, activeSubject = "", liveChannel = null, activeUser = null;
  const saving = new Set();
  const escape = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const normalize = value => String(value || "").trim().replace(/\s*-\s*/g,"-").replace(/\s+/g," ");
  const subjectOf = row => normalize(row.subject_code || String(row.name || "").split(/-P\d{4}-/i)[0] || "Unclassified");
  const contentClass = value => ({"Old":"content-old","New":"content-new","Reshoot":"content-reshoot","Old + Re - Exp":"content-exp"}[value] || "content-exp");
  const yearClass = value => ({"J4":"year-j4","J5":"year-j5","J6":"year-j6","M1":"year-m1","M2":"year-m2","M3":"year-m3","S1":"year-s1","S2":"year-s2","S2 (B)":"year-s2-b","S3":"year-s3"}[value] || "year-j4");
  const contentColor = value => ({"Old":"#386675","New":"#b6e3b6","Reshoot":"#a61c1c","Old + Re - Exp":"#fff2cc"}[value] || "#6c757d");
  function connection(message, state) { $("connection").textContent = message; $("connection").style.background = state === true ? "#198754" : state === false ? "#b02a37" : "#856404"; }
  function message(text, state = "info") { const el = $("app-message"); el.textContent = text || ""; el.style.background = !text ? "transparent" : state === "error" ? "#fff0f0" : state === "success" ? "#eaf7ef" : "#eef5ff"; el.style.color = state === "error" ? "#9b2020" : state === "success" ? "#176b3c" : "#24466b"; }
  function fillSelect(id, values, label) { const el = $(id), previous = el.value; el.innerHTML = `<option value="">${escape(label)}</option>`; values.forEach(value => { const option = document.createElement("option"); option.value = value; option.textContent = value; el.appendChild(option); }); if (values.includes(previous)) el.value = previous; }
  function setupFilters() {
    fillSelect("year-filter", [...new Set(rows.map(r => r.year))].sort((a,b) => YEAR_ORDER.indexOf(a)-YEAR_ORDER.indexOf(b)), "All years");
    fillSelect("subject-filter", [...new Set(rows.map(subjectOf))].sort(), "All subjects");
    fillSelect("content-filter", [...new Set(rows.map(r => r.content))].sort((a,b) => CONTENT_ORDER.indexOf(a)-CONTENT_ORDER.indexOf(b)), "All content");
    fillSelect("branch-filter", [...new Set(rows.map(r => r.branch))].sort(), "All branches");
  }
  function getFiltered() {
    const year=$("year-filter").value, subject=$("subject-filter").value, content=$("content-filter").value, branch=$("branch-filter").value, q=$("search-filter").value.trim().toLowerCase();
    return rows.filter(r => (!year || r.year===year) && (!subject || subjectOf(r)===subject) && (!activeSubject || subjectOf(r)===activeSubject) && (!content || r.content===content) && (!branch || r.branch===branch) && (!q || r.name.toLowerCase().includes(q) || subjectOf(r).toLowerCase().includes(q)));
  }
  function renderStats(list) {
    $("kpi-total").textContent = list.length.toLocaleString();
    $("kpi-lessons").textContent = list.filter(r => r.lesson_number !== null && r.lesson_number !== undefined).length.toLocaleString();
    $("kpi-data").textContent = list.filter(r => r.data_available === true).length.toLocaleString();
    $("kpi-approved").textContent = list.filter(r => r.teacher_approved === true).length.toLocaleString();
  }
  function renderSubjects() {
    const map = new Map();
    rows.forEach(r => { const s=subjectOf(r); if(!map.has(s)) map.set(s,{total:0,status:{}}); const o=map.get(s); o.total++; o.status[r.content]=(o.status[r.content]||0)+1; });
    const root=$("subject-cards"); root.innerHTML="";
    [...map.entries()].sort((a,b)=>a[0].localeCompare(b[0])).forEach(([name,data]) => {
      const card=document.createElement("button"); card.type="button"; card.className="subject-card"+(activeSubject===name?" active":"");
      const title=document.createElement("div"); title.className="subject-title";
      const n=document.createElement("span"); n.textContent=name; const total=document.createElement("span"); total.className="subject-total"; total.textContent=data.total+" plans"; title.append(n,total); card.append(title);
      const chips=document.createElement("div"); chips.className="chips";
      CONTENT_ORDER.forEach(status=>{if(!data.status[status])return;const chip=document.createElement("span");chip.className="chip";chip.style.borderLeft="4px solid "+contentColor(status);chip.textContent=status+": "+data.status[status];chips.append(chip);});
      card.append(chips); card.addEventListener("click",()=>{activeSubject=activeSubject===name?"":name;$("subject-filter").value=activeSubject;page=1;render();});root.append(card);
    });
    if(!map.size) root.innerHTML='<div class="text-muted small">No subject data.</div>';
  }
  function checkbox(field,row) { const value=row[field], id="cb-"+field+"-"+row.id; const checked=value===true?"checked":""; return `<div class="tick-wrap"><input id="${id}" class="track-check" type="checkbox" data-id="${row.id}" data-field="${field}" ${checked}><label class="check-state" for="${id}">${value===true?"Yes":value===false?"No":"—"}</label></div>`; }
  function renderTable(list) {
    const body=$("plans-body"); body.innerHTML=""; const pages=Math.max(1,Math.ceil(list.length/PAGE_SIZE)); page=Math.min(page,pages); const start=(page-1)*PAGE_SIZE; const subset=list.slice(start,start+PAGE_SIZE);
    if(!subset.length) body.innerHTML='<tr><td colspan="7" class="text-muted py-5">No records match these filters.</td></tr>';
    let previousYear="";
    subset.forEach(row=>{
      if(row.year!==previousYear){const section=document.createElement("tr");section.className="section-header";section.innerHTML=`<td colspan="7">${escape(row.year)}</td>`;body.append(section);previousYear=row.year;}
      const lesson=row.lesson_number==null?"":String(row.lesson_number);
      const tr=document.createElement("tr");
      tr.innerHTML=`<td><span class="pill year-pill ${yearClass(row.year)}"><span>${escape(row.year)}</span></span></td><td><span class="pill ${contentClass(row.content)}"><span>${escape(row.content)}</span></span></td><td><span class="pill branch-pill"><span>${escape(row.branch)}</span></span></td><td class="name-cell">${escape(row.name)}</td><td><input class="form-control lesson-input" type="number" min="0" step="1" inputmode="numeric" value="${escape(lesson)}" data-id="${row.id}" data-field="lesson_number" aria-label="Lesson number for ${escape(row.name)}"></td><td>${checkbox("data_available",row)}</td><td>${checkbox("teacher_approved",row)}</td>`;
      body.append(tr); ["data_available","teacher_approved"].forEach(field=>{const input=tr.querySelector(`[data-field="${field}"]`);if(row[field]===null)input.indeterminate=true;});
    });
    $("record-count").textContent=list.length.toLocaleString()+" records"; $("page-info").textContent=list.length?`Showing ${start+1}–${Math.min(start+PAGE_SIZE,list.length)} of ${list.length}`:"No records"; $("prev").disabled=page<=1; $("next").disabled=page>=pages;
  }
  function render() { filtered=getFiltered(); renderStats(filtered); renderSubjects(); renderTable(filtered); }
  async function load() {
    connection("Loading data…",null);
    const {data,error}=await client.from("teachers_plans").select("*").order("display_order",{ascending:true});
    if(error){connection("Load failed",false);message("Could not load teacher plans: "+error.message,"error");return null;}
    rows=data||[];
    if(!rows.length){connection("Access required",false);message("This account is not authorized for this dashboard. Ask the administrator to add your work email to teachers_plans_staff.","error");$("plans-body").innerHTML='<tr><td colspan="7" class="py-5">Your account is not on this dashboard\'s access list.</td></tr>';["kpi-total","kpi-lessons","kpi-data","kpi-approved"].forEach(id=>$(id).textContent="0");$("record-count").textContent="0 records";return false;}
    setupFilters(); page=1; render(); connection("Live connected",true); $("last-updated").textContent="Loaded "+new Date().toLocaleTimeString(); return true;
  }
  async function save(input) {
    const id=input.dataset.id,field=input.dataset.field;if(!id||! ["lesson_number","data_available","teacher_approved"].includes(field))return;
    const token=id+":"+field;if(saving.has(token))return;let value;
    if(field==="lesson_number"){const raw=input.value.trim();if(raw==="")value=null;else if(!/^\d+$/.test(raw)){message("Enter a whole number only for the lesson number.","error");input.value="";return;}else value=Number(raw);}else value=input.checked;
    const row=rows.find(r=>r.id===id);if(!row)return;const previous=row[field];saving.add(token);input.disabled=true;message("Saving change…");
    const {data,error}=await client.from("teachers_plans").update({[field]:value}).eq("id",id).select("*").single();saving.delete(token);input.disabled=false;
    if(error||!data){row[field]=previous;message("Save failed: "+(error?error.message:"No updated record returned."),"error");render();return;}
    Object.assign(row,data);message("Saved successfully.","success");$("last-updated").textContent="Last saved "+new Date().toLocaleTimeString();render();
  }
  function subscribe() {
    if(liveChannel)client.removeChannel(liveChannel);
    liveChannel=client.channel("teachers-plans-live").on("postgres_changes",{event:"*",schema:"public",table:"teachers_plans"},async payload=>{
      if(payload.eventType==="UPDATE"&&payload.new?.id){const index=rows.findIndex(r=>r.id===payload.new.id);if(index>=0)rows[index]={...rows[index],...payload.new};else await load();render();}
      else await load();
    }).subscribe(status=>{if(status==="SUBSCRIBED")connection("Live connected",true);else if(status==="CHANNEL_ERROR"||status==="TIMED_OUT")connection("Live connection issue",false);});
  }
  async function enter(session) {
    if (!session || activeUser === session.user.id) return;
    activeUser = session.user.id;
    $("login-button").disabled = true;
    $("login-button").textContent = "Checking access…";
    $("login-message").textContent = "Verifying your staff access…";
    const access = await load();
    if (access !== true) {
      const detail = access === false
        ? "This email is not authorized for the Teachers Plans Dashboard. Ask the administrator to add it to teachers_plans_staff."
        : ($("app-message").textContent || "The dashboard could not verify your access. Please try again.");
      activeUser = null;
      rows = [];
      await client.auth.signOut();
      $("app-shell").hidden = true;
      $("login-screen").hidden = false;
      $("login-message").textContent = detail;
      $("login-button").disabled = false;
      $("login-button").textContent = "Sign in";
      return;
    }
    $("login-message").textContent = "";
    $("login-screen").hidden = true;
    $("app-shell").hidden = false;
    $("user-email").textContent = session.user.email || "Signed in";
    $("login-button").disabled = false;
    $("login-button").textContent = "Sign in";
    subscribe();
  }
  async function leave() {
    activeUser = null; rows = [];
    if (liveChannel) { await client.removeChannel(liveChannel); liveChannel = null; }
    $("app-shell").hidden = true;
    $("login-screen").hidden = false;
    $("email").value = "";
    $("password").value = "";
  }
  $("login-form").addEventListener("submit", async e => {
    e.preventDefault();
    if (!client) { $("login-message").textContent = "Supabase configuration is missing in config.js."; return; }
    const button = $("login-button");
    button.disabled = true; button.textContent = "Signing in…"; $("login-message").textContent = "";
    const { error } = await client.auth.signInWithPassword({ email: $("email").value.trim(), password: $("password").value });
    if (error) { $("login-message").textContent = error.message; button.disabled = false; button.textContent = "Sign in"; }
  });
  $("logout").addEventListener("click", async () => { await client.auth.signOut(); });
  $("refresh").addEventListener("click",load);
  ["year-filter","subject-filter","content-filter","branch-filter"].forEach(id=>$(id).addEventListener("change",()=>{if(id==="subject-filter")activeSubject="";page=1;render();}));
  $("search-filter").addEventListener("input",()=>{page=1;render();});
  $("clear-filters").addEventListener("click",()=>{["year-filter","subject-filter","content-filter","branch-filter"].forEach(id=>$(id).value="");$("search-filter").value="";activeSubject="";page=1;render();});
  $("prev").addEventListener("click",()=>{if(page>1){page--;renderTable(filtered);}});$("next").addEventListener("click",()=>{if(page<Math.ceil(filtered.length/PAGE_SIZE)){page++;renderTable(filtered);}});
  $("plans-body").addEventListener("change",e=>{if(e.target.matches(".lesson-input,.track-check"))save(e.target);});
  if(!client){$("login-message").textContent="Supabase is not configured. Check config.js.";$("login-message").style.background="#fff8df";}else{
    // No automatic session restoration. Only an explicit password sign-in opens the app.
    client.auth.onAuthStateChange((event, session) => {
      queueMicrotask(() => {
        if (event === "SIGNED_IN" && session) void enter(session);
        if (event === "SIGNED_OUT" && activeUser) void leave();
      });
    });
  }
})();
