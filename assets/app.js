/* TaskFlow — Vanilla JavaScript + Supabase
   1) Add your Supabase URL and publishable/anon key in CONFIG below.
   2) Run schema.sql in the Supabase SQL Editor before using the app.
*/
const CONFIG = {
  SUPABASE_URL: "https://adggbvmoboecjfqdsxmj.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_MX00sFxOrUqwll7KeNeEiw_ccZ8Kul1",
  STORAGE_BUCKET: "task-proofs"
};

const $ = (selector, root=document) => root.querySelector(selector);
const $$ = (selector, root=document) => [...root.querySelectorAll(selector)];
const supabaseReady = window.supabase && CONFIG.SUPABASE_URL.startsWith("https://") && !CONFIG.SUPABASE_URL.includes("YOUR_") && !CONFIG.SUPABASE_ANON_KEY.includes("YOUR_");
const db = supabaseReady ? window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY) : null;
const state = { user:null, profile:null, tasks:[], employees:[], assignments:[], submissions:[], currentView:"dashboard" };
const statusLabels = {assigned:"Assigned",in_progress:"In progress",submitted:"Submitted",approved:"Approved",revision:"Revision required",overdue:"Overdue"};
const priorityLabels = {high:"High",medium:"Medium",low:"Low"};
const initials = name => (name||"U").trim().split(/\s+/).slice(0,2).map(x=>x[0]).join("").toUpperCase();
const escapeHtml = value => String(value??"").replace(/[&<>"']/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const fmtDate = value => value ? new Date(value+"T00:00:00").toLocaleDateString(undefined,{day:"numeric",month:"short",year:"numeric"}) : "Not set";
const isOverdue = a => a.deadline && new Date(a.deadline+"T23:59:59") < new Date() && !["approved"].includes(a.status);
function toast(message){const el=$("#toast");el.textContent=message;el.classList.add("show");clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.classList.remove("show"),3400)}
function fail(error){console.error(error);toast(error?.message||"Something went wrong. Please try again.")}
function setLoading(button,loading,label){if(!button)return;button.disabled=loading;if(loading){button.dataset.oldText=button.innerHTML;button.textContent="Please wait..."}else if(button.dataset.oldText){button.innerHTML=button.dataset.oldText;delete button.dataset.oldText}}
function showAuth(tab="login"){$("#auth-screen").classList.remove("hidden");$("#pending-screen").classList.add("hidden");$("#app-shell").classList.add("hidden");switchAuth(tab)}
function switchAuth(tab){$$("[data-auth-tab]").forEach(b=>b.classList.toggle("active",b.dataset.authTab===tab));$("#login-form-wrap").classList.toggle("hidden",tab!=="login");$("#register-form-wrap").classList.toggle("hidden",tab!=="register")}
function showPending(){$("#auth-screen").classList.add("hidden");$("#app-shell").classList.add("hidden");$("#pending-screen").classList.remove("hidden")}
function showApp(){$("#auth-screen").classList.add("hidden");$("#pending-screen").classList.add("hidden");$("#app-shell").classList.remove("hidden")}
function setRoleUI(){const admin=state.profile.role==="admin";$$(".admin-only").forEach(el=>el.classList.toggle("hidden",!admin));$("#tasks-nav-label").textContent=admin?"All tasks":"My tasks";$("#tasks-page-title").textContent=admin?"All tasks":"My tasks";$("#recent-title").textContent=admin?"Recently assigned tasks":"Your tasks";$("#welcome-eyebrow").textContent=admin?"ADMIN WORKSPACE":"YOUR WORKSPACE";$("#welcome-title").textContent=`${admin?"Welcome back":"Good to see you"}, ${(state.profile.full_name||"there").split(" ")[0]}.`;$("#welcome-subtitle").textContent=admin?"Here’s an overview of your team’s work.":"Here’s what’s happening with your tasks today.";$("#user-name").textContent=state.profile.full_name||state.user.email;$("#user-role").textContent=admin?"Administrator":"Employee";$("#user-avatar").textContent=initials(state.profile.full_name);$("#today-label").textContent=new Date().toLocaleDateString(undefined,{weekday:"short",day:"numeric",month:"short",year:"numeric"})}
async function loadWorkspace(){
  const [profileRes,taskRes,empRes]=await Promise.all([
    db.from("profiles").select("*").eq("id",state.user.id).single(),
    db.from("tasks").select("*, task_assignments(*, profiles:profiles!task_assignments_employee_id_fkey(id,full_name,email))").order("created_at",{ascending:false}),
    db.from("profiles").select("id,full_name,email,role,status,created_at").order("full_name")
  ]);
  if(profileRes.error)throw profileRes.error;
  state.profile=profileRes.data;
  if(state.profile.status!=="active"){showPending();return}
  if(!["admin","employee"].includes(state.profile.role))throw new Error("Your account role is not configured. Ask an administrator.");
  state.tasks=taskRes.error?[]:taskRes.data||[];
  state.employees=empRes.error?[]:empRes.data||[];
  const ids=state.tasks.flatMap(t=>(t.task_assignments||[]).map(a=>a.id));
  if(ids.length){const {data,error}=await db.from("task_submissions").select("*, task_assignments(task_id,employee_id,profiles:profiles!task_assignments_employee_id_fkey(full_name))").in("assignment_id",ids).order("submitted_at",{ascending:false});if(error)console.warn(error);state.submissions=data||[]}else state.submissions=[];
  if(state.profile.role==="employee"){state.tasks=state.tasks.filter(t=>(t.task_assignments||[]).some(a=>a.employee_id===state.user.id));}
  showApp();setRoleUI();renderAll();
}
function allAssignments(){return state.tasks.flatMap(t=>(t.task_assignments||[]).map(a=>({...a,task:t})));}
function myAssignments(){return allAssignments().filter(a=>a.employee_id===state.user.id)}
function effectiveStatus(a){return isOverdue(a)?"overdue":a.status}
function renderStats(){
  const admin=state.profile.role==="admin", arr=admin?allAssignments():myAssignments();
  const stats=[{label:admin?"Total employees":"My tasks",value:admin?state.employees.filter(e=>e.role==="employee").length:arr.length,icon:"♙",foot:admin?"Active team members":"Assigned to you"},{label:"In progress",value:arr.filter(a=>a.status==="in_progress").length,icon:"◷",foot:"Work currently underway"},{label:"Awaiting review",value:arr.filter(a=>a.status==="submitted").length,icon:"◉",foot:"Submitted for approval"},{label:"Completed",value:arr.filter(a=>a.status==="approved").length,icon:"✓",foot:"Approved tasks"}];
  $("#stats-grid").innerHTML=stats.map(s=>`<div class="stat-card"><div class="stat-top">${s.label}<span class="stat-icon">${s.icon}</span></div><div class="stat-value">${s.value}</div><div class="stat-foot">${s.foot}</div></div>`).join("");
  $("#task-nav-count").textContent=arr.filter(a=>!["approved"].includes(a.status)).length;
}
function taskRow(a){
  const status=effectiveStatus(a), employee=a.profiles?.full_name||a.task?.task_assignments?.find(x=>x.id===a.id)?.profiles?.full_name||"";
  return `<div class="task-row"><div class="task-priority ${a.task.priority}"></div><div class="task-row-main"><strong>${escapeHtml(a.task.title)}</strong><small>${state.profile.role==="admin"&&employee?escapeHtml(employee)+" · ":""}Due ${fmtDate(a.task.deadline)}</small></div><div class="task-row-end"><span class="status-pill ${status}">${statusLabels[status]}</span><small>${priorityLabels[a.task.priority]} priority</small></div><button class="mini-btn" data-task-detail="${a.task.id}">Open</button></div>`;
}
function renderDashboard(){
  const arr=(state.profile.role==="admin"?allAssignments():myAssignments()).sort((a,b)=>(a.task.deadline||"9999").localeCompare(b.task.deadline||"9999"));
  $("#recent-tasks").innerHTML=arr.length?arr.slice(0,5).map(taskRow).join(""):`<div class="empty-state">No tasks here yet. ${state.profile.role==="admin"?"Create your first task to get started.":"Your assigned tasks will appear here."}</div>`;
  const upcoming=arr.filter(a=>a.status!=="approved"&&a.task.deadline).slice(0,5);
  $("#upcoming-list").innerHTML=upcoming.length?upcoming.map(a=>{const d=new Date(a.task.deadline+"T00:00:00");return `<div class="upcoming-item"><div class="date-tile"><strong>${d.getDate()}</strong><small>${d.toLocaleDateString(undefined,{month:"short"})}</small></div><div><strong>${escapeHtml(a.task.title)}</strong><small>${isOverdue(a)?"Overdue":`Due ${fmtDate(a.task.deadline)}`}</small></div></div>`}).join(""):`<div class="empty-state">No upcoming deadlines.</div>`;
}
function renderTasks(){
  const admin=state.profile.role==="admin";let arr=admin?allAssignments():myAssignments();
  const search=$("#task-search").value.toLowerCase(), status=$("#status-filter").value, priority=$("#priority-filter").value;
  arr=arr.filter(a=>a.task.title.toLowerCase().includes(search)||String(a.task.description||"").toLowerCase().includes(search));
  if(status!=="all")arr=arr.filter(a=>effectiveStatus(a)===status);
  if(priority!=="all")arr=arr.filter(a=>a.task.priority===priority);
  arr.sort((a,b)=>(a.task.deadline||"9999").localeCompare(b.task.deadline||"9999"));
  $("#tasks-table-wrap").innerHTML=arr.length?`<table class="data-table"><thead><tr><th>Task</th>${admin?"<th>Assigned to</th>":""}<th>Deadline</th><th>Priority</th><th>Status</th><th>Action</th></tr></thead><tbody>${arr.map(a=>`<tr><td><div class="table-title"><strong>${escapeHtml(a.task.title)}</strong><small>${escapeHtml((a.task.description||"").slice(0,65))}</small></div></td>${admin?`<td><div class="employee-cell"><span class="tiny-avatar">${initials(a.profiles?.full_name)}</span>${escapeHtml(a.profiles?.full_name||"Employee")}</div></td>`:""}<td>${fmtDate(a.task.deadline)}</td><td><span class="priority-pill ${a.task.priority}">${priorityLabels[a.task.priority]}</span></td><td><span class="status-pill ${effectiveStatus(a)}">${statusLabels[effectiveStatus(a)]}</span></td><td><button class="mini-btn" data-task-detail="${a.task.id}">View details</button></td></tr>`).join("")}</tbody></table>`:`<div class="empty-state">No tasks match your filters.</div>`;
}
function renderEmployees(){
  const people=state.employees.filter(e=>e.role==="employee");
  $("#employees-wrap").innerHTML=people.length?`<table class="data-table"><thead><tr><th>Employee</th><th>Email</th><th>Access</th><th>Joined</th><th>Action</th></tr></thead><tbody>${people.map(p=>`<tr><td><div class="employee-cell"><span class="tiny-avatar">${initials(p.full_name)}</span><strong>${escapeHtml(p.full_name)}</strong></div></td><td>${escapeHtml(p.email||"")}</td><td><span class="status-pill ${p.status==="active"?"approved":"overdue"}">${p.status==="active"?"Active":"Pending"}</span></td><td>${new Date(p.created_at).toLocaleDateString()}</td><td>${p.status==="pending"?`<button class="mini-btn" data-approve-user="${p.id}">Approve access</button>`:"—"}</td></tr>`).join("")}</tbody></table>`:`<div class="empty-state">No employees found.</div>`;
}
function renderSubmissions(){
  const list=state.submissions.filter(s=>s.review_status==="pending");
  $("#submissions-wrap").innerHTML=list.length?list.map(s=>`<article class="panel submission-card"><span class="status-pill submitted">Awaiting review</span><h3>${escapeHtml(s.task_assignments?.task_id?state.tasks.find(t=>t.id===s.task_assignments.task_id)?.title||"Task submission":"Task submission")}</h3><div class="submission-meta">Submitted by ${escapeHtml(s.task_assignments?.profiles?.full_name||"Employee")} · ${new Date(s.submitted_at).toLocaleString()}</div>${s.comment?`<div class="submission-comment">${escapeHtml(s.comment)}</div>`:""}${s.file_path?`<a class="submission-file" href="#" data-proof-file="${escapeHtml(s.file_path)}">↗ View uploaded proof</a>`:""}<div class="submission-actions"><button class="btn btn-success btn-small" data-review="${s.id}" data-decision="approved">Approve</button><button class="btn btn-danger btn-small" data-review="${s.id}" data-decision="revision">Request revision</button></div></article>`).join(""):`<div class="panel empty-state" style="grid-column:1/-1">All caught up. No submissions waiting for review.</div>`;
}
function renderAll(){renderStats();renderDashboard();renderTasks();if(state.profile.role==="admin"){renderEmployees();renderSubmissions()}}
function navigate(view){if(view==="employees"||view==="submissions"){if(state.profile.role!=="admin")return}state.currentView=view;$$(".view").forEach(v=>v.classList.add("hidden"));$(`#view-${view}`).classList.remove("hidden");$$(".nav-item[data-view]").forEach(b=>b.classList.toggle("active",b.dataset.view===view));$("#breadcrumb-current").textContent=({dashboard:"Overview",tasks:state.profile.role==="admin"?"All tasks":"My tasks",employees:"Employees",submissions:"Submissions"})[view];$("#sidebar").classList.remove("open")}
function openModal(id){$(`#${id}`).classList.remove("hidden")}function closeModal(id){$(`#${id}`).classList.add("hidden")}
async function openTaskDetails(taskId){
  const task=state.tasks.find(t=>t.id===taskId);if(!task)return;
  const assignments=task.task_assignments||[];
  const my=assignments.find(a=>a.employee_id===state.user.id);
  const admin=state.profile.role==="admin";
  const submissions=state.submissions.filter(s=>assignments.some(a=>a.id===s.assignment_id));
  $("#task-modal-title").textContent=task.title;
  $("#task-modal-body").innerHTML=`<div class="detail-meta"><div><small>DEADLINE</small><strong>${fmtDate(task.deadline)}</strong></div><div><small>PRIORITY</small><strong>${priorityLabels[task.priority]}</strong></div><div><small>ASSIGNED PEOPLE</small><strong>${assignments.length} employee(s)</strong></div></div><div class="eyebrow">DESCRIPTION</div><p class="detail-description">${escapeHtml(task.description||"No description provided.")}</p><div class="eyebrow">ASSIGNED EMPLOYEES</div><div class="assignee-list">${assignments.map(a=>`<span class="assignee-chip">${escapeHtml(a.profiles?.full_name||"Employee")} · ${statusLabels[effectiveStatus({...a,task})]}</span>`).join("")}</div>${!admin&&my?`<div class="submission-form"><h3>Update your task</h3><div class="form-stack"><label>Work update / completion notes<textarea id="proof-comment" rows="4" placeholder="Describe what you completed, add links or notes..."></textarea></label><label>Upload proof (optional)<input id="proof-file" class="file-input" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.xls,.xlsx,.zip"></label><div class="muted" style="font-size:10px">Maximum file size: 10 MB. You can submit text, a file, or both.</div><button class="btn btn-primary" id="submit-proof" data-assignment="${my.id}">Submit for review</button></div></div>`:admin?`<div class="submission-form"><h3>Submission history</h3>${submissions.length?submissions.map(s=>`<div class="submission-comment"><strong>${escapeHtml(s.task_assignments?.profiles?.full_name||"Employee")}</strong><br>${escapeHtml(s.comment||"File submitted")}<br><small>${new Date(s.submitted_at).toLocaleString()} · ${escapeHtml(s.review_status)}</small></div>`).join(""):"<p class='muted'>No submissions yet.</p>"}</div>`:""}`;
  openModal("task-modal");
}
async function createTask(form){
  const fd=new FormData(form), selected=$$(".employee-check:checked").map(x=>x.value);
  if(!selected.length)throw new Error("Select at least one employee.");
  if(fd.get("deadline") && fd.get("start_date") && fd.get("deadline")<fd.get("start_date"))throw new Error("Deadline cannot be before the start date.");
  const {data:task,error}=await db.from("tasks").insert({title:fd.get("title").trim(),description:fd.get("description").trim(),start_date:fd.get("start_date")||null,deadline:fd.get("deadline"),priority:fd.get("priority"),created_by:state.user.id}).select().single();
  if(error)throw error;
  const {error:assignError}=await db.from("task_assignments").insert(selected.map(employee_id=>({task_id:task.id,employee_id,status:"assigned"})));
  if(assignError){await db.from("tasks").delete().eq("id",task.id);throw assignError}
  closeModal("create-modal");form.reset();await loadWorkspace();toast("Task created and assigned successfully.");
}
async function submitProof(assignmentId){
  const comment=$("#proof-comment").value.trim(), file=$("#proof-file").files[0];
  if(!comment&&!file)throw new Error("Add a work update or upload a proof file.");
  if(file&&file.size>10*1024*1024)throw new Error("File is larger than 10 MB.");
  let filePath=null;
  if(file){const safe=file.name.replace(/[^a-zA-Z0-9._-]/g,"_");filePath=`${state.user.id}/${assignmentId}/${Date.now()}-${safe}`;const {error}=await db.storage.from(CONFIG.STORAGE_BUCKET).upload(filePath,file,{upsert:false});if(error)throw error}
  const {error:subError}=await db.from("task_submissions").insert({assignment_id:assignmentId,comment,file_path:filePath,review_status:"pending"});
  if(subError)throw subError;
  const {error:upError}=await db.from("task_assignments").update({status:"submitted"}).eq("id",assignmentId);
  if(upError)throw upError;
  closeModal("task-modal");await loadWorkspace();toast("Your work has been submitted for admin review.");
}
async function reviewSubmission(id,decision){
  const note=decision==="revision"?(prompt("What needs to be changed? (optional)")||""):"";
  const {data:sub,error}=await db.from("task_submissions").update({review_status:decision,review_note:note,reviewed_by:state.user.id,reviewed_at:new Date().toISOString()}).eq("id",id).select("assignment_id").single();
  if(error)throw error;
  const {error:assignmentError}=await db.from("task_assignments").update({status:decision==="approved"?"approved":"revision"}).eq("id",sub.assignment_id);
  if(assignmentError)throw assignmentError;
  await loadWorkspace();toast(decision==="approved"?"Submission approved.":"Revision requested.");
}
async function approveEmployee(id){
  const {error}=await db.from("profiles").update({status:"active"}).eq("id",id);if(error)throw error;
  await loadWorkspace();toast("Employee account approved.");
}
async function openProof(path){
  const {data,error}=await db.storage.from(CONFIG.STORAGE_BUCKET).createSignedUrl(path,60);
  if(error)throw error;window.open(data.signedUrl,"_blank","noopener,noreferrer");
}
async function refreshEmployeePicker(){
  const employees=state.employees.filter(e=>e.role==="employee"&&e.status==="active");
  $("#employee-picker").innerHTML=employees.length?employees.map(e=>`<label class="employee-option"><input class="employee-check" type="checkbox" value="${e.id}"><span>${escapeHtml(e.full_name)} <small class="muted">(${escapeHtml(e.email||"")})</small></span></label>`).join(""):`<p class="muted" style="font-size:11px;padding:8px">No active employees yet. Approve an account first.</p>`;
}
async function handleLogin(e){e.preventDefault();const b=$("button[type=submit]",e.currentTarget);setLoading(b,true);try{const fd=new FormData(e.currentTarget);const {data,error}=await db.auth.signInWithPassword({email:fd.get("email"),password:fd.get("password")});if(error)throw error;state.user=data.user;await loadWorkspace()}catch(err){fail(err)}finally{setLoading(b,false)}}
async function handleRegister(e){e.preventDefault();const b=$("button[type=submit]",e.currentTarget);setLoading(b,true);try{const fd=new FormData(e.currentTarget);const {data,error}=await db.auth.signUp({email:fd.get("email"),password:fd.get("password"),options:{data:{full_name:fd.get("full_name").trim()}}});if(error)throw error;if(data.session){state.user=data.user;await loadWorkspace()}else{toast("Registration received. Check your email if confirmation is enabled, then wait for admin approval.");switchAuth("login")}}catch(err){fail(err)}finally{setLoading(b,false)}}
async function init(){
  if(!db){showAuth();toast("Setup required: add your Supabase URL and key in assets/app.js.");return}
  $("#login-form").addEventListener("submit",handleLogin);$("#register-form").addEventListener("submit",handleRegister);
  db.auth.onAuthStateChange(async(_event,session)=>{if(session?.user){state.user=session.user;try{await loadWorkspace()}catch(e){fail(e)}}else{state.user=null;state.profile=null;showAuth()}});
  const {data:{session},error}=await db.auth.getSession();if(error)fail(error);if(session?.user){state.user=session.user;try{await loadWorkspace()}catch(e){fail(e)}}else showAuth();
}
document.addEventListener("click",async e=>{
  const auth=e.target.closest("[data-auth-tab]");if(auth)switchAuth(auth.dataset.authTab);
  const nav=e.target.closest("[data-view]");if(nav)navigate(nav.dataset.view);
  const go=e.target.closest("[data-go-view]");if(go)navigate(go.dataset.goView);
  const detail=e.target.closest("[data-task-detail]");if(detail)openTaskDetails(detail.dataset.taskDetail);
  const close=e.target.closest("[data-close-modal]");if(close)closeModal(close.dataset.closeModal);
  if(e.target.classList.contains("modal-backdrop"))e.target.classList.add("hidden");
  if(e.target.closest("#create-task-open")||e.target.closest("#create-task-open-2")){await refreshEmployeePicker();openModal("create-modal")}
  const submit=e.target.closest("#submit-proof");if(submit){try{setLoading(submit,true);await submitProof(submit.dataset.assignment)}catch(err){fail(err)}finally{setLoading(submit,false)}}
  const review=e.target.closest("[data-review]");if(review){try{await reviewSubmission(review.dataset.review,review.dataset.decision)}catch(err){fail(err)}}
  const approve=e.target.closest("[data-approve-user]");if(approve){try{await approveEmployee(approve.dataset.approveUser)}catch(err){fail(err)}}
  const proof=e.target.closest("[data-proof-file]");if(proof){e.preventDefault();try{await openProof(proof.dataset.proofFile)}catch(err){fail(err)}}
});
$("#create-task-form").addEventListener("submit",async e=>{e.preventDefault();const b=$("button[type=submit]",e.currentTarget);try{setLoading(b,true);await createTask(e.currentTarget)}catch(err){fail(err)}finally{setLoading(b,false)}});
$("#task-search").addEventListener("input",renderTasks);$("#status-filter").addEventListener("change",renderTasks);$("#priority-filter").addEventListener("change",renderTasks);
$("#signout-btn").addEventListener("click",async()=>{await db.auth.signOut()});$("#signout-pending").addEventListener("click",async()=>{await db.auth.signOut()});
$("#pending-refresh").addEventListener("click",async()=>{try{await loadWorkspace();if($("#pending-screen").classList.contains("hidden"))toast("Your account is active.")}catch(e){fail(e)}});
$("#mobile-menu").addEventListener("click",()=>$("#sidebar").classList.toggle("open"));
init();
