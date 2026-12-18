(() => {
  const LS = "dpdp-platform-v4";
  let saved = {};
  try {
    const raw = localStorage.getItem(LS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) saved = parsed;
      else console.error("[DPDP] Saved progress has an invalid shape; starting with fresh progress.");
    }
  } catch (error) {
    console.error("[DPDP] Could not restore saved progress; starting with fresh progress.", error);
  }
  const state = Object.assign({xp:0,theme:"dark",completed:{},quizScore:0,quizDone:false}, saved);
  const ROOM_CACHE = "dpdp-legal-room-cache-v1";
  const TASK_CACHE = "dpdp-task-bank-cache-v1";
  const CASE_CACHE = "dpdp-case-studies-cache-v1";

  let view = "home";
  let pathId = null;
  let moduleId = null;
  let roomId = null;
  let roomOpenSections = new Set(["overview"]);
  let quizIndex = 0;
  let quizSelected = null;
  let quizFeedback = null;
  let quizTasks = [];
  let activeTaskId = null;

  const appEl = document.getElementById("app");
  const streakEl = document.getElementById("streakCount");

  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({
    "&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#039;"
  }[c]));

  const save = () => {
    const today = new Date().toISOString().slice(0,10);
    if (state.lastActiveDate !== today) {
      const prev = state.lastActiveDate ? new Date(state.lastActiveDate) : null;
      const diff = prev ? Math.round((new Date(today) - prev) / 86400000) : 0;
      state.streak = diff === 1 ? Number(state.streak || 0) + 1 : 1;
      state.lastActiveDate = today;
    }
    try {
      localStorage.setItem(LS, JSON.stringify(state));
    } catch (error) {
      console.error("[DPDP] Could not persist learner progress; changes remain in memory for this page.", error);
      toastMsg("Progress could not be saved in this browser.");
    }
    document.documentElement.dataset.theme = state.theme;
    if (streakEl) streakEl.textContent = "";
  };

  const path = () => DPDP_CURRICULUM.find(p => p.id === pathId);
  const mod = () => path()?.modules?.find(m => m.id === moduleId);
  const room = () => mod()?.rooms?.find(r => r.id === roomId) || path()?.modules?.flatMap(m => m.rooms || []).find(r => r.id === roomId);
  let legalStatusByRoom = {};
  const draftBadge = id => legalStatusByRoom[id] === "VERIFIED_WORD_FOR_WORD" ? "" : '<span class="badge amber">Draft, under verification</span>';

  const allRooms = () => DPDP_CURRICULUM.flatMap(p => (p.modules || []).flatMap(m => m.rooms || []));

  function syncBrowserUrl(replace = false) {
    const params = new URLSearchParams();
    if (view === "paths") params.set("view", "paths");
    else if (view === "path" && pathId) { params.set("path", pathId); }
    else if (view === "module" && pathId && moduleId) { params.set("path", pathId); params.set("module", moduleId); }
    else if (view === "room" && roomId) { params.set("room", roomId); }
    else if (view === "quiz" ) params.set("view", "quiz");
    else if (view === "quizRun" && roomId) { params.set("room", roomId); params.set("quiz", "1"); }
    else if (view === "sources") params.set("view", "sources");
    else if (view === "progress") params.set("view", "progress");
    else if (view === "profile") params.set("view", "profile");
    else if (view === "cases") params.set("view", "cases");
    const next = params.toString() ? (window.location.pathname + "?" + params.toString()) : window.location.pathname;
    const method = replace ? "replaceState" : "pushState";
    if (window.history && window.location.href !== new URL(next, window.location.href).href) {
      window.history[method]({view, pathId, moduleId, roomId}, "", next);
    }
  }

  function restoreFromUrl() {
    const params = new URLSearchParams(window.location.search);
    const urlRoom = params.get("room");
    const urlPath = params.get("path");
    const urlModule = params.get("module");
    const urlView = params.get("view");
    view = "home";
    pathId = null;
    moduleId = null;
    roomId = null;
    roomOpenSections = new Set(["overview"]);
    if (urlRoom) {
      for (const p of DPDP_CURRICULUM) {
        const m = (p.modules || []).find(x => (x.rooms || []).some(r => r.id === urlRoom));
        if (m) { pathId = p.id; moduleId = m.id; roomId = urlRoom; view = "room"; return; }
      }
    }
    if (urlPath) {
      const p = DPDP_CURRICULUM.find(x => x.id === urlPath);
      if (p) {
        pathId = p.id;
        if (urlModule) {
          const m = p.modules?.find(x => x.id === urlModule);
          if (m) { moduleId = m.id; view = "module"; return; }
        }
        view = "path"; return;
      }
    }
    if (["paths","quiz","sources","progress","profile","cases"].includes(urlView)) view = urlView;
  }

  function navigate(nextView, ids = {}, replace = false) {
    if ("roomId" in ids && ids.roomId !== roomId) roomOpenSections = new Set(["overview"]);
    view = nextView;
    if ("pathId" in ids) pathId = ids.pathId;
    if ("moduleId" in ids) moduleId = ids.moduleId;
    if ("roomId" in ids) roomId = ids.roomId;
    syncBrowserUrl(replace);
    render();
  }

  const completedRooms = () => Object.keys(state.completed).length;
  // Paths, modules and rooms are always accessible. Login only persists progress.
  const pathUnlocked = () => true;
  const roomIndexInPath = (p, roomId) => (p?.modules || []).flatMap(m => m.rooms || []).findIndex(r => r.id === roomId);
  const roomUnlocked = () => true;

  const sourceUrl = item => String(item?.source || "").includes("Rules")
    ? DPDP_SOURCE.rules
    : DPDP_SOURCE.act;

  const sourceLink = (title, url) =>
    '<a target="_blank" rel="noopener" href="' + url + '">' + esc(title) + '</a>';

  function topActions() {
    return '<div class="hero-actions">' +
      '<button class="btn primary" data-action="paths">Explore Learning</button>' +
      '<button class="btn ghost" data-action="quiz">Quiz</button>' +
      '<button class="btn ghost" data-action="sources">Official Sources</button>' +
      '</div>';
  }

  function badges() {
    const n = completedRooms();
    return [n >= 1 ? "First Room" : null, n >= 5 ? "Five Rooms" : null, state.xp >= 100 ? "100 XP" : null, n >= 10 ? "Path Runner" : null].filter(Boolean);
  }

  function home() {
    const current = DPDP_CURRICULUM.find(p => (p.modules||[]).flatMap(m=>m.rooms||[]).some(r=>!state.completed[r.id]));
    const earned = badges();
    const total = allRooms().length;
    const done = completedRooms();
    const percent = Math.round(done / Math.max(total, 1) * 100);
    const workbenches = [
      ["breach", "01", "Breach liability", "Assess statutory exposure and potential penalties."],
      ["forensics", "02", "Digital forensics", "Inspect logs and artifacts in the DFIR workbench."],
      ["storeshield", "03", "App compliance", "Review an app against privacy and security requirements."],
      ["policy-generator", "04", "Privacy notices", "Draft a structured privacy policy with LexConsent."],
      ["assetpulse", "05", "Asset monitoring", "Explore the AssetPulse monitoring dashboard."]
    ];
    const currentRooms = current ? (current.modules||[]).flatMap(m=>m.rooms||[]) : [];
    const currentDone = currentRooms.filter(r=>state.completed[r.id]).length;
    appEl.innerHTML =
      '<section class="dashboard-head"><div><div class="eyebrow">Learning workspace / Overview</div><h1>Make privacy<br>part of your practice.</h1><p>Understand India’s data protection framework, practice real-world scenarios and apply your knowledge in security workbenches.</p><div class="dash-actions"><button class="btn primary" data-action="' + (current ? "continue" : "paths") + '">' + (current ? "Resume learning" : "Explore paths") + ' <span aria-hidden="true">→</span></button><button class="btn ghost" data-action="quiz">Practice a challenge</button></div></div><div class="academy-overview"><div class="academy-overview-top"><span>Your learning progress</span><span class="kicker">ROOMS</span></div><strong>' + done + '<small> / ' + total + '</small></strong><div class="progress-track" role="progressbar" aria-label="Rooms completed" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + percent + '"><div class="progress-fill" style="width:' + percent + '%"></div></div><div class="academy-overview-bottom"><span>' + percent + '% completed</span><button class="text-action" data-action="progress">View progress →</button></div></div></section>' +
      '<section class="metric-grid dashboard-metrics" aria-label="Learning statistics"><div class="metric"><span>Experience points</span><b>' + esc(state.xp) + '</b></div><div class="metric"><span>Rooms completed</span><b>' + done + '</b></div><div class="metric"><span>Day streak</span><b>' + esc(state.streak || 0) + '</b></div><div class="metric"><span>Badges earned</span><b>' + earned.length + '</b></div></section>' +
      '<section class="dashboard-grid"><div><div class="section-head"><div><h2>Continue learning</h2><p>Pick up where you left off.</p></div><button class="text-action" data-action="paths">All paths →</button></div>' +
      (current ? '<button class="path-card current-path" data-path="' + esc(current.id) + '"><div class="card-top"><span class="badge cyan">' + esc(current.level) + '</span><span class="kicker">' + currentDone + ' / ' + currentRooms.length + ' rooms</span></div><h3>' + esc(current.name) + '</h3><p>' + esc(current.description) + '</p><div class="progress-track"><div class="progress-fill" style="width:' + Math.round(currentDone/Math.max(currentRooms.length,1)*100) + '%"></div></div><div class="path-meta"><span>Official-source curriculum</span><span>Open path →</span></div></button>' : '<div class="panel"><div class="notice">You have completed the available rooms.</div></div>') +
      '</div><aside><div class="section-head"><div><h2>Achievements</h2><p>Your milestones in this browser.</p></div></div><div class="badge-stack">' +
      (earned.length ? earned.map(x=>'<span class="achievement"><b>0x8A</b>'+esc(x)+'</span>').join("") : '<div class="panel muted">Complete a room to earn your first badge.</div>') +
      '</div><button class="panel optin-card" data-action="leaderboard"><b>Explore leaderboard →</b><span>Public ranking is opt-in.</span></button></aside></section>' +
      '<section class="academy-workbenches"><div class="section-head"><div><h2>Security workbenches</h2><p>Put privacy and defensive security concepts into practice.</p></div><a class="text-action" href="app/">Open Cyber Lab →</a></div><div class="workbench-list">' + workbenches.map(([id,n,title,description])=>'<a class="workbench-row" href="app/?view='+id+'"><span class="workbench-number">'+n+'</span><span><strong>'+esc(title)+'</strong><small>'+esc(description)+'</small></span><span class="workbench-arrow" aria-hidden="true">↗</span></a>').join("") + '</div></section>';
  }

  function paths() {
    appEl.innerHTML =
      '<div class="section-head"><div><h2>Learning Paths</h2><p>Three paths. Pick one and enter its modules.</p></div><button class="btn ghost" data-action="home">Home</button></div>' +
      '<div class="grid path-grid">' +
        DPDP_CURRICULUM.map((p, i) =>
          '<button class="path-card ' + (pathUnlocked(i) ? "" : "locked") + '" data-path="' + p.id + '" data-locked="' + (!pathUnlocked(i)) + '">' +
            '<div class="card-top"><span class="badge violet">' + esc(p.level) + '</span><span class="badge">' + esc(p.tag) + '</span></div>' +
            '<h3>' + esc(p.name) + '</h3>' +
            '<p>' + esc(p.description) + '</p>' +
            '<div class="path-meta"><span>Enter path</span><span>Modules inside</span></div>' +
          '</button>'
        ).join("") +
      '</div>';
  }

  function pathView() {
    const p = path();
    if (!p) { view = "paths"; return render(); }
    const rooms = (p.modules || []).flatMap(m => m.rooms || []);
    const done = rooms.filter(r=>state.completed[r.id]).length;
    appEl.innerHTML =
      '<div class="section-head"><div><span class="badge cyan">' + esc(p.level) + ' · ' + esc(p.tag) + '</span><h2 style="margin-top:12px">' + esc(p.name) + '</h2><p>' + esc(p.description) + '</p></div><button class="btn ghost" data-action="paths">All paths</button></div>' +
      '<div class="progress-strip"><div><div class="kicker">Path progress</div><div style="margin:8px 0">All rooms are open. Complete rooms to track progress.</div><div class="progress-track"><div class="progress-fill" style="width:' + Math.round(done/Math.max(rooms.length,1)*100) + '%"></div></div></div><div><b>' + done + '</b><div class="kicker">completed</div></div></div>' +
      '<div class="grid room-grid" style="margin-top:16px">' +
      rooms.map((r,i)=>{const unlocked=roomUnlocked(p,i);return '<button class="room-card ' + (state.completed[r.id]?'complete ':'') + (!unlocked?'locked':'') + '" data-room="' + r.id + '"><div class="card-top"><span class="badge">' + String(i+1).padStart(2,'0') + '</span><span class="badge">' + (state.completed[r.id]?'Completed':unlocked?'Room':'Locked') + '</span></div><h3>' + esc(r.title) + '</h3><p>' + esc(r.sections) + '</p><div class="room-meta"><span>' + esc(r.difficulty) + ' · ' + esc(r.estimated_minutes) + ' min</span><span>' + (unlocked?'Open room':'Open room') + '</span></div></button>';}).join('') +
      '</div>';
  }

  function moduleView() {
    const p = path();
    const m = mod();
    if (!p || !m) { view = "path"; return render(); }

    appEl.innerHTML =
      '<div class="section-head">' +
        '<div><div class="kicker">' + esc(p.name) + ' / Module</div>' +
        '<h2 style="margin-top:8px">' + esc(m.name) + '</h2>' +
        '<p>' + esc(m.description) + '</p></div>' +
        '<button class="btn ghost" data-action="path">Back to path</button>' +
      '</div>' +
      '<div class="panel path-intro"><div class="notice">Room-based learning. Open a room, study the objective, then mark it learned when you are done.</div></div>' +
      '<div class="grid room-grid" style="margin-top:16px">' +
        m.rooms.map((r, i) => {
          const unlocked = roomUnlocked(p, roomIndexInPath(p, r.id));
          return '<button class="room-card ' + (state.completed[r.id] ? "complete" : "") + (unlocked ? "" : " locked") + '" data-room="' + r.id + '" data-locked="' + (!unlocked) + '">' +
            '<div class="card-top"><span class="badge">' + String(i + 1).padStart(2,"0") + '</span><span class="badge">' + (state.completed[r.id] ? "Completed" : unlocked ? "Room" : "Locked") + '</span>' + draftBadge(r.id) + '</div>' +
            '<h3>' + esc(r.title) + '</h3><p>' + esc(r.sections) + '</p>' +
            '<div class="room-meta"><span>' + esc(r.sourceIds.join(" + ")) + '</span><span>' + (unlocked ? "Open room" : "Open room") + '</span></div></button>';
        }).join("") +
      '</div>';
  }


  function rqArrayEqual(a,b){ return Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((v,i)=>v===b[i]); }
  function rqSorted(a){ return [...a].sort((x,y)=>x-y); }
  function rqGrade(q,raw){
    const expected=q.answer!==undefined?q.answer:q.correct_answer;
    if(raw===undefined||raw===null) return false;
    if(q.type==="multi-select") return Array.isArray(raw)&&Array.isArray(expected)&&rqArrayEqual(rqSorted(raw),rqSorted(expected));
    if(q.type==="order"||q.type==="match") return Array.isArray(raw)&&Array.isArray(expected)&&rqArrayEqual(raw,expected);
    return raw===expected;
  }
  function rqWrongReasons(q,raw,correct){
    if(correct) return "";
    if(q.type==="multi-select"&&Array.isArray(q.options)){
      const chosen=new Set(Array.isArray(raw)?raw:[]), expected=new Set(Array.isArray(q.answer)?q.answer:[]);
      return q.options.map((opt,i)=>expected.has(i)?(chosen.has(i)?"":"Missing correct option: "+opt):(chosen.has(i)?(q.why_wrong?.[i]||"This option should not be selected."): "")).filter(Boolean).join(" ");
    }
    return Array.isArray(q.why_wrong)?q.why_wrong.filter(Boolean).join(" "):"Review the cited provision and exact answer shape.";
  }
  function rqQuestionControl(q,selected){
    if(q.type==="multi-select"){
      const chosen=new Set(Array.isArray(selected)?selected:[]);
      return '<div class="challenge-options">'+(q.options||[]).map((o,i)=>'<label class="option '+(chosen.has(i)?"selected":"")+'"><input type="checkbox" data-rq-multi="'+i+'" '+(chosen.has(i)?"checked":"")+'><span>'+esc(o)+'</span></label>').join("")+'</div><p class="muted">Select all that apply. Scoring: all-correct-or-none.</p>';
    }
    if(q.type==="order"){
      const value=Array.isArray(selected)?selected:Array.from({length:(q.options||[]).length},()=>null);
      return '<div class="rq-order">'+value.map((v,pos)=>'<label class="rq-order-row"><b>'+(pos+1)+'.</b><select data-rq-order="'+pos+'"><option value="">Choose…</option>'+q.options.map((o,i)=>'<option value="'+i+'" '+(Number(v)===i?'selected':'')+'>'+esc(o)+'</option>').join('')+'</select></label>').join('')+'</div><p class="muted">Use every option exactly once. Grading is exact-order.</p>';
    }
    if(q.type==="match"){
      const value=Array.isArray(selected)?selected:[];
      return '<div class="rq-match">'+q.pairs.map((pair,i)=>'<label class="rq-match-row"><b>'+esc(pair.left)+'</b><select data-rq-match="'+i+'"><option value="">Choose…</option>'+pair.right_options.map((o,j)=>'<option value="'+j+'" '+(Number(value[i])===j?'selected':'')+'>'+esc(o)+'</option>').join('')+'</select></label>').join('')+'</div><p class="muted">Every mapping must match exactly.</p>';
    }
    return '<div class="challenge-options">'+(q.options||[]).map((o,i)=>'<button type="button" class="option '+(Number(selected)===i?"selected":"")+'" data-rq-option="'+i+'">'+esc(o)+'</button>').join("")+'</div>';
  }
  let roomRegistryRequest;

  async function fetchJson(url, label){
    const response=await fetch(url,{cache:"no-store",headers:{Accept:"application/json"}});
    const contentType=response.headers.get("content-type")||"";
    if(!response.ok) throw new Error(label+" HTTP "+response.status);
    if(!contentType.toLowerCase().includes("json")){
      throw new Error(label+" returned non-JSON content ("+(contentType||"unknown content-type")+")");
    }
    try{
      return await response.json();
    }catch(error){
      console.error("[DPDP] JSON parse failed:", label, error);
      throw new Error(label+" returned invalid JSON");
    }
  }

  function cacheContent(key,value){
    try{
      localStorage.setItem(key,JSON.stringify(value));
    }catch(error){
      console.error("[DPDP] Could not cache content in this browser:",key,error);
    }
  }

  function readCachedContent(key,label,validate){
    let raw;
    try{
      raw=localStorage.getItem(key);
    }catch(error){
      console.error("[DPDP] Could not read cached content:",key,error);
      return null;
    }
    if(!raw) return null;
    try{
      return validate(JSON.parse(raw),label);
    }catch(error){
      console.error("[DPDP] Cached content failed validation:",label,error);
      return null;
    }
  }

  async function loadRoomRegistry(){
    if(roomRegistryRequest) return roomRegistryRequest;
    roomRegistryRequest=(async()=>{
      const validateRegistry=(raw,label)=>{
        const rooms=Array.isArray(raw)?raw:raw?.rooms;
        if(!Array.isArray(rooms)||!rooms.length) throw new Error(label+" must contain a non-empty rooms array.");
        if(rooms.length!==67) throw new Error(label+" must contain all 67 legal rooms; found "+rooms.length+".");
        const invalid=rooms.filter(room=>!room||typeof room.id!=="string"||!room.id||typeof room.title!=="string");
        if(invalid.length) throw new Error(label+" contains "+invalid.length+" room entries without valid IDs and titles.");
        const ids=new Set();
        for(const room of rooms){
          if(ids.has(room.id)) throw new Error(label+" contains duplicate room ID "+room.id+".");
          ids.add(room.id);
          const questions=(room.tasks||[]).flatMap(group=>Array.isArray(group?.questions)?group.questions:[]);
          if(!questions.length) throw new Error(label+" room "+room.id+" has no assessment questions.");
          if(questions.some(question=>!question||typeof question.id!=="string"||typeof question.prompt!=="string"||
            !Array.isArray(question.options)||question.options.length<2||
            !(question.type==="multi-select"
              ? Array.isArray(question.correct_answer)&&question.correct_answer.length>0&&question.correct_answer.every(index=>Number.isInteger(index)&&index>=0&&index<question.options.length)
              : Number.isInteger(question.correct_answer)&&question.correct_answer>=0&&question.correct_answer<question.options.length)||
            typeof question.explanation!=="string"||!question.citation?.reference)){
            throw new Error(label+" room "+room.id+" contains an invalid assessment question.");
          }
        }
        return {...(Array.isArray(raw)?{}:raw),rooms};
      };
      const validateTasks=(raw,label)=>{
        if(!Array.isArray(raw?.tasks)||!raw.tasks.length) throw new Error(label+" must contain a non-empty tasks array.");
        const ids=new Set();
        for(const task of raw.tasks){
          if(!task||typeof task.id!=="string"||!task.id||typeof task.prompt!=="string"||
            !Array.isArray(task.options)||task.options.length<2||
            !(task.type==="multi-select"
              ? Array.isArray(task.correct_answer)&&task.correct_answer.length>0&&task.correct_answer.every(index=>Number.isInteger(index)&&index>=0&&index<task.options.length)
              : Number.isInteger(task.correct_answer)&&task.correct_answer>=0&&task.correct_answer<task.options.length)||
            typeof task.explanation!=="string"){
            throw new Error(label+" contains an invalid task or answer.");
          }
          if(ids.has(task.id)) throw new Error(label+" contains duplicate task ID "+task.id+".");
          ids.add(task.id);
        }
        return raw;
      };
      const contentFiles=window.DPDP_ROOM_CONTENT_FILES||{
        registry:new URL("content/legal-room-content.json",document.baseURI).pathname,
        tasks:new URL("content/tasks.json",document.baseURI).pathname
      };
      const [legalResult,tasksResult]=await Promise.allSettled([
        fetchJson(contentFiles.registry,"content/legal-room-content.json"),
        fetchJson(contentFiles.tasks,"content/tasks.json")
      ]);
      if(tasksResult.status==="rejected") console.error("[DPDP] Could not fetch content/tasks.json; checking validated local cache.",tasksResult.reason);
      if(legalResult.status==="rejected") console.error("[DPDP] Could not fetch content/legal-room-content.json; checking validated local cache.",legalResult.reason);

      let taskBank=null;
      if(tasksResult.status==="fulfilled"){
        try{
          taskBank=validateTasks(tasksResult.value,"tasks.json");
          cacheContent(TASK_CACHE,taskBank);
        }catch(error){
          console.error("[DPDP] tasks.json schema error:",error);
        }
      }
      if(!taskBank) taskBank=readCachedContent(TASK_CACHE,"cached tasks.json",validateTasks);
      const taskEntries=taskBank?.tasks||[];
      if(!taskEntries.length) console.error("[DPDP] No valid task bank is available; using validated questions embedded in the room registry.");

      let registry=null;
      if(legalResult.status==="fulfilled"){
        try{
          registry=validateRegistry(legalResult.value,"legal-room-content.json");
          cacheContent(ROOM_CACHE,registry);
        }catch(error){
          console.error("[DPDP] legal-room-content.json schema error:",error);
        }
      }
      if(!registry) registry=readCachedContent(ROOM_CACHE,"cached legal-room-content.json",validateRegistry);
      if(!registry){
        console.warn("[DPDP] No valid fetched or cached room registry is available; building an in-memory emergency registry.");
        if(typeof window.DPDP_BUILD_ROOM_FALLBACK!=="function") throw new Error("No valid room content or in-memory fallback is available.");
        registry=validateRegistry(window.DPDP_BUILD_ROOM_FALLBACK(),"in-memory room fallback");
      }
      const roomIds=registry.rooms.map(room=>room.id);
      const questionsByRoom=new Map();
      for(const task of taskEntries){
        const roomId=roomIds.filter(id=>task.id.startsWith(id+"-t")).sort((a,b)=>b.length-a.length)[0];
        if(!roomId) continue;
        if(!questionsByRoom.has(roomId)) questionsByRoom.set(roomId,[]);
        questionsByRoom.get(roomId).push(task);
      }

      registry.rooms=registry.rooms.map(room=>{
        const catalog=new Map((questionsByRoom.get(room.id)||[]).map(task=>[task.id,task]));
        const taskGroups=Array.isArray(room.tasks)?room.tasks:[];
        const embeddedIds=new Set();
        const normalizedGroups=taskGroups.map(group=>{
          const questions=Array.isArray(group?.questions)?group.questions:[];
          const normalized=questions.map(question=>{
            if(!question||typeof question.id!=="string") return question;
            embeddedIds.add(question.id);
            const catalogQuestion=catalog.get(question.id)||{};
            const merged={...catalogQuestion,...question};
            merged.type=merged.type==="order-the-steps"?"order":merged.type;
            merged.answer=merged.answer??merged.correct_answer??catalogQuestion.correct_answer;
            merged.correct_answer=merged.correct_answer??merged.answer;
            merged.section_reference=merged.section_reference||merged.citation?.reference||catalogQuestion.citation?.reference||"";
            merged.why=merged.why||merged.explanation||catalogQuestion.explanation||"";
            return merged;
          });
          return {...group,questions:normalized};
        });
        const additional=(questionsByRoom.get(room.id)||[]).filter(task=>!embeddedIds.has(task.id)).map(task=>({
          ...task,
          type:task.type==="order-the-steps"?"order":task.type,
          answer:task.correct_answer,
          section_reference:task.citation?.reference||"",
          why:task.explanation||""
        }));
        if(additional.length){
          if(normalizedGroups.length) normalizedGroups[0].questions.push(...additional);
          else normalizedGroups.push({id:room.id+"-tasks",title:"Practical Tasks",questions:additional});
        }
        return {...room,tasks:normalizedGroups};
      });

      legalStatusByRoom=Object.fromEntries(registry.rooms.map(room=>[room.id,room.official_text_status||"UNVERIFIED"]));
      window.__roomRegistry=registry;
      window.__quizDataSource=contentFiles.registry;
      console.info("[DPDP] Loaded legal room registry:",registry.rooms.length,"rooms;",taskEntries.length,"task catalog entries.");
      return registry;
    })().catch(error=>{roomRegistryRequest=null;throw error;});
    return roomRegistryRequest;
  }

  function roomQuizMeta(legal){
    state.roomQuiz||(state.roomQuiz={});
    state.roomQuiz[legal.id]||(state.roomQuiz[legal.id]={answers:{},results:{},feedback:{},bestScore:0});
    return {rs:state.roomQuiz[legal.id],questions:(legal.tasks||[]).flatMap(t=>t.questions||[])};
  }

  function roomInlineTaskHtml(q,index,rs){
    const selected=rs.answers?.[String(index)];
    const result=rs.results?.[String(index)];
    const feedback=rs.feedback?.[String(index)];
    const options=q.type==="multi-select"
      ? (q.options||[]).map((o,i)=>'<label class="option '+((Array.isArray(selected)&&selected.includes(i))?"selected":"")+'" data-room-multi="'+index+'" data-room-value="'+i+'"><input type="checkbox" '+((Array.isArray(selected)&&selected.includes(i))?"checked":"")+'><span>'+esc(o)+'</span></label>').join("")
      : (q.options||[]).map((o,i)=>'<button type="button" class="option '+(Number(selected)===i?"selected":"")+'" data-room-option="'+index+'" data-room-value="'+i+'">'+esc(o)+'</button>').join("");
    const hint=(q.hints||[]).map((h,i)=>'<li><b>Hint '+(i+1)+':</b> '+esc(h.text||h)+'</li>').join("");
    const resultHtml=feedback?'<div class="explain '+(result?"":"wrong")+'"><b>'+(result?"Correct":"Review")+'</b><br>'+esc(feedback.explanation||"Review the cited provision.")+(feedback.wrongReasons?'<br>'+esc(feedback.wrongReasons):"")+'</div>':"";
    return '<article class="panel room-task-card">'+
      '<div class="card-top"><span class="badge">'+String(index+1).padStart(2,"0")+'</span><span class="badge">'+esc(q.type||"task")+'</span></div>'+
      '<h3>'+esc(q.prompt)+'</h3>'+
      '<div class="challenge-options">'+options+'</div>'+
      (hint?'<details class="task-details"><summary>Need a hint?</summary><ul class="task-copy">'+hint+'</ul></details>':"")+
      '<div class="hero-actions"><button type="button" class="btn primary" data-room-submit="'+index+'">Submit answer</button></div>'+
      resultHtml+
      '<p class="muted">Source: '+esc(q.citation?.reference||"See cited room provision")+'</p>'+
      '</article>';
  }

  function richTextHtml(value){
    return String(value||"").split(/\n\s*\n/).map(block=>{
      const safe=esc(block).replace(/^### (.+)$/gm,"<h4>$1</h4>").replace(/^## (.+)$/gm,"<h3>$1</h3>").replace(/^# (.+)$/gm,"<h2>$1</h2>");
      return "<div class=\"rich-paragraph\">"+safe.replace(/\n/g,"<br>")+"</div>";
    }).join("");
  }

  function roomContentHtml(legal){
    const status=legal.official_text_status==="VERIFIED_WORD_FOR_WORD"?"VERIFIED WORD-FOR-WORD":
      legal.official_text_status==="GAZETTE_REFERENCE_SUMMARIES"?"Gazette-source summary · not verbatim":"Draft, under verification";
    const {rs}=roomQuizMeta(legal);
    const questions=(legal.tasks||[]).flatMap(t=>t.questions||[]);
    const catalog=window.__roomRegistry?.legal_reference_catalog||{};
    const walkthrough=(legal.walkthrough||[]).map((s,i)=>'<article class="panel"><div class="card-top"><span class="badge">'+String(i+1).padStart(2,"0")+'</span></div><h3>'+esc(s.title)+'</h3><p>'+esc(s.body)+'</p></article>').join("");
    const caseStudy=legal.case_study||{};
    const facts=(caseStudy.facts||[]).map(x=>'<li>'+esc(x)+'</li>').join("");
    const steps=(caseStudy.investigation_steps||[]).map(x=>'<li>'+esc(x)+'</li>').join("");
    const cheat=(legal.cheat_sheet||[]).map(x=>'<li>'+esc(x)+'</li>').join("");
    const penalty=legal.penalty_context||{};
    const theory=richTextHtml(legal.statutory_theory||"");
    const context=richTextHtml(legal.industry_context||"");
    const architecture=(legal.compliance_architecture||[]).map(x=>"<li>"+esc(x)+"</li>").join("");
    const checklist=(legal.implementation_guidelines||[]).map(x=>"<li>"+esc(x)+"</li>").join("");
    const exercises=(legal.practice_exercises||[]).map(x=>'<article class="mini-question"><b>'+esc(x.id||"Exercise")+'</b><p>'+esc(x.prompt||"")+'</p><small>Evidence: '+esc(x.expected_evidence||"")+'</small></article>').join("");
    const provisions=(legal.act_section_ids||[]).map(id=>(catalog.act||[]).find(item=>item.id===id)).filter(Boolean);
    const ruleRefs=(legal.rule_ids||[]).map(id=>(catalog.rules||[]).find(item=>item.id===id)).filter(Boolean);
    const provisionRows=provisions.map(item=>'<article class="mini-question"><b>'+esc(item.title)+'</b><p>'+esc(item.summary)+'</p></article>').join("");
    const ruleRows=ruleRefs.map(item=>'<article class="mini-question"><b>'+esc(item.title)+'</b><p>'+esc(item.summary)+'</p></article>').join("");
    const rights=(legal.data_principal_workflow||catalog.data_principal_workflow||[]).map(item=>'<article class="mini-question"><b>'+esc(item.right)+' · '+esc(item.provision)+'</b><p>'+esc(item.action)+'</p></article>').join("");
    const safeguards=(legal.operational_safeguards?.measures||catalog.rule_6_safeguards||[]).map(item=>'<article class="mini-question"><b>'+esc(item.id)+' · '+esc(item.requirement)+'</b><p><b>Implementation example:</b> '+esc(item.implementation)+'</p></article>').join("");
    const guidance=(legal.operational_safeguards?.additional_guidance||[]).map(item=>'<li>'+esc(item)+'</li>').join("");
    const penalties=(legal.penalty_matrix||catalog.act_penalty_schedule||[]).map(item=>'<tr><td>'+esc(item.reference)+'</td><td>'+esc(item.contravention)+'</td><td>'+esc(item.maximum_amount||("Up to ₹"+item.maximum_inr_crore+" crore"))+'</td></tr>').join("");
    const progress=Object.values(rs.results||{});
    const completed=progress.length;
    const correct=progress.filter(Boolean).length;
    const overview='<section class="panel theory-panel"><div class="section-head"><div><span class="badge cyan">LEGAL BASIS</span><h2>Statutory provisions and room context</h2></div></div><div class="rich-content">'+theory+'</div><p><b>Exact room anchors:</b> '+esc((legal.sections_covered||[]).join(", "))+'</p><p>'+esc(legal.statutory_reference_note||"Consult the complete notified text and commencement status.")+'</p>'+provisionRows+ruleRows+'</section>';
    const scenarioPanel='<section class="panel theory-panel"><h2>Applied scenario</h2><h3>'+esc(caseStudy.title||"Room scenario")+'</h3><p>'+esc(caseStudy.scenario||"")+'</p><h3>Facts</h3><ul>'+facts+'</ul><h3>Investigation</h3><ol>'+steps+'</ol><p><b>Expected outcome:</b> '+esc(caseStudy.expected_outcome||"")+'</p><h3>Walkthrough</h3><div class="grid">'+walkthrough+'</div><p><b>Summary:</b> '+esc(legal.summary||"")+'</p><ul>'+cheat+'</ul><details class="task-details"><summary>Penalty and enforcement matrix</summary><div class="table-wrap"><table class="score-table"><thead><tr><th>Provision</th><th>Contravention</th><th>Maximum</th></tr></thead><tbody>'+penalties+'</tbody></table></div><p>'+esc(legal.penalty_accuracy_note||catalog.enforcement_note||penalty.guidance||"Statutory maxima are not automatic penalties.")+'</p></details></section>';
    const rightsPanel='<section class="panel theory-panel"><h2>Data Principal rights and escalation</h2><p>Use the applicable right and grievance workflow; check commencement and any lawful retention duties.</p>'+rights+'</section>';
    const safeguardsPanel='<section class="panel theory-panel"><div class="section-head"><div><span class="badge violet">RULE 6 · SECURITY</span><h2>Technical and organisational safeguards</h2><p>'+esc(legal.operational_safeguards?.status||catalog.commencement?.rules_effective_after_eighteen_months||"Check Rule 1 commencement.")+'</p></div></div><p>'+esc(legal.operational_safeguards?.legal_anchor||"Rule 6, DPDP Rules, 2025")+'</p>'+safeguards+'<h3>Implementation guidance (not verbatim statutory text)</h3><ul class="implementation-list">'+guidance+'</ul><div class="rich-content">'+context+'</div><ul>'+architecture+checklist+'</ul></section>';
    const tasksPanel='<section class="panel theory-panel"><div class="section-head"><div><span class="badge amber">ASSESSMENT</span><h2>Interactive tasks and assessment</h2><p>'+questions.length+' room-specific questions · '+completed+' attempted · '+correct+' correct</p></div></div><div class="score-card"><b>Room score: '+(completed?Math.round(correct/completed*100):0)+'%</b><span>Best score: '+Number(rs.bestScore||0)+'%</span></div>'+exercises+'<div class="grid room-task-grid">'+questions.map((q,i)=>roomInlineTaskHtml(q,i,rs)).join("")+'</div><details class="task-details"><summary>Final challenge</summary><div class="task-copy"><p>'+esc(legal.final_challenge?.scenario||"")+'</p><code>'+esc(legal.final_challenge?.flag||"")+'</code></div></details></section>';
    const assessmentComplete=questions.length>0&&correct===questions.length;
    const sections=[
      ["overview","Overview & Legal Basis",overview,"Study",false],
      ["scenario","Applied Scenario & Walkthrough",scenarioPanel,"Study",false],
      ["rights","Data Principal Rights & Escalation",rightsPanel,"Study",false],
      ["safeguards","Technical & Organizational Safeguards",safeguardsPanel,"Study",false],
      ["tasks","Interactive Tasks & Assessment",tasksPanel,correct+" / "+questions.length+" correct",assessmentComplete]
    ];
    const accordion=sections.map(([id,label,body,status,done],index)=>{
      const open=roomOpenSections.has(id);
      return '<section class="room-accordion-item'+(open?' is-open':'')+(done?' is-complete':'')+'">'+
        '<h2 class="room-accordion-heading"><button type="button" class="room-accordion-trigger" id="room-task-trigger-'+id+'" data-room-section="'+id+'" aria-controls="room-task-body-'+id+'" aria-expanded="'+open+'">'+
        '<span class="room-accordion-number">Task '+(index+1)+'</span>'+
        '<span class="room-accordion-indicator" aria-hidden="true">'+(done?'&#10003;':'')+'</span>'+
        '<span class="room-accordion-title">'+esc(label)+'</span>'+
        '<span class="room-accordion-status">'+esc(status)+'</span>'+
        '<svg class="room-accordion-chevron" aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8"><path d="m5 7.5 5 5 5-5" stroke-linecap="round" stroke-linejoin="round"/></svg></button></h2>'+
        '<div class="room-accordion-body" id="room-task-body-'+id+'" role="region" aria-labelledby="room-task-trigger-'+id+'"'+(open?'':' hidden')+'>'+body+'</div></section>';
    }).join("");
    return '<div class="room-heading"><div><div class="kicker">ROOM</div><h1>'+esc(legal.title)+'</h1><div class="room-stats"><span>'+esc(legal.difficulty)+'</span><span>'+esc(legal.estimated_minutes)+' min</span><span>'+status+'</span></div></div><div class="hero-actions"><button class="btn ghost" data-action="module">Back</button><button class="btn primary" data-action="room-quiz">Take Full Quiz</button></div></div>'+
      '<div class="panel room-objectives"><div class="kicker">LEARNING OBJECTIVES</div><ul>'+((legal.learning_objectives||[]).map(x=>'<li>'+esc(x)+'</li>').join(""))+'</ul><p><b>Sources:</b> '+esc((legal.source_ids||[]).join(", "))+'</p></div>'+
      '<div class="room-layout"><div id="room-panel" class="room-tab-panel room-accordion" tabindex="-1">'+accordion+'</div><aside class="challenge-panel"><div class="score-card"><b>Room progress</b><span>'+completed+' / '+questions.length+' attempted · '+correct+' correct</span></div><button class="btn primary" data-action="room-quiz">Start full room quiz</button><button class="btn ghost" data-action="module">Back to module</button></aside></div>';
  }

  async function roomView(){
    const p=path(),m=mod(),r=room();
    if(!p||!m||!r){view="paths";return render();}
    const requestedRoomId=r.id;
    appEl.innerHTML='<div class="panel room-loading" role="status">Loading validated room content…</div>';
    try{
      const reg=await loadRoomRegistry();
      const legal=(reg.rooms||[]).find(x=>x.id===requestedRoomId);
      if(!legal) throw new Error("Room content unavailable for "+requestedRoomId+".");
      if(view!=="room"||roomId!==requestedRoomId) return;
      appEl.innerHTML=roomContentHtml(legal);
    }catch(e){
      console.error("[DPDP] Room rendering failed:",requestedRoomId,e);
      if(view!=="room"||roomId!==requestedRoomId) return;
      appEl.innerHTML='<div class="notice"><b>Room unavailable.</b><br>'+esc(e.message)+'</div>';
    }
  }

  function submitRoomAnswer(index){
    const legal=(window.__roomRegistry?.rooms||[]).find(x=>x.id===roomId); if(!legal)return;
    const q=legal.tasks.flatMap(t=>t.questions||[])[Number(index)],rs=roomQuizMeta(legal).rs,raw=rs.answers[String(index)];
    if(raw===undefined){toastMsg("Choose an answer first");return;}
    const ok=rqGrade(q,raw); rs.results[String(index)]=ok; rs.feedback||(rs.feedback={});
    rs.feedback[String(index)]={correct:ok,explanation:q.why||"Review the cited provision.",wrongReasons:rqWrongReasons(q,raw,ok)};
    const total=legal.tasks.reduce((n,t)=>n+(t.questions||[]).length,0),correct=Object.values(rs.results).filter(Boolean).length,score=total?Math.round(correct/total*100):0;
    rs.bestScore=Math.max(Number(rs.bestScore||0),score); save(); render();
  }
  async function leaderboard() {
    if(localStorage.getItem("0x8acure-leaderboard-optin")!=="yes"){
      appEl.innerHTML='<section class="panel optin-panel"><h2>Leaderboard is opt-in</h2><p>Enable public participation before viewing learner rankings.</p><label class="check-row"><input id="leaderboard-optin" type="checkbox"> I agree to participate.</label><div class="hero-actions"><button class="btn primary" data-action="leaderboard-enable">Enable leaderboard</button><button class="btn ghost" data-action="home">Cancel</button></div></section>';
      return;
    }
    try{
      const data=await DPDP_API.request("/api/leaderboard");
      appEl.innerHTML='<div class="section-head"><div><h2>Leaderboard</h2><p>Opt-in learner rankings.</p></div><button class="btn ghost" data-action="home">Dashboard</button></div><div class="panel table-wrap"><table class="score-table"><thead><tr><th>#</th><th>Learner</th><th>XP</th><th>Rooms</th></tr></thead><tbody>'+(data.rows||[]).map((x,i)=>'<tr><td>'+(i+1)+'</td><td>'+esc(x.name)+'</td><td>'+x.xp+'</td><td>'+x.completed_rooms+'</td></tr>').join('')+'</tbody></table></div>';
    }catch(e){appEl.innerHTML='<div class="notice">Leaderboard requires the platform backend.</div>';}
  }

  async function quiz(){
    try{
      const reg=await loadRoomRegistry();
      window.__quizRegistry=reg;
      const activeIds=new Set(allRooms().map(x=>x.id));
      const rooms=(reg.rooms||[]).filter(r=>activeIds.has(r.id)&&(r.tasks||[]).some(t=>(t.questions||[]).length));
      appEl.innerHTML='<div class="section-head"><div><span class="badge amber">QUIZ</span><h2 style="margin-top:12px">Quiz Library</h2><p>Study rooms separately. All assessments are collected here.</p></div><button class="btn ghost" data-action="home">Home</button></div>'+
        '<div class="panel path-intro"><div class="notice">Open a room to learn, then come here for its separate quiz. Room content does not contain quiz questions.</div></div>'+
        '<div class="grid room-grid" style="margin-top:16px">'+
        rooms.map((r,i)=>{
          const qs=(r.tasks||[]).flatMap(t=>t.questions||[]);
          const best=Number(state.roomQuiz?.[r.id]?.bestScore||0);
          return '<button class="room-card '+(best>=70?"complete":"")+'" data-quiz-room="'+esc(r.id)+'">'+
            '<div class="card-top"><span class="badge">'+String(i+1).padStart(2,"0")+'</span><span class="badge">'+(best?"Best "+best+"%":"Not attempted")+'</span></div>'+
            '<h3>'+esc(r.title)+'</h3><p>'+esc((r.sections_covered||[]).join(", "))+'</p>'+
            '<div class="room-meta"><span>'+qs.length+' questions</span><span>Open quiz</span></div></button>';
        }).join("")+'</div>';
    }catch(err){
      appEl.innerHTML='<div class="notice"><b>Quiz unavailable.</b><br>'+esc(err.message)+'</div>';
    }
  }

  async function startRoomQuiz(roomKey){
    try{
      const reg=window.__quizRegistry||await loadRoomRegistry();
      window.__quizRegistry=reg;
      const legal=(reg.rooms||[]).find(r=>r.id===roomKey);
      if(!legal) throw new Error("Quiz content unavailable.");
      const all=(legal.tasks||[]).flatMap(t=>t.questions||[]);
      if(!all.length) throw new Error("This room has no quiz questions.");
      const p=DPDP_CURRICULUM.find(x=>(x.modules||[]).some(m=>(m.rooms||[]).some(r=>r.id===roomKey)));
      const m=p?.modules?.find(x=>(x.rooms||[]).some(r=>r.id===roomKey));
      pathId=p?.id||pathId; moduleId=m?.id||moduleId; roomId=roomKey; activeTaskId=roomKey;
      quizTasks=all; quizIndex=0; quizSelected=null; quizFeedback=null; view="quizRun"; renderQuiz();
    }catch(err){
      appEl.innerHTML='<div class="notice"><b>Quiz unavailable.</b><br>'+esc(err.message)+'</div>';
    }
  }

  function quizAnswerStore(){
    state.roomQuiz||(state.roomQuiz={});
    state.roomQuiz[activeTaskId]||(state.roomQuiz[activeTaskId]={answers:{},results:{},feedback:{},bestScore:0,index:0});
    return state.roomQuiz[activeTaskId];
  }

  function quizScore(){
    const rs=quizAnswerStore(); const total=quizTasks.length;
    const correct=Object.values(rs.results||{}).filter(Boolean).length;
    return {total,correct,score:total?Math.round(correct/total*100):0,best:Number(rs.bestScore||0)};
  }

  async function quizSubmit(){
    const key=String(quizIndex),rs=quizAnswerStore(),answer=rs.answers?.[key];
    if(answer===undefined){toastMsg("Choose an answer first.");return;}
    try{
      let feedback;
      try{
        feedback=await DPDP_API.request("/api/legal-quizzes/"+encodeURIComponent(activeTaskId)+"/answer",{
          method:"POST",body:JSON.stringify({index:quizIndex,answer})
        });
      }catch(apiError){
        console.warn("[DPDP] Quiz API unavailable; grading this assessment locally.",apiError);
        const q=quizTasks[quizIndex];
        const correct=rqGrade(q,answer);
        feedback={
          correct,
          explanation:q.explanation||q.why||"Review the cited provision and exact answer.",
          wrongReasons:correct?"":rqWrongReasons(q,answer,false)
        };
      }
      rs.results[key]=!!feedback.correct;
      rs.feedback[key]=feedback;
      const correctCount=Object.values(rs.results||{}).filter(Boolean).length;
      rs.bestScore=Math.max(Number(rs.bestScore||0),Math.round(correctCount/quizTasks.length*100));
      save();
      renderQuiz();
    }catch(error){toastMsg(error.message||"Could not check this answer.");}
  }

  function renderQuiz(){
    const q=quizTasks[quizIndex]; if(!q) return finishRoomQuiz();
    const rs=quizAnswerStore(); const key=String(quizIndex);
    const selected=rs.answers?.[key]; const feedback=rs.feedback?.[key];
    const title=(window.__quizRegistry?.rooms||[]).find(r=>r.id===activeTaskId)?.title||"Room Quiz";
    appEl.innerHTML='<div class="section-head"><div><span class="badge amber">QUIZ</span><h2 style="margin-top:12px">'+esc(title)+'</h2>'+
      '<p>Question '+(quizIndex+1)+' of '+quizTasks.length+' · Best '+Number(rs.bestScore||0)+'%</p></div>'+
      '<div class="hero-actions"><button class="btn ghost" data-action="quiz">Quiz Library</button><button class="btn ghost" data-action="room">Back to room</button></div></div>'+
      '<div class="room-progress"><div class="progress-track"><div class="progress-fill" style="width:'+Math.round((quizIndex+1)/quizTasks.length*100)+'%"></div></div><span>'+(quizIndex+1)+'/'+quizTasks.length+'</span></div>'+
      '<div class="room-shell"><section class="room-learning"><div class="panel"><div class="kicker">'+esc(q.type||"QUESTION")+'</div><div class="question">'+esc(q.prompt||"")+'</div>'+
      rqQuestionControl(q,selected)+(feedback?'<div class="feedback '+(feedback.correct?"success":"error")+'"><b>'+(feedback.correct?"Correct":"Incorrect")+'</b><br>'+esc(feedback.explanation||"")+(feedback.wrongReasons?'<br><br><b>Wrong-option reasons:</b><br>'+esc(feedback.wrongReasons):"")+'</div>':"")+
      '</div></section><aside class="challenge-panel"><div class="score-card"><b>Current score: '+quizScore().score+'%</b><span>Pass mark: 70% · Best: '+Number(rs.bestScore||0)+'%</span></div>'+
      (feedback?'<button class="btn primary" data-action="quiz-next-room">'+(quizIndex+1<quizTasks.length?"Next question":"Finish quiz")+'</button>':'<button class="btn primary" data-action="quizsubmit">Submit answer</button>')+
      '<button class="btn ghost" data-action="quiz-room-reset">Retry from start</button></aside></div>';
  }

  function finishRoomQuiz(){
    const result=quizScore(); const title=(window.__quizRegistry?.rooms||[]).find(r=>r.id===activeTaskId)?.title||"Room Quiz";
    const passed=result.score>=70;
    appEl.innerHTML='<section class="hero"><div class="hero-main"><div class="eyebrow">Quiz complete</div><h1>'+esc(title)+'</h1>'+
      '<p>'+result.correct+' of '+result.total+' correct · '+result.score+'%</p><div class="hero-actions">'+
      '<button class="btn primary" data-action="quiz-room-retry">Retry quiz</button><button class="btn ghost" data-action="quiz">Quiz library</button><button class="btn ghost" data-action="room">Back to room</button>'+
      (passed?'<button class="btn primary" data-action="complete">Complete room</button>':"")+
      '</div></div><aside class="hero-side"><div class="stat"><b>'+result.score+'%</b><span>Current score</span></div><div class="stat"><b>'+result.best+'%</b><span>Best score</span></div><div class="stat"><b>'+result.correct+'/'+result.total+'</b><span>Correct</span></div></aside></section>';
  }

  async function quizStart(){ view="quiz"; return quiz(); }

  async function sources() {
    appEl.innerHTML = '<div class="section-head"><div><h2>Official Sources</h2><p>Government sources used by the platform. Last verified: 2026-09-30.</p></div><button class="btn ghost" data-action="home">Home</button></div><div class="panel"><div class="notice">Not legal advice. Educational use only.</div><div id="source-list" class="grid room-grid" style="margin-top:16px">Loading source registry...</div></div>';
    try {
      const registry = await fetchJson("./content/sources.json","sources.json");
      document.getElementById("source-list").innerHTML = (registry.sources || []).map(s =>
        '<a class="room-card" target="_blank" rel="noopener" href="' + esc(s.url) + '">' +
        '<span class="badge cyan">' + esc(s.document_type) + '</span>' +
        '<h3>' + esc(s.title) + '</h3>' +
        '<p><b>Publisher:</b> ' + esc(s.publisher) + '<br><b>Document date:</b> ' + esc(s.date) + '<br><b>Covers:</b> ' + esc(s.covers) + '</p>' +
        '<div class="room-meta"><span>Last verified: ' + esc(registry.last_verified) + '</span><span>Open source</span></div></a>'
      ).join("");
    } catch (err) {
      document.getElementById("source-list").innerHTML = '<div class="notice">' + esc(err.message) + '</div>';
    }
  }

  async function casesView(){
    appEl.innerHTML='<div class="section-head"><div><span class="badge violet">CASE STUDIES</span><h2 style="margin-top:12px">DPDP Compliance Case Studies</h2><p>Synthetic industry scenarios for legal analysis, control design and evidence practice.</p></div><button class="btn ghost" data-action="home">Home</button></div><div class="panel"><div class="notice">Training scenarios only. Penalty entries are statutory ceilings, not predictions.</div></div><div id="case-study-list" class="grid" style="margin-top:16px"><div class="panel">Loading case studies…</div></div>';
    try{
      const validateCases=(raw,label)=>{
        if(!Array.isArray(raw?.cases)||raw.cases.length<6) throw new Error(label+" must contain at least six case studies.");
        const ids=new Set();
        for(const item of raw.cases){
          if(!item||typeof item.id!=="string"||!item.id||typeof item.title!=="string"||
            typeof item.scenario_background!=="string"||!Array.isArray(item.legal_issues)||!item.legal_issues.length||
            !Array.isArray(item.penalty_analysis)||!item.penalty_analysis.length||
            !Array.isArray(item.remediation)||!item.remediation.length){
            throw new Error(label+" contains an incomplete case study.");
          }
          if(ids.has(item.id)) throw new Error(label+" contains duplicate case ID "+item.id+".");
          ids.add(item.id);
        }
        return raw;
      };
      let registry;
      try{
        registry=validateCases(await fetchJson(new URL("content/case-studies.json",document.baseURI).pathname,"case-studies.json"),"case-studies.json");
        cacheContent(CASE_CACHE,registry);
      }catch(loadError){
        console.error("[DPDP] Could not load valid case studies from /content/case-studies.json; checking local cache.",loadError);
        registry=readCachedContent(CASE_CACHE,"cached case-studies.json",validateCases);
        if(!registry) throw loadError;
      }
      document.getElementById("case-study-list").innerHTML=(registry.cases||[]).map(c=>{
        const facts=(c.facts||[]).map(x=>"<li>"+esc(x)+"</li>").join("");
        const issues=(c.legal_issues||[]).map(x=>"<li>"+esc(x)+"</li>").join("");
        const penalties=(c.penalty_analysis||[]).map(p=>"<tr><td>"+esc(p[0])+"</td><td>"+esc(p[1])+"</td><td>"+esc(p[2])+"</td><td>"+esc(p[3])+"</td></tr>").join("");
        const rem=(c.remediation||[]).map(x=>"<li>"+esc(x)+"</li>").join("");
        const controls=(c.technical_controls||[]).map(x=>"<span class=\"badge\">"+esc(x)+"</span>").join(" ");
        const prompts=(c.questions||[]).map(x=>"<li>"+esc(x)+"</li>").join("");
        return "<article class=\"panel case-study-card\"><div class=\"card-top\"><span class=\"badge cyan\">"+esc(c.sector)+"</span><span class=\"badge\">Synthetic training scenario</span></div><h2>"+esc(c.title)+"</h2><h3>Scenario Background & Facts</h3><p>"+esc(c.scenario_background)+"</p><ul>"+facts+"</ul><h3>Statutory Issues</h3><ul>"+issues+"</ul><h3>Penalty Liability (Act Schedule)</h3><div class=\"table-wrap\"><table class=\"score-table\"><thead><tr><th>Schedule</th><th>Trigger</th><th>Ceiling</th><th>Analysis</th></tr></thead><tbody>"+penalties+"</tbody></table></div><h3>Remediation Strategy</h3><p>"+esc(c.remediation_strategy||"")+"</p><ul>"+rem+"</ul><h3>Technical Safeguards</h3><div class=\"term-list\">"+controls+"</div><h3>Discussion Questions</h3><ul>"+prompts+"</ul></article>";
      }).join("");
    }catch(error){document.getElementById("case-study-list").innerHTML="<div class=\"notice\">Case studies could not be loaded: "+esc(error.message)+"</div>";}
  }

  function profile() {
    const auth = window.DPDP_AUTH || {};
    const user = auth.user || auth.profile || null;
    const email = user?.email || auth.email || "Not signed in";
    const name = user?.user_metadata?.full_name || user?.user_metadata?.name || user?.name || auth.name || (email !== "Not signed in" ? email.split("@")[0] : "Learner");
    const initials = String(name).trim().split(/\\s+/).slice(0,2).map(x=>x[0]||"").join("").toUpperCase() || "0X";
    const completed = completedRooms();
    const total = Math.max(1, allRooms().length);
    const pct = Math.min(100, Math.round(completed / total * 100));
    appEl.innerHTML =
      '<div class="section-head"><div><span class="badge cyan">MY PROFILE</span><h2 style="margin-top:12px">Profile</h2><p>Your account and learning snapshot.</p></div><button class="btn ghost" data-action="home">Dashboard</button></div>' +
      '<section class="profile-grid"><div class="profile-card panel"><div class="profile-avatar">'+esc(initials)+'</div><div class="profile-main"><h3>'+esc(name)+'</h3><p>'+esc(email)+'</p><span class="profile-role">'+(auth.isAdmin ? 'Administrator' : 'Learner')+'</span></div></div>' +
      '<div class="profile-card panel"><div class="profile-stat"><b>'+state.xp+'</b><span>XP earned</span></div><div class="profile-stat"><b>'+completed+'</b><span>Rooms completed</span></div><div class="profile-stat"><b>'+pct+'%</b><span>Overall progress</span></div><div class="profile-stat"><b>'+(state.streak||0)+'</b><span>Day streak</span></div></div></section>' +
      '<section class="panel profile-progress"><div class="section-head compact"><div><h3>Learning progress</h3><p>Keep building your DPDP skills.</p></div><button class="btn ghost" data-action="progress">View progress</button></div><div class="progress-track"><div class="progress-fill" style="width:'+pct+'%"></div></div></section>' +
      '<section class="panel profile-actions"><h3>Account</h3><p class="muted">Authentication, saved progress, certificates and account controls are available from your account menu.</p><div class="hero-actions"><button class="btn primary" data-action="auth-profile">Account settings</button><button class="btn ghost" data-action="certificates">Certificates</button></div></section>';
  }

  function progress() {
    const total = Math.max(1, allRooms().length);
    const pct = Math.min(100, completedRooms() / total * 100);

    appEl.innerHTML =
      '<div class="section-head"><div><h2>My Progress</h2><p>Private local learning progress on this browser.</p></div><button class="btn ghost" data-action="home">Home</button></div>' +
      '<div class="progress-strip"><div><div class="kicker">Rooms completed</div><div style="margin:10px 0 7px;font-weight:700">' + completedRooms() + ' completed</div><div class="progress-track"><div class="progress-fill" style="width:' + pct + '%"></div></div></div>' +
      '<div style="text-align:right"><div style="font-size:26px;font-weight:800">' + state.xp + '</div><div class="kicker">XP</div></div></div>' +
      '<div class="notice" style="margin-top:16px">The interface does not expose the total number of rooms or labs. Progress only shows what you have completed.</div><div class="hero-actions"><button class="btn primary" data-action="badges">View Badges</button><button class="btn ghost" data-action="certificates">Certificates</button></div>';
  }

  function render() {
    save();
    const navView = ["path", "module", "room"].includes(view) ? "paths" : view === "quizRun" ? "quiz" : view;
    document.querySelectorAll(".nav-links [data-action]").forEach(button => {
      if (button.dataset.action === navView) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });
    if (view === "paths") paths();
    else if (view === "path") pathView();
    else if (view === "module") {
      if(window.__roomRegistry) moduleView();
      else {
        appEl.innerHTML='<section class="panel" role="status">Loading room details…</section>';
        loadRoomRegistry().then(()=>{if(view==="module") moduleView();}).catch(error=>{console.error("[DPDP] Module registry loading failed:",error);if(view==="module") moduleView();});
      }
    }
    else if (view === "room") roomView();
    else if (view === "quiz") quiz();
    else if (view === "quizRun") renderQuiz();
    else if (view === "sources") sources();
    else if (view === "progress") progress();
    else if (view === "profile") profile();
    else if (view === "cases") casesView();
    else home();
  }

  document.addEventListener("click", e => {
    const action = e.target.closest("[data-action]");
    if (action) {
      const x = action.dataset.action;
      if (x === "home") { navigate("home",{pathId:null,moduleId:null,roomId:null}); }
      else if (x === "paths") { navigate("paths",{pathId:null,moduleId:null,roomId:null}); }
      else if (x === "path") { navigate("path"); }
      else if (x === "module") { navigate("module"); }
      else if (x === "room") { navigate("room"); }
      else if (x === "complete") {
        const r = room();
        if (!r) return;
        if (window.DPDP_BADGES?.completeRoom) {
          window.DPDP_BADGES.completeRoom(r.id).then(result => {
            if (!result?.completed) { toastMsg("Room needs at least 70% correct tasks"); return; }
            state.completed[r.id] = true;
            state.xp += 30;
            save();
            toastMsg("Room completed");
            render();
          }).catch(err => toastMsg(err.message || "Room completion failed"));
        } else if (!state.completed[r.id]) {
          state.completed[r.id] = true;
          state.xp += 30;
          save();
          toastMsg("Room marked complete");
          render();
        } else toastMsg("Room already completed");
      }
      else if (x === "continue") {
        const p = DPDP_CURRICULUM.find(p=>(p.modules||[]).flatMap(m=>m.rooms||[]).some(r=>!state.completed[r.id]));
        if(p){pathId=p.id;view="path";render();}
      }
      else if (x === "leaderboard") leaderboard();
      else if (x === "leaderboard-enable") { localStorage.setItem("0x8acure-leaderboard-optin","yes"); leaderboard(); }
      else if (x === "quiz") { navigate("quiz", {pathId:null,moduleId:null,roomId:null}); }
      else if (x === "room-quiz") startRoomQuiz(roomId);
      else if (x === "quizsubmit") quizSubmit();
      else if (x === "quiz-next-room") { quizIndex++; quizFeedback=null; renderQuiz(); }
      else if (x === "quiz-room-retry") { const old=quizAnswerStore(); state.roomQuiz[activeTaskId]={answers:{},results:{},feedback:{},bestScore:Number(old.bestScore||0),index:0}; quizIndex=0; quizFeedback=null; view="quizRun"; render(); }
      else if (x === "quiz-room-reset") { const old=quizAnswerStore(); state.roomQuiz[activeTaskId]={answers:{},results:{},feedback:{},bestScore:Number(old.bestScore||0),index:0}; quizIndex=0; quizFeedback=null; renderQuiz(); }
      else if (x === "sources") { navigate("sources",{pathId:null,moduleId:null,roomId:null}); }
      else if (x === "cases") { navigate("cases", {pathId:null,moduleId:null,roomId:null}); }
      else if (x === "progress") { navigate("progress"); }
      else if (x === "profile") { navigate("profile"); }
      else if (x === "auth-profile") { document.getElementById("auth-nav")?.click(); }
      else if (x === "badges") { window.DPDP_BADGES?.page(); }
      else if (x === "certificates") { window.DPDP_CERTS?.page(); }
      else if (x === "theme") { state.theme = state.theme === "dark" ? "light" : "dark"; save(); render(); }
    }

    const p = e.target.closest("[data-path]");
    if (p) {
      navigate("path",{pathId:p.dataset.path,moduleId:null,roomId:null});
    }

    const m = e.target.closest("[data-module]");
    if (m) {
      navigate("module",{moduleId:m.dataset.module,roomId:null});
    }

    const r = e.target.closest("[data-room]");
    if (r) {
      const currentPath = path();
      const targetModule = (currentPath?.modules || []).find(m => (m.rooms || []).some(x => x.id === r.dataset.room));
      navigate("room",{roomId:r.dataset.room,moduleId:targetModule?.id||null});
    }

    const qr=e.target.closest("[data-quiz-room]");
    if(qr){ startRoomQuiz(qr.dataset.quizRoom); return; }

    const roomSectionButton=e.target.closest("[data-room-section]");
    if(roomSectionButton&&view==="room"){
      const sectionId=roomSectionButton.dataset.roomSection;
      const item=roomSectionButton.closest(".room-accordion-item");
      const body=item?.querySelector(".room-accordion-body");
      if(body&&["overview","scenario","rights","safeguards","tasks"].includes(sectionId)){
        const open=!roomOpenSections.has(sectionId);
        if(open) roomOpenSections.add(sectionId); else roomOpenSections.delete(sectionId);
        roomSectionButton.setAttribute("aria-expanded",String(open));
        item.classList.toggle("is-open",open);
        body.hidden=!open;
      }
      return;
    }
    const roomMulti=e.target.closest("[data-room-multi]");
    if(roomMulti&&view==="room"){
      const legal=(window.__roomRegistry?.rooms||[]).find(x=>x.id===roomId);
      if(legal){
        const rs=roomQuizMeta(legal).rs;
        const key=String(roomMulti.dataset.roomMulti);
        const selected=new Set(Array.isArray(rs.answers[key])?rs.answers[key]:[]);
        const value=Number(roomMulti.dataset.roomValue);
        if(selected.has(value)) selected.delete(value); else selected.add(value);
        rs.answers[key]=[...selected].sort((a,b)=>a-b);
        save();render();
      }
      return;
    }
    const roomOption=e.target.closest("[data-room-option]");
    if(roomOption && view==="room"){
      const legal=(window.__roomRegistry?.rooms||[]).find(x=>x.id===roomId);
      if(legal){
        const rs=roomQuizMeta(legal).rs;
        rs.answers[String(roomOption.dataset.roomOption)]=Number(roomOption.dataset.roomValue);
        save(); render();
      }
      return;
    }

    const roomSubmit=e.target.closest("[data-room-submit]");
    if(roomSubmit && view==="room"){ submitRoomAnswer(Number(roomSubmit.dataset.roomSubmit)); return; }

    const rq=e.target.closest("[data-rq-option]");
    if(rq && view==="quizRun"){ const rs=quizAnswerStore(); rs.answers[String(quizIndex)]=Number(rq.dataset.rqOption); save(); renderQuiz(); return; }

    const rqm=e.target.closest("[data-rq-multi]");
    if(rqm && view==="quizRun"){ const rs=quizAnswerStore(),key=String(quizIndex),cur=Array.isArray(rs.answers[key])?[...rs.answers[key]]:[],v=Number(rqm.dataset.rqMulti); rs.answers[key]=cur.includes(v)?cur.filter(x=>x!==v):[...cur,v]; save(); renderQuiz(); return; }

    const rqo=e.target.closest("[data-rq-order]");
    if(rqo && view==="quizRun"){ const rs=quizAnswerStore(),q=quizTasks[quizIndex],key=String(quizIndex),cur=Array.isArray(rs.answers[key])?[...rs.answers[key]]:Array.from({length:(q.options||[]).length},()=>null); cur[Number(rqo.dataset.rqOrder)]=rqo.value===""?null:Number(rqo.value); rs.answers[key]=cur; save(); renderQuiz(); return; }

    const rqx=e.target.closest("[data-rq-match]");
    if(rqx && view==="quizRun"){ const rs=quizAnswerStore(),q=quizTasks[quizIndex],key=String(quizIndex),cur=Array.isArray(rs.answers[key])?[...rs.answers[key]]:Array.from({length:(q.pairs||[]).length},()=>null); cur[Number(rqx.dataset.rqMatch)]=rqx.value===""?null:Number(rqx.value); rs.answers[key]=cur; save(); renderQuiz(); return; }

    const task = e.target.closest("[data-task]");
    if (task) {
      const feedback = document.getElementById("feedback-" + task.dataset.task);
      if (!feedback) return;
      feedback.hidden = false;
      feedback.textContent = "Checking answer...";
      DPDP_API.request("/api/tasks/" + encodeURIComponent(task.dataset.task) + "/answer", {
        method:"POST", body:JSON.stringify({answer:Number(task.dataset.answer)})
      }).then(result => {
        feedback.textContent = result.correct ? "Correct. " + (result.explanation || "") : "Not correct. " + (result.explanation || "Review the citation.");
        feedback.className = "explain " + (result.correct ? "" : "wrong");
      }).catch(err => { feedback.textContent = err.message; feedback.className="explain wrong"; });
    }

    const taskOpen = e.target.closest("[data-task-open]");
    if (taskOpen) { activeTaskId = taskOpen.dataset.taskOpen; window._selectedAnswer = undefined; render(); return; }

    const answer = e.target.closest("[data-answer-select]");
    if (answer) {
      window._selectedAnswer = Number(answer.dataset.answerSelect);
      document.querySelectorAll("[data-answer-select]").forEach(x=>x.classList.remove("selected"));
      answer.classList.add("selected");
      return;
    }

    const submit = e.target.closest("[data-task-submit]");
    if (submit) { submitTask(submit.dataset.taskSubmit); return; }

    const hint = e.target.closest("[data-hint]");
    if (hint) {
      const fb=document.getElementById("task-feedback");
      if(fb){(window.DPDP_BADGES?.useHint ? window.DPDP_BADGES.useHint(hint.dataset.hint).catch(()=>{}) : Promise.resolve());fb.textContent="Hint: open the cited provision and verify the exact requirement. Cost: 5 points.";fb.className="feedback hint";}
      return;
    }

    const q = e.target.closest("[data-qoption]");
    if (q) {
      quizSelected = Number(q.dataset.qoption);
      renderQuiz();
    }
  });

  function toastMsg(msg) {
    const t = document.getElementById("toast");
    if (!t) return;
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastMsg.t);
    toastMsg.t = setTimeout(() => t.classList.remove("show"), 2200);
  }

  if(!document.getElementById("room-content-inline-style")){
    const s=document.createElement("style");s.id="room-content-inline-style";s.textContent=".official-text{margin:14px 0;border:1px solid rgba(34,211,238,.35);border-left:4px solid var(--cyan);border-radius:12px;background:rgba(3,10,18,.72);overflow:hidden}.official-label{padding:9px 12px;font:700 11px/1.2 \"JetBrains Mono\",monospace;letter-spacing:.08em;color:var(--cyan);background:rgba(34,211,238,.07)}.official-text pre{margin:0;padding:16px;white-space:pre-wrap;font:500 12px/1.75 \"JetBrains Mono\",monospace;color:var(--text);overflow:auto}.room-objectives{margin:14px 0}.room-objectives ul{margin:10px 0 0 20px}.room-objectives li{margin:6px 0}.term-list{display:flex;gap:9px;flex-wrap:wrap}.term-chip{display:inline-flex;flex-direction:column;gap:4px;padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:var(--panel2);min-width:150px}.term-chip b{font-size:12px}.term-chip small{color:var(--muted);line-height:1.45}.myth-card{display:grid;grid-template-columns:auto 1fr;gap:5px 12px;padding:12px;border:1px solid var(--line);border-radius:10px;background:var(--panel2);margin:8px 0}.myth-card b{color:var(--cyan);font-size:11px;text-transform:uppercase}.myth-card span{font-size:13px;line-height:1.5}.mini-question{padding:14px;border:1px solid var(--line);border-radius:10px;margin:10px 0;background:var(--panel2)}.mini-question p{margin:8px 0;line-height:1.5}.mini-question ol{margin:8px 0 0 22px}.mini-question li{margin:4px 0}@media(max-width:700px){.official-text pre{font-size:11px}.term-chip{min-width:100%}.myth-card{grid-template-columns:1fr}.room-stats{flex-wrap:wrap}.theory-panel{margin-top:16px}.rich-content{line-height:1.72}.rich-paragraph{margin:0 0 12px}.implementation-list li{margin:7px 0}.case-study-card h3{margin:20px 0 8px}.case-study-card li{margin:6px 0}.case-study-card table{width:100%;border-collapse:collapse}.case-study-card th,.case-study-card td{padding:9px;border-bottom:1px solid var(--line);vertical-align:top;text-align:left}.table-wrap{overflow:auto}@media(max-width:700px){.case-study-card th,.case-study-card td{font-size:11px}}}";document.head.appendChild(s);
  }
  if(!document.querySelector('script[src="badge-ui.js"]')){const s=document.createElement('script');s.src='badge-ui.js';document.body.appendChild(s);}
  window.DPDP_NAVIGATE = target => {
    if(!target||typeof target!=="object") return false;
    if(target.type==="view"){
      if(target.value==="admin"){
        if(window.DPDP_AUTH?.isAdmin) window.DPDP_ADMIN?.open();
        else document.getElementById("auth-nav")?.click();
      }else if(target.value==="badges") window.DPDP_BADGES?.page();
      else if(target.value==="certificates") window.DPDP_CERTS?.page();
      else if(target.value==="leaderboard") leaderboard();
      else if(target.value==="account") document.getElementById("auth-nav")?.click();
      else if(target.value==="estimator"){window.location.assign("/app/?view=estimator");}
      else if(["home","paths","quiz","sources","progress","cases"].includes(target.value)){navigate(target.value, {pathId:null,moduleId:null,roomId:null});}
      else return false;
      return true;
    }
    if(target.type==="path"){
      const p=DPDP_CURRICULUM.find(x=>x.id===target.id);
      if(!p) return false;
      navigate("path",{pathId:p.id,moduleId:null,roomId:null});return true;
    }
    if(target.type==="module"){
      const p=DPDP_CURRICULUM.find(x=>x.id===target.pathId),m=p?.modules?.find(x=>x.id===target.id);
      if(!p||!m) return false;
      navigate("module",{pathId:p.id,moduleId:m.id,roomId:null});return true;
    }
    if(target.type==="room"){
      for(const p of DPDP_CURRICULUM){
        const m=(p.modules||[]).find(x=>(x.rooms||[]).some(r=>r.id===target.id));
        if(m){navigate("room",{pathId:p.id,moduleId:m.id,roomId:target.id});return true;}
      }
    }
    return false;
  };
  window.addEventListener("popstate",()=>{
    restoreFromUrl();
    render();
  });
  restoreFromUrl();
  render();
})();
