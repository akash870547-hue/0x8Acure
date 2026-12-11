(() => {
  "use strict";
  const cfg=window.SUPABASE_CONFIG||{};
  const root=new URL(document.baseURI);
  const configured=Boolean(cfg.url&&cfg.anonKey&&window.supabase);
  const api=window.DPDP_AUTH={configured,client:null,user:null,profile:null,role:"learner",isAdmin:false,status:"loading",open:()=>go("login"),account:()=>go("account")};
  let sb=null,session=null,profile=null,epoch=0,busy=false,recovering=false;
  const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const app=()=>document.getElementById("app");
  const mode=()=>new URLSearchParams(location.search).get("auth")||"";
  function url(kind,extra={}){const u=new URL(root);if(kind)u.searchParams.set("auth",kind);for(const [k,v] of Object.entries(extra))if(v)u.searchParams.set(k,v);return u}
  function returnTo(){try{const v=new URL(new URLSearchParams(location.search).get("next")||"",root);return v.origin===root.origin&&v.pathname===new URL("app/",root).pathname?v.pathname+v.search:""}catch{return ""}}
  function go(kind){location.assign(url(kind,{next:returnTo()}))}
  function complete(){location.replace(returnTo()||url(""))}
  function setMode(kind){history.replaceState({},document.title,url(kind,{next:returnTo()}));render()}
  function clearLegacy(){for(const k of ["0x8acure-local-admin-session","0x8acure-admin-token","0x8acure-admin-user"]) {localStorage.removeItem(k);sessionStorage.removeItem(k)}}
  function publish(status){Object.assign(api,{user:status==="authenticated"?session?.user:null,profile:status==="authenticated"?profile:null,role:status==="authenticated"?String(profile?.role||"learner").toLowerCase():"learner",isAdmin:status==="authenticated"&&profile?.role==="admin",status});nav()}
  function nav(){
    const a=document.querySelector(".nav-actions");if(!a)return;
    let btn=document.getElementById("auth-nav");if(!btn){btn=document.createElement("button");btn.id="auth-nav";a.prepend(btn)}
    btn.type="button";btn.className="auth-button";btn.textContent=api.status==="loading"?"Account…":api.user?"Account":"Sign in";btn.disabled=api.status==="loading";btn.onclick=()=>go(api.user?"account":"login");
    document.getElementById("admin-nav")?.remove();if(api.isAdmin){const el=document.createElement("button");el.id="admin-nav";el.className="auth-button";el.textContent="Admin";el.onclick=()=>go("admin");a.prepend(el)}
  }
  function css(){
    if(document.getElementById("auth-css"))return;const style=document.createElement("style");style.id="auth-css";style.textContent=`
      .auth-page{min-height:65vh;display:grid;place-items:center;padding:32px 0 60px}
      .auth-page-card{width:min(440px,100%);border:1px solid var(--line);border-radius:12px;padding:32px;background:var(--panel);box-shadow:none}
      .auth-brand{font-size:14px;font-weight:700;color:var(--green);margin-bottom:24px}
      .auth-page-card h1{font-size:28px;line-height:1.2;margin:0 0 8px;letter-spacing:-.03em}
      .auth-page-card p{font-size:14px;color:var(--muted);margin:0 0 20px;line-height:1.6}
      .auth-form{display:grid;gap:16px;margin-top:20px}
      .auth-form label{display:grid;gap:6px;font-size:13px;font-weight:600;color:var(--text)}
      .auth-form input:not([type=checkbox]){width:100%;min-height:44px;border:1px solid var(--line);border-radius:7px;background:var(--bg);color:var(--text);padding:10px 12px;font:inherit}
      .auth-form input:focus-visible,.auth-link:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
      .auth-password-wrap{display:flex;gap:8px;align-items:center}.auth-password-wrap input{min-width:0;flex:1}
      .auth-check{display:flex!important;align-items:flex-start;gap:8px!important;font-weight:400!important;line-height:1.5}.auth-check input{margin-top:4px;accent-color:var(--accent)}
      .auth-submit{width:100%;min-height:44px}.auth-link{border:0;background:none;color:var(--cyan);font-size:13px;font-weight:600;cursor:pointer;padding:5px 0;text-align:left}
      .auth-footer-row{display:flex;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-top:22px}
      .auth-error{color:var(--danger);font-size:13px;line-height:1.5}.auth-error:empty,.auth-success:empty{display:none}.auth-success{color:var(--green);font-size:13px;line-height:1.5}
      .auth-account-data{display:grid;gap:14px;margin:18px 0}.auth-account-data div{display:grid;gap:3px}.auth-account-data dt{font-size:12px;color:var(--muted)}.auth-account-data dd{margin:0;overflow-wrap:anywhere}
      @media(max-width:480px){.auth-page-card{padding:22px}.auth-page{padding:16px 0 40px}}
    `;document.head.appendChild(style)
  }
  function card(title,desc,body){css();app().innerHTML='<section class="auth-page"><div class="auth-page-card"><div class="auth-brand">0x8Acure / Account</div><h1>'+esc(title)+'</h1><p>'+esc(desc)+'</p>'+body+'<div id="auth-error" class="auth-error" role="alert"></div><div id="auth-success" class="auth-success" role="status"></div></div></section>';app().focus()}
  const message=(v,ok=false)=>{const x=document.getElementById(ok?"auth-success":"auth-error");if(x)x.textContent=v};
  function clearMessages(){message("");message("",true)}
  function bind(id,fn){document.getElementById(id)?.addEventListener("click",fn)}
  const field=(id,label,type,autocomplete,extra="")=>'<label>'+label+'<input id="'+id+'" type="'+type+'" autocomplete="'+autocomplete+'" required '+extra+'></label>';
  const passwordField=(signup)=>'<label>Password<span class="auth-password-wrap"><input id="auth-password" type="password" autocomplete="'+(signup?"new-password":"current-password")+'" required '+(signup?'minlength="8"':'')+'><button type="button" class="auth-link" id="show-password" aria-pressed="false">Show</button></span></label>';
  const form=(body,label)=>'<form class="auth-form" id="auth-form">'+body+'<button class="btn primary auth-submit" type="submit">'+label+'</button></form>';
  const links=(body)=>'<div class="auth-footer-row">'+body+'</div>';
  const link=(id,label)=>'<button type="button" class="auth-link" id="'+id+'">'+label+'</button>';
  const val=id=>document.getElementById(id)?.value||"";
  function render(){
    const kind=mode();if(!kind)return;
    if(!configured){card("Account service unavailable","Authentication is not configured for this deployment.",links(link("back","Back to Academy")));bind("back",()=>location.assign(root));return}
    if(api.status==="loading"){card("Checking your session","Connecting to the account service.","");return}
    if(kind==="admin"){
      if(api.isAdmin){window.DPDP_ADMIN?.open(new URLSearchParams(location.search).get("tab")||"telemetry");return}
      card("Administrator access required","Only an authorized administrator can open this console.",links(link("back","Back to Academy")+link("login","Sign in")));bind("back",()=>location.assign(root));bind("login",()=>go("login"));return
    }
    if(kind==="account"&&api.user){
      card("Your account","Manage your 0x8Acure session.",'<dl class="auth-account-data"><div><dt>Username</dt><dd>'+esc(profile?.username)+'</dd></div><div><dt>Email</dt><dd>'+esc(api.user.email)+'</dd></div><div><dt>Role</dt><dd>'+esc(api.role)+'</dd></div></dl><button class="btn primary auth-submit" id="signout" type="button">Sign out</button>'+links(link("back","Back to Academy")));
      bind("signout",()=>run(async()=>{const {error}=await sb.auth.signOut();if(error)throw error;clearLegacy();location.replace(url("login"))}));bind("back",()=>location.assign(returnTo()||root));return
    }
    if(kind==="reset"){
      if(!recovering||!session){card("Reset link unavailable","Open a fresh password reset link from your email.",links(link("forgot","Request a new link")+link("login","Sign in")));bind("forgot",()=>setMode("forgot"));bind("login",()=>setMode("login"));return}
      card("Set a new password","Use at least eight characters.",form(passwordField(true)+field("auth-confirm","Confirm password","password","new-password",'minlength="8"'),"Update password"));
      attach(async()=>{if(val("auth-password")!==val("auth-confirm"))throw Error("Passwords do not match.");const {error}=await sb.auth.updateUser({password:val("auth-password")});if(error)throw error;await sb.auth.signOut();recovering=false;setMode("login");message("Password updated. Sign in with your new password.",true)});return
    }
    if(api.user){complete();return}
    if(kind==="forgot"){
      card("Reset your password","Enter your account email to request a reset link.",form(field("auth-email","Email","email","email"),"Send reset link")+links(link("login","Back to sign in")));
      attach(async()=>{const {error}=await sb.auth.resetPasswordForEmail(val("auth-email").trim(),{redirectTo:url("reset").href});if(error)throw error;message("If an account exists, a reset link will be sent.",true)});bind("login",()=>setMode("login"));return
    }
    const signup=kind==="signup";
    card(signup?"Create an account":"Sign in",signup?"Create one account for the Academy and Cyber Lab.":"Use your account email and password.",
      form((signup?field("auth-username","Username","text","username",'minlength="3" maxlength="40" pattern="[A-Za-z0-9._-]{3,40}"'):"")+field("auth-email","Email","email","email")+passwordField(signup)+(signup?field("auth-confirm","Confirm password","password","new-password",'minlength="8"')+'<label class="auth-check"><input id="auth-consent" type="checkbox" required><span>I agree to create an account and allow 0x8Acure to store my email, username and learning progress for account management.</span></label>':""),signup?"Create account":"Sign in")+links(signup?link("login","Already registered? Sign in"):link("forgot","Forgot password?")+link("signup","Create an account"))+links(link("back","Continue as guest")));
    bind("login",()=>setMode("login"));bind("signup",()=>setMode("signup"));bind("forgot",()=>setMode("forgot"));bind("back",()=>location.assign(returnTo()||root));
    attach(async()=>{
      const email=val("auth-email").trim().toLowerCase(),password=val("auth-password");
      if(signup){
        if(password!==val("auth-confirm"))throw Error("Passwords do not match.");
        if(!document.getElementById("auth-consent")?.checked)throw Error("Account consent is required.");
        const username=val("auth-username").trim().toLowerCase();if(!/^[a-z0-9._-]{3,40}$/.test(username))throw Error("Enter a valid username.");
        const {data,error}=await sb.auth.signUp({email,password,options:{data:{username,name:username,consent_at:new Date().toISOString(),privacy_version:"2026-09-30"},emailRedirectTo:url("login",{next:returnTo()}).href}});if(error)throw error;
        if(data.session){await validate(data.session);if(api.user)complete();else throw Error("Account is not ready.");}
        else {setMode("login");message("Check your email to verify your account before signing in.",true)}
      }else{
        const {data,error}=await sb.auth.signInWithPassword({email,password});if(error)throw Error("Sign-in failed. Check your email and password, or verify your email.");
        if(data.user)localStorage.setItem("0x8acure-session-start:"+data.user.id,String(Date.now()));
        await validate(data.session);if(api.user)complete();else throw Error("Your account could not be verified. Contact the administrator if this continues.");
      }
    });
  }
  function attach(fn){const formEl=document.getElementById("auth-form");if(formEl)formEl.onsubmit=e=>{e.preventDefault();void run(fn)};bind("show-password",()=>{const input=document.getElementById("auth-password"),btn=document.getElementById("show-password");const show=input.type==="password";input.type=show?"text":"password";btn.textContent=show?"Hide":"Show";btn.setAttribute("aria-pressed",String(show))})}
  async function run(fn){if(busy)return;busy=true;clearMessages();const btn=document.querySelector("#auth-form button[type=submit],#signout");if(btn)btn.disabled=true;try{await fn()}catch(e){message(e.message||"Authentication failed.")}finally{busy=false;if(btn)btn.disabled=false}}
  async function validate(next){
    const ticket=++epoch;session=null;profile=null;publish(next?"loading":"anonymous");if(!next)return;
    const {data,error}=await sb.auth.getUser();if(ticket!==epoch)return;
    if(error||!data.user||!data.user.email_confirmed_at){publish("anonymous");return}
    const user=data.user;const query=()=>sb.from("profiles").select("id,name,email,username,role,account_status,session_revoked_at,consent_at,privacy_version").eq("id",user.id).maybeSingle();
    let p=await query();if(ticket!==epoch)return;
    if(!p.error&&!p.data&&user.user_metadata?.consent_at){
      const username=user.user_metadata.username||user.email.split("@")[0];
      await sb.from("profiles").insert({id:user.id,name:user.user_metadata.name||username,email:user.email,username,role:"learner",consent_at:user.user_metadata.consent_at,privacy_version:user.user_metadata.privacy_version||"2026-09-30"});
      p=await query();
    }
    if(ticket!==epoch)return;
    if(p.error||!p.data||p.data.account_status!=="active"){publish("anonymous");return}
    // An explicit local login timestamp is a UI safeguard only; server RLS/RPC must enforce revocation.
    const key="0x8acure-session-start:"+user.id;
    const started=Number(localStorage.getItem(key)||0);
    if(started&&p.data.session_revoked_at&&Date.parse(p.data.session_revoked_at)>started){publish("anonymous");await sb.auth.signOut({scope:"local"});localStorage.removeItem(key);return}
    if(!started)localStorage.setItem(key,String(Date.now()));
    session=next;profile=p.data;publish("authenticated");
    if(!mode()&&window.DPDP_PROGRESS_OWNER!==user.id){location.reload();return}
    window.dispatchEvent(new CustomEvent("0x8acure:supabase-session-ready"));
  }
  async function init(){
    clearLegacy();nav();
    if(!configured){publish("anonymous");render();return}
    sb=window.supabase.createClient(cfg.url,cfg.anonKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,storage:localStorage}});api.client=sb;
    const recoveryHint=mode()==="reset";
    sb.auth.onAuthStateChange((event,next)=>{
      if(event==="PASSWORD_RECOVERY"){recovering=true;session=next;publish("anonymous");if(mode()!=="reset")history.replaceState({},document.title,url("reset"));render();return}
      if(event==="SIGNED_OUT"){++epoch;if(session?.user?.id)localStorage.removeItem("0x8acure-session-start:"+session.user.id);session=null;profile=null;publish("anonymous");if(mode()==="account"||mode()==="admin")setMode("login");else if(!mode()&&window.DPDP_PROGRESS_OWNER)location.reload();return}
      if(event==="INITIAL_SESSION"||busy||recovering||recoveryHint)return;
      setTimeout(async()=>{try{await validate(next);if(mode())render()}catch{publish("anonymous");render()}},0)
    });
    try{
      const {data,error}=await sb.auth.getSession();if(error)throw error;
      if(recovering||recoveryHint&&data.session){recovering=true;session=data.session;publish("anonymous");render();return}
      await validate(data.session);render()
    }catch{publish("anonymous");render();message("Could not verify your session. Try signing in again.")}
  }
  window.addEventListener("load",init,{once:true});
  window.addEventListener("popstate",()=>{if(mode())render()});
})();