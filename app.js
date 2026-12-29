(() => {
  "use strict";
  const cfg = window.ELKHETA_SUPABASE_CONFIG || {};
  // Public dashboard: requests use the publishable key and restricted anon policies.
  // Requests use the publishable key and the database's restricted anon policy.
  const client = window.supabase && cfg.url && cfg.publishableKey ? window.supabase.createClient(cfg.url, cfg.publishableKey, {
    auth: { storageKey: "elkheta-teachers-plans-public", persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  }) : null;
  const $ = id => document.getElementById(id);
  const YEAR_ORDER = ["J4","J5","J6","M1","M2","M3","S1","S2","S2 (B)","S3"];
  const CONTENT_ORDER = ["Old","New","Reshoot","Old + Re - Exp"];
  const PAGE_SIZE = 30;
  const AUDIT_PAGE_SIZE = 25;
  let auditPage = 1;
  let rows = [], filtered = [], page = 1, activeSubject = "", activeMetricFilter = "", activeStageIncompleteFilter = "", liveChannel = null;
  const saving = new Set();
  const escape = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const normalize = value => String(value || "").trim().replace(/\s*-\s*/g,"-").replace(/\s+/g," ");
  const subjectOf = row => normalize(row.subject_code || String(row.name || "").split(/-P\d{4}-/i)[0] || "Unclassified");
  const contentClass = value => ({"Old":"content-old","New":"content-new","Reshoot":"content-reshoot","Old + Re - Exp":"content-exp"}[value] || "content-exp");
  const yearClass = value => ({"J4":"year-j4","J5":"year-j5","J6":"year-j6","M1":"year-m1","M2":"year-m2","M3":"year-m3","S1":"year-s1","S2":"year-s2","S2 (B)":"year-s2-b","S3":"year-s3"}[value] || "year-j4");
  const contentColor = value => ({"Old":"#386675","New":"#b6e3b6","Reshoot":"#a61c1c","Old + Re - Exp":"#fff2cc"}[value] || "#6c757d");
  function connection(message, state) { $("connection").textContent = message; $("connection").style.background = state === true ? "#198754" : state === false ? "#b02a37" : "#856404"; }
  function message(text, state = "info") { const el = $("app-message"); el.textContent = text || ""; el.style.background = !text ? "transparent" : state === "error" ? "#fff0f0" : state === "success" ? "#eaf7ef" : "#eef5ff"; el.style.color = state === "error" ? "#9b2020" : state === "success" ? "#176b3c" : "#24466b"; }
  function formatDateTime(value) {
    if (!value) return "—";
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return "—";
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: "Africa/Cairo",
      day: "2-digit", month: "short", year: "numeric",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
      hour12: false
    }).format(date).replace(",", " ·");
  }
  function fillSelect(id, values, label) { const el = $(id), previous = el.value; el.innerHTML = `<option value="">${escape(label)}</option>`; values.forEach(value => { const option = document.createElement("option"); option.value = value; option.textContent = value; el.appendChild(option); }); if (values.includes(previous)) el.value = previous; }
  function setupFilters() {
    fillSelect("year-filter", [...new Set(rows.map(r => r.year))].sort((a,b) => YEAR_ORDER.indexOf(a)-YEAR_ORDER.indexOf(b)), "All years");
    fillSelect("subject-filter", [...new Set(rows.map(subjectOf))].sort(), "All subjects");
    fillSelect("content-filter", [...new Set(rows.map(r => r.content))].sort((a,b) => CONTENT_ORDER.indexOf(a)-CONTENT_ORDER.indexOf(b)), "All content");
    fillSelect("branch-filter", [...new Set(rows.map(r => r.branch))].sort(), "All branches");
  }
  function isOperationOnly(row) {
    const oldCourseException =
      (row.year === "M1" && row.content === "Old" && row.branch === "Alexandria" &&
       normalize(row.name) === "AR-P0159-Mohamed Ismail") ||
      (row.year === "M2" && row.content === "Old" && row.branch === "Alexandria" &&
       normalize(row.name) === "AR-P0141-Abdallah Youssry");
    return (row.content === "Old" && !oldCourseException) ||
      (row.year === "M1" &&
       row.content === "Old + Re - Exp" &&
       row.branch === "Alexandria" &&
       normalize(row.name) === "SCI-EN-P0080-Fady Wageh") ||
      (row.year === "S3" &&
       row.content === "Old + Re - Exp" &&
       row.branch === "Alexandria" &&
       normalize(row.name) === "CH-AR-P0041-Salah Khallaf");
  }
  function isLessonOperationOnly(row) {
    const lessonOperationTeachers = [
      "HX-P0109-Mohamed Khalil",
      "PURE-MATH-AR-P0119-Mohamed Elsamady",
      "MATH-EN-P0032-Shady Elsharkawy",
      "PSYCH-P0126-Mohamed Abdelkader",
      "PHYS-EN-P0195-Abdallah Jibreel"
    ];
    return row.year === "S2 (B)" &&
      row.branch === "Alexandria" &&
      lessonOperationTeachers.includes(normalize(row.name));
  }
  function isExcludedFromPlanCompletion(row) {
    return isOperationOnly(row) || isLessonOperationOnly(row);
  }
  function matchesMetric(row) {
    if (activeMetricFilter === "quality") return !isOperationOnly(row);
    if (activeMetricFilter === "operation") return isOperationOnly(row);
    if (isOperationOnly(row)) return false;
    if (activeMetricFilter === "full_upload") return row.plan_completed === true;
    if (activeMetricFilter === "partial_upload") return row.lesson_number !== null && row.lesson_number !== undefined && row.plan_completed !== true;
    if (activeMetricFilter === "data") return row.data_available === true;
    if (activeMetricFilter === "approved") return row.teacher_approved === true;
    return true;
  }
  function getFiltered(includeStageFilter = true, includeMetricFilter = true) {
    const year=$("year-filter").value, subject=$("subject-filter").value, content=$("content-filter").value, branch=$("branch-filter").value, q=$("search-filter").value.trim().toLowerCase();
    return rows.filter(r => (!year || r.year===year) && (!subject || subjectOf(r)===subject) && (!activeSubject || subjectOf(r)===activeSubject) && (!content || r.content===content) && (!branch || r.branch===branch) && (!q || r.name.toLowerCase().includes(q) || subjectOf(r).toLowerCase().includes(q)) && (!includeMetricFilter || !activeMetricFilter || matchesMetric(r)) && (!includeStageFilter || !activeStageIncompleteFilter || (r.year === activeStageIncompleteFilter && !isExcludedFromPlanCompletion(r) && r.plan_completed !== true)));
  }
  function renderStats(list, operationList = []) {
    const applicable = list.filter(r => !isOperationOnly(r));
    $("kpi-total").textContent = list.length.toLocaleString();
    $("kpi-quality").textContent = operationList.filter(r => !isOperationOnly(r)).length.toLocaleString();
    $("kpi-full-upload").textContent = applicable.filter(r => r.plan_completed === true).length.toLocaleString();
    $("kpi-partial-upload").textContent = applicable.filter(r => r.lesson_number !== null && r.lesson_number !== undefined && r.plan_completed !== true).length.toLocaleString();
    $("kpi-data").textContent = applicable.filter(r => r.data_available === true).length.toLocaleString();
    $("kpi-approved").textContent = applicable.filter(r => r.teacher_approved === true).length.toLocaleString();
    $("kpi-operation").textContent = operationList.filter(isOperationOnly).length.toLocaleString();
    const latest = applicable
      .filter(r => r.updated_at)
      .sort((a,b) => new Date(b.updated_at) - new Date(a.updated_at))[0];
    $("last-updated").textContent = latest ? "Latest update: " + formatDateTime(latest.updated_at) : "No updates recorded";
    [["quality","filter-quality"],["operation","filter-operation"],["full_upload","filter-full-upload"],["partial_upload","filter-partial-upload"],["data","filter-data"],["approved","filter-approved"]].forEach(([key,id]) => {
      const card=$(id), active=activeMetricFilter===key;
      card.classList.toggle("active",active);
      card.setAttribute("aria-pressed",String(active));
    });
  }
  function renderStageStats(list) {
    const root = $("stage-completion-cards");
    if (!root) return;
    root.innerHTML = "";
    YEAR_ORDER.forEach(year => {
      const stageRows = list.filter(r => r.year === year && !isExcludedFromPlanCompletion(r));
      if (!stageRows.length) return;
      const complete = stageRows.filter(r => r.plan_completed === true).length;
      const incomplete = stageRows.length - complete;
      const percent = Math.round((complete / stageRows.length) * 100);
      const card = document.createElement("button");
      card.type = "button";
      card.className = "stage-completion-card" + (activeStageIncompleteFilter === year ? " active" : "");
      card.setAttribute("aria-pressed", String(activeStageIncompleteFilter === year));
      card.title = "Show incomplete plans for " + year;
      card.innerHTML = `
        <span class="stage-card-top"><strong>${escape(year)}</strong><span class="stage-incomplete">${incomplete.toLocaleString()} incomplete</span></span>
        <span class="stage-percent">${percent}% <small>complete</small></span>
        <span class="stage-progress"><span style="width:${percent}%"></span></span>
        <span class="stage-card-foot"><span>${complete.toLocaleString()} complete</span><span>${stageRows.length.toLocaleString()} total</span></span>`;
      card.addEventListener("click", () => {
        activeStageIncompleteFilter = activeStageIncompleteFilter === year ? "" : year;
        activeMetricFilter = "";
        page = 1;
        render();
        const table = $("plans-body").closest(".table-container");
        if (table) table.scrollIntoView({behavior:"smooth", block:"start"});
      });
      root.append(card);
    });
    if (!root.children.length) root.innerHTML = '<div class="text-muted small">No stage data for the selected filters.</div>';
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
  function binaryChoices(field,row,label) {
    const value = row[field];
    return `<div class="availability-options" role="group" aria-label="${label}">
      <label class="availability-option is-true ${value === true ? "selected" : ""}" title="Yes">
        <input class="availability-choice" type="checkbox" name="${field}-${row.id}" data-id="${row.id}" data-field="${field}" value="true" aria-label="${label}: Yes" ${value === true ? "checked" : ""}>
        <span aria-hidden="true">✓</span>
      </label>
      <label class="availability-option is-false ${value === false ? "selected" : ""}" title="No">
        <input class="availability-choice" type="checkbox" name="${field}-${row.id}" data-id="${row.id}" data-field="${field}" value="false" aria-label="${label}: No" ${value === false ? "checked" : ""}>
        <span aria-hidden="true">✕</span>
      </label>
    </div>`;
  }
  function renderTable(list) {
    const body=$("plans-body"); body.innerHTML=""; const pages=Math.max(1,Math.ceil(list.length/PAGE_SIZE)); page=Math.min(page,pages); const start=(page-1)*PAGE_SIZE; const subset=list.slice(start,start+PAGE_SIZE);
    if(!subset.length) body.innerHTML='<tr><td colspan="8" class="text-muted py-5">No records match these filters.</td></tr>';
    let previousYear="";
    subset.forEach(row=>{
      if(row.year!==previousYear){const section=document.createElement("tr");section.className="section-header";section.innerHTML=`<td colspan="8">${escape(row.year)}</td>`;body.append(section);previousYear=row.year;}
      const lesson=row.lesson_number==null?"":String(row.lesson_number);
      const isOld=isOperationOnly(row);
      const operationCell='<td class="operation-cell"><span>Operation</span></td>';
      const lessonCell=(isOld || isLessonOperationOnly(row))?operationCell:`<td><div class="lesson-field">${row.plan_completed
        ? '<span class="lesson-all-display">All</span>'
        : `<input class="lesson-input" type="number" min="0" step="1" inputmode="numeric" value="${escape(lesson)}" data-id="${row.id}" data-field="lesson_number" aria-label="Lesson number for ${escape(row.name)}">`}
        <label class="all-option"><input class="all-check" type="checkbox" data-id="${row.id}" data-field="plan_completed" ${row.plan_completed ? "checked" : ""}><span>All</span></label>
      </div></td>`;
      const dataCell=isOld?operationCell:`<td>${binaryChoices("data_available",row,"Data available?")}</td>`;
      const approvedCell=isOld?operationCell:`<td>${binaryChoices("teacher_approved",row,"Teacher approved?")}</td>`;
      const lastUpdatedCell=isOld?'<td class="last-updated-cell">—</td>':`<td class="last-updated-cell">${escape(formatDateTime(row.updated_at))}</td>`;
      const tr=document.createElement("tr");
      tr.innerHTML=`<td><span class="pill year-pill ${yearClass(row.year)}"><span>${escape(row.year)}</span></span></td><td><span class="pill ${contentClass(row.content)}"><span>${escape(row.content)}</span></span></td><td><span class="pill branch-pill"><span>${escape(row.branch)}</span></span></td><td class="name-cell">${escape(row.name)}</td>${lessonCell}${dataCell}${approvedCell}${lastUpdatedCell}`;
      body.append(tr);
    });
    $("record-count").textContent=list.length.toLocaleString()+" records"; $("page-info").textContent=list.length?`Showing ${start+1}–${Math.min(start+PAGE_SIZE,list.length)} of ${list.length}`:"No records"; $("prev").disabled=page<=1; $("next").disabled=page>=pages;
  }
  function auditFieldLabel(field) {
    return ({
      lesson_number: "Reached Lecture no. on system",
      plan_completed: "Reached lesson status",
      data_available: "Data available?",
      teacher_approved: "Teacher approved?"
    })[field] || field;
  }
  function auditValue(field, value) {
    if (value === null || value === undefined) return "—";
    if (field === "plan_completed") return value === true ? "All" : "Not All";
    if (field === "data_available" || field === "teacher_approved") {
      return value === true ? "✓ Yes" : value === false ? "✕ No" : "—";
    }
    return String(value);
  }
  async function loadAudit(resetPage = false) {
    if (!client) return;
    if (resetPage) auditPage = 1;
    const body = $("audit-body");
    const start = (auditPage - 1) * AUDIT_PAGE_SIZE;
    const selectedTeacher = $("audit-teacher-filter").value;
    let auditQuery = client
      .from("teachers_plans_audit")
      .select("*", { count: "exact" })
      .order("changed_at", { ascending: false })
      .order("id", { ascending: false });
    if (selectedTeacher) auditQuery = auditQuery.eq("teacher_name", selectedTeacher);
    const { data, error, count } = await auditQuery.range(start, start + AUDIT_PAGE_SIZE - 1);
    if (error) {
      body.innerHTML = '<tr><td colspan="7" class="text-danger py-4">Could not load the modification log: ' + escape(error.message) + '</td></tr>';
      $("audit-count").textContent = "Unavailable";
      $("audit-page-info").textContent = "";
      $("audit-prev").disabled = true;
      $("audit-next").disabled = true;
      return;
    }
    const total = count || 0;
    const pages = Math.max(1, Math.ceil(total / AUDIT_PAGE_SIZE));
    auditPage = Math.min(auditPage, pages);
    if (!data || !data.length) {
      body.innerHTML = '<tr><td colspan="7" class="text-muted py-4">No changes have been recorded yet.</td></tr>';
    } else {
      body.innerHTML = data.map(item => `<tr>
        <td class="last-updated-cell">${escape(formatDateTime(item.changed_at))}</td>
        <td class="name-cell">${escape(item.teacher_name)}</td>
        <td>${escape(item.school_year)}</td>
        <td>${escape(item.content_type)}</td>
        <td>${escape(item.branch || "—")}</td>
        <td>${escape(auditFieldLabel(item.field_name))}</td>
        <td>${escape(auditValue(item.field_name, item.old_value))}</td>
        <td>${escape(auditValue(item.field_name, item.new_value))}</td>
      </tr>`).join("");
    }
    $("audit-count").textContent = total.toLocaleString() + " changes";
    $("audit-page-info").textContent = total
      ? `Showing ${start + 1}–${Math.min(start + AUDIT_PAGE_SIZE, total)} of ${total}`
      : "No changes";
    $("audit-prev").disabled = auditPage <= 1;
    $("audit-next").disabled = auditPage >= pages;
  }
  function render() { filtered=getFiltered(); renderStats(filtered, getFiltered(false, false)); renderStageStats(getFiltered(false, false)); renderSubjects(); renderTable(filtered); }
  async function load() {
    connection("Loading data…",null);
    const {data,error}=await client.from("teachers_plans").select("*").order("display_order",{ascending:true});
    if(error){connection("Load failed",false);message("Could not load teacher plans: "+error.message,"error");return null;}
    rows=data||[];
    fillSelect("audit-teacher-filter", [...new Set(rows.map(r => r.name).filter(Boolean))].sort((a,b)=>a.localeCompare(b)), "All teachers");
    void loadAudit(true);
    if(!rows.length){connection("Access required",false);message("This account is not authorized for this dashboard. Ask the administrator to add your work email to teachers_plans_staff.","error");$("plans-body").innerHTML='<tr><td colspan="8" class="py-5">Your account is not on this dashboard\'s access list.</td></tr>';["kpi-total","kpi-quality","kpi-operation","kpi-full-upload","kpi-partial-upload","kpi-data","kpi-approved"].forEach(id=>$(id).textContent="0");$("record-count").textContent="0 records";return false;}
    setupFilters(); page=1; render(); connection("Live connected",true); return true;
  }
  async function save(input) {
    const id=input.dataset.id,field=input.dataset.field;if(!id||! ["lesson_number","plan_completed","data_available","teacher_approved"].includes(field))return;
    const token=id+":"+field;if(saving.has(token))return;let value;
    if(field==="lesson_number"){const raw=input.value.trim();if(raw==="")value=null;else if(!/^\d+$/.test(raw)){message("Enter a whole number only for the lesson number.","error");input.value="";return;}else value=Number(raw);}else if(field==="data_available"||field==="teacher_approved")value=input.checked ? input.value==="true" : null;else value=input.checked;
    const row=rows.find(r=>r.id===id);if(!row)return;
    if(isLessonOperationOnly(row) && (field==="lesson_number" || field==="plan_completed")){render();return;}
    const previous=row[field];saving.add(token);input.disabled=true;message("Saving change…");
    const {data,error}=await client.from("teachers_plans").update({[field]:value}).eq("id",id).select("*").single();saving.delete(token);input.disabled=false;
    if(error||!data){row[field]=previous;message("Save failed: "+(error?error.message:"No updated record returned."),"error");render();return;}
    Object.assign(row,data);message("Saved successfully.","success");render();void loadAudit(true);
  }
  function subscribe() {
    if(liveChannel)client.removeChannel(liveChannel);
    liveChannel=client.channel("teachers-plans-live").on("postgres_changes",{event:"*",schema:"public",table:"teachers_plans"},async payload=>{
      if(payload.eventType==="UPDATE"&&payload.new?.id){const index=rows.findIndex(r=>r.id===payload.new.id);if(index>=0)rows[index]={...rows[index],...payload.new};else await load();render();void loadAudit(true);}
      else {await load();void loadAudit(true);}
    }).subscribe(status=>{if(status==="SUBSCRIBED")connection("Live connected",true);else if(status==="CHANNEL_ERROR"||status==="TIMED_OUT")connection("Live connection issue",false);});
  }
  $("refresh").addEventListener("click",load);
  $("refresh-audit").addEventListener("click",()=>void loadAudit(true));
  $("audit-teacher-filter").addEventListener("change",()=>void loadAudit(true));
  $("clear-audit").addEventListener("click",async()=>{
    const code=window.prompt("Enter employee code to clear the entire modification history:");
    if(code===null)return;
    if(!code.trim()){window.alert("Enter the employee code first.");return;}
    if(!window.confirm("This will permanently delete the entire modification history. Continue?"))return;
    const button=$("clear-audit");
    button.disabled=true;
    try {
      const {data,error}=await client.rpc("clear_teachers_plans_audit",{p_code:code.trim()});
      if(error){
        const detail=String(error.message||"Unknown error");
        const isWrongCode=/invalid employee code/i.test(detail);
        window.alert(isWrongCode
          ? "Incorrect employee code. Enter 2000 to clear the history."
          : "History was not cleared. Details: "+detail+(error.code?" ["+error.code+"]":""));
        return;
      }
      window.alert("History cleared successfully. Deleted entries: "+Number(data||0).toLocaleString());
      await loadAudit(true);
    } catch(err) {
      window.alert("Could not contact the database. History was not changed. Details: "+String(err?.message||err));
    } finally {
      button.disabled=false;
    }
  });
  $("audit-prev").addEventListener("click",()=>{if(auditPage>1){auditPage--;void loadAudit();}});
  $("audit-next").addEventListener("click",()=>{auditPage++;void loadAudit();});
  [["filter-quality","quality"],["filter-operation","operation"],["filter-full-upload","full_upload"],["filter-partial-upload","partial_upload"],["filter-data","data"],["filter-approved","approved"]].forEach(([id,filter])=>{
    $(id).addEventListener("click",()=>{
      activeMetricFilter=activeMetricFilter===filter?"":filter;
      if(filter==="operation" || filter==="quality") activeStageIncompleteFilter="";
      page=1; render();
      const table=$("plans-body").closest(".table-container");
      if(table)table.scrollIntoView({behavior:"smooth",block:"start"});
    });
  });
  ["year-filter","subject-filter","content-filter","branch-filter"].forEach(id=>$(id).addEventListener("change",()=>{if(id==="subject-filter")activeSubject="";page=1;render();}));
  $("search-filter").addEventListener("input",()=>{page=1;render();});
  $("clear-filters").addEventListener("click",()=>{["year-filter","subject-filter","content-filter","branch-filter"].forEach(id=>$(id).value="");$("search-filter").value="";activeSubject="";activeMetricFilter="";activeStageIncompleteFilter="";page=1;render();});
  $("prev").addEventListener("click",()=>{if(page>1){page--;renderTable(filtered);}});
  $("next").addEventListener("click",()=>{if(page<Math.ceil(filtered.length/PAGE_SIZE)){page++;renderTable(filtered);}});
  $("plans-body").addEventListener("change",e=>{if(e.target.matches(".lesson-input,.all-check,.availability-choice,.track-check"))save(e.target);});
  if(!client){
    connection("Configuration error",false);
    message("Supabase is not configured. Check config.js.","error");
  } else {
    void load().then(ok=>{ if(ok===true) subscribe(); });
  }
})();