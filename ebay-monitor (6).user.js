// ==UserScript==
// @name         eBay Monitor
// @namespace    http://tampermonkey.net/
// @version      25.0
// @updateURL    https://raw.githubusercontent.com/sarkisen/ebay-monitor/main/ebay-monitor.user.js
// @downloadURL  https://raw.githubusercontent.com/sarkisen/ebay-monitor/main/ebay-monitor.user.js
// @author       Claude
// @match        *://www.ebay.com/sch/i.html*
// @match        *://www.ebay.com/sch/*
// @run-at       document-end
// @grant        GM_xmlhttpRequest
// @connect      ntfy.sh
// @connect      ebay.com
// @connect      www.ebay.com
// @connect      api.ipify.org
// ==/UserScript==

(function () {
'use strict';

// ── Auth & User Management ─────────────────────────────────────────────────────
var DEV_USER   = 'sarkis';
var USERS_KEY  = 'ebm_users';
var AUTH_KEY   = 'ebm_auth';
var LOG_KEY    = 'ebm_log';
var SYNC_TOPIC = 'https://ntfy.sh/ebm-sync-sarkisen-x9k2';

function hashSimple(str){
  var h=0; for(var i=0;i<str.length;i++) h=Math.imul(31,h)+str.charCodeAt(i)|0;
  return h.toString(36);
}

// Cross-device sync via ntfy — posts every login/action so dev can see them from anywhere
function syncPost(user, action){
  var payload=JSON.stringify({user:user,action:action,ts:Date.now()});
  GM_xmlhttpRequest({method:'POST',url:SYNC_TOPIC,headers:{'Content-Type':'application/json','Title':'ebm-event','X-Tags':'key'},data:payload,onerror:function(){}});
}

function syncFetch(cb){
  GM_xmlhttpRequest({
    method:'GET',
    url:SYNC_TOPIC+'/json?poll=1&since=168h&limit=100',
    onload:function(resp){
      var events=[];
      try{
        resp.responseText.trim().split('\n').forEach(function(line){
          if(!line.trim()) return;
          try{
            var msg=JSON.parse(line);
            var payload=JSON.parse(msg.message||'{}');
            if(payload.user&&payload.action&&payload.ts) events.push(payload);
          }catch(e){}
        });
      }catch(e){}
      events.sort(function(a,b){return b.ts-a.ts;});
      cb(events);
    },
    onerror:function(){ cb([]); }
  });
}

var DEV_PASS_HASH = null;
DEV_PASS_HASH = hashSimple('sargiskaren1!');

function loadUsers(){
  var stored=null;
  try{ stored=JSON.parse(localStorage.getItem(USERS_KEY)||'null'); }catch(e){}
  if(!stored) stored={};
  stored[DEV_USER]={pass:DEV_PASS_HASH,role:'dev',created:stored[DEV_USER]?stored[DEV_USER].created:Date.now(),lastLogin:stored[DEV_USER]?stored[DEV_USER].lastLogin:null,active:true,ntfy:stored[DEV_USER]?stored[DEV_USER].ntfy||'':''};
  return stored;
}
function saveUsers(u){
  if(u[DEV_USER]) u[DEV_USER].pass=DEV_PASS_HASH;
  localStorage.setItem(USERS_KEY,JSON.stringify(u));
}
function initUsers(){ var u=loadUsers(); saveUsers(u); return u; }

function logAction(actor,action){
  try{
    var log=JSON.parse(localStorage.getItem(LOG_KEY)||'[]');
    log.unshift({ts:Date.now(),actor:actor,action:action});
    if(log.length>200) log=log.slice(0,200);
    localStorage.setItem(LOG_KEY,JSON.stringify(log));
  }catch(e){}
  syncPost(actor,action);
}

function isLoggedIn(){
  try{
    var s=JSON.parse(localStorage.getItem(AUTH_KEY)||'null');
    if(!s||!s.u||!s.t) return false;
    var users=loadUsers();
    if(!users[s.u]||!users[s.u].active) return false;
    return s.t===hashSimple(s.u+users[s.u].pass);
  }catch(e){ return false; }
}
function currentUser(){
  try{ var s=JSON.parse(localStorage.getItem(AUTH_KEY)||'null'); return s?s.u:null; }catch(e){ return null; }
}
function isDev(){ return currentUser()===DEV_USER; }

function doLogin(user,pass){
  var users=initUsers();
  if(!users[user]) return false;
  if(!users[user].active) return 'disabled';
  if(users[user].pass!==hashSimple(pass)) return false;
  localStorage.setItem(AUTH_KEY,JSON.stringify({u:user,t:hashSimple(user+users[user].pass)}));
  users[user].lastLogin=Date.now();
  saveUsers(users);
  // Capture IP and device info, post to sync
  GM_xmlhttpRequest({
    method:'GET', url:'https://api.ipify.org?format=json',
    onload:function(r){
      var ip='unknown';
      try{ ip=JSON.parse(r.responseText).ip; }catch(e){}
      var payload=JSON.stringify({
        user:user, action:'login', ts:Date.now(),
        ip:ip,
        ua:navigator.userAgent.slice(0,120),
        screen:screen.width+'x'+screen.height,
        lang:navigator.language
      });
      GM_xmlhttpRequest({method:'POST',url:SYNC_TOPIC,headers:{'Content-Type':'application/json','Title':'ebm-event','X-Tags':'key'},data:payload,onerror:function(){}});
    },
    onerror:function(){
      // Post without IP if lookup fails
      syncPost(user,'login');
    }
  });
  try{
    var log=JSON.parse(localStorage.getItem(LOG_KEY)||'[]');
    log.unshift({ts:Date.now(),actor:user,action:'login'});
    if(log.length>200) log=log.slice(0,200);
    localStorage.setItem(LOG_KEY,JSON.stringify(log));
  }catch(e){}
  return true;
}
function doLogout(){
  var u=currentUser(); if(u) logAction(u,'logout');
  localStorage.removeItem(AUTH_KEY);
  location.reload();
}

// ── Login portal ──────────────────────────────────────────────────────────────
if(!isLoggedIn()){
  initUsers();
  var ls=document.createElement('style');
  ls.textContent=`
    #ebm-lp{position:fixed;inset:0;background:linear-gradient(135deg,#0a0a1a 0%,#111827 100%);z-index:2147483647;display:flex;align-items:center;justify-content:center;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;}
    #ebm-lp-box{background:#fff;border-radius:20px;padding:34px 30px 28px;width:310px;box-shadow:0 32px 100px rgba(0,0,0,.6);animation:ebm-lp-in .28s cubic-bezier(.34,1.56,.64,1);}
    @keyframes ebm-lp-in{from{opacity:0;transform:scale(.85) translateY(24px)}to{opacity:1;transform:scale(1) translateY(0)}}
    #ebm-lp-box .lp-logo{text-align:center;font-size:34px;margin-bottom:6px;}
    #ebm-lp-box h2{text-align:center;font-size:18px;font-weight:800;color:#111;margin:0 0 3px;}
    #ebm-lp-box .lp-sub{text-align:center;font-size:11px;color:#aaa;margin-bottom:24px;}
    #ebm-lp-box label{display:block;font-size:10px;font-weight:700;color:#666;margin-bottom:4px;text-transform:uppercase;letter-spacing:.05em;}
    #ebm-lp-box input{width:100%;box-sizing:border-box;border:1.5px solid #e5e7eb;border-radius:10px;padding:10px 13px;font-size:13px;font-family:inherit;color:#111;outline:none;margin-bottom:13px;transition:border-color .15s;}
    #ebm-lp-box input:focus{border-color:#1a73e8;box-shadow:0 0 0 3px rgba(26,115,232,.12);}
    #ebm-lp-btn{width:100%;padding:11px;border-radius:10px;border:none;background:linear-gradient(135deg,#1a73e8,#0d47a1);color:#fff;font-size:13px;font-weight:700;cursor:pointer;transition:opacity .15s;}
    #ebm-lp-btn:hover{opacity:.9;}
    #ebm-lp-err{text-align:center;font-size:11px;color:#ef4444;margin-top:9px;min-height:16px;font-weight:600;}
    #ebm-lp-footer{text-align:center;font-size:10px;color:#ccc;margin-top:18px;}
    #ebm-lp-footer span{display:inline-block;background:#f1f5f9;color:#64748b;font-size:9px;font-weight:700;padding:2px 7px;border-radius:20px;letter-spacing:.05em;}
  `;
  document.head.appendChild(ls);
  var lo=document.createElement('div'); lo.id='ebm-lp';
  lo.innerHTML=`<div id="ebm-lp-box">
    <div class="lp-logo">📡</div>
    <h2>eBay Monitor</h2>
    <div class="lp-sub">Private access only</div>
    <label>Username</label>
    <input type="text" id="ebm-lp-user" placeholder="Username" autocomplete="username">
    <label>Password</label>
    <input type="password" id="ebm-lp-pass" placeholder="Password" autocomplete="current-password">
    <button id="ebm-lp-btn">Sign In →</button>
    <div id="ebm-lp-err"></div>
    <div id="ebm-lp-footer"><span>SECURE ACCESS</span></div>
  </div>`;
  document.body.appendChild(lo);
  function tryLogin(){
    var u=document.getElementById('ebm-lp-user').value.trim().toLowerCase();
    var p=document.getElementById('ebm-lp-pass').value;
    var e=document.getElementById('ebm-lp-err');
    if(!u||!p){e.textContent='Enter your username and password.';return;}
    var res=doLogin(u,p);
    if(res===true){ lo.style.transition='opacity .3s';lo.style.opacity='0'; setTimeout(function(){lo.parentNode&&lo.parentNode.removeChild(lo);location.reload();},300); }
    else if(res==='disabled'){ e.textContent='This account has been disabled.'; }
    else{ e.textContent='Incorrect username or password.'; document.getElementById('ebm-lp-pass').value=''; document.getElementById('ebm-lp-pass').focus(); var b=document.getElementById('ebm-lp-box'); b.style.transform='translateX(-10px)'; setTimeout(function(){b.style.transition='transform .35s cubic-bezier(.36,.07,.19,.97)';b.style.transform='translateX(0)';},10); }
  }
  document.getElementById('ebm-lp-btn').addEventListener('click',tryLogin);
  document.getElementById('ebm-lp-pass').addEventListener('keydown',function(e){if(e.key==='Enter')tryLogin();});
  document.getElementById('ebm-lp-user').addEventListener('keydown',function(e){if(e.key==='Enter')document.getElementById('ebm-lp-pass').focus();});
  return;
}

// ── Developer Admin Panel (shown when dev opens settings) ─────────────────────
function openDevPanel(){
  var existing=document.getElementById('ebm-dev-overlay');
  if(existing){ existing.parentNode.removeChild(existing); var es=document.getElementById('ebm-dev-style'); if(es)es.parentNode.removeChild(es); return; }

  var ds=document.createElement('style'); ds.id='ebm-dev-style';
  ds.textContent='@keyframes ebm-dev-in{from{opacity:0;transform:translateY(20px) scale(.95)}to{opacity:1;transform:translateY(0) scale(1)}}#ebm-dev-overlay{position:fixed;inset:0;background:rgba(0,0,0,.75);z-index:2147483650;display:flex;align-items:center;justify-content:center;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;}#ebm-dev-wrap{border-radius:16px;overflow:hidden;width:420px;max-height:88vh;box-shadow:0 32px 100px rgba(0,0,0,.8);animation:ebm-dev-in .2s ease;display:flex;flex-direction:column;}#ebm-dev-head{background:linear-gradient(135deg,#1e3a5f,#0f172a);padding:16px 18px;flex-shrink:0;display:flex;align-items:center;justify-content:space-between;}#ebm-dev-head h3{margin:0;font-size:14px;font-weight:800;color:#fff;}.dev-badge{background:#f59e0b;color:#000;font-size:9px;font-weight:800;padding:2px 7px;border-radius:20px;letter-spacing:.06em;margin-left:8px;}#ebm-dev-close{width:26px;height:26px;border-radius:50%;background:#ef4444;border:none;color:#fff;font-size:13px;cursor:pointer;display:flex;align-items:center;justify-content:center;line-height:1;flex-shrink:0;transition:background .15s;}#ebm-dev-close:hover{background:#dc2626;}#ebm-dev-box{background:#0f172a;color:#e2e8f0;overflow-y:auto;flex:1;}#ebm-dev-box::-webkit-scrollbar{width:4px;}#ebm-dev-box::-webkit-scrollbar-track{background:#0f172a;}#ebm-dev-box::-webkit-scrollbar-thumb{background:#334155;border-radius:4px;}.dev-section{padding:14px 18px;border-bottom:1px solid #1e293b;}.dev-section:last-child{border-bottom:none;}.dev-section h4{font-size:10px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:.07em;margin:0 0 10px;}.dev-stat-row{display:flex;gap:8px;margin-bottom:10px;}.dev-stat{flex:1;background:#1e293b;border-radius:8px;padding:8px 10px;text-align:center;}.dev-stat .sv{font-size:20px;font-weight:800;color:#60a5fa;}.dev-stat .sl{font-size:9px;color:#475569;text-transform:uppercase;letter-spacing:.05em;margin-top:2px;}.dev-user-row{background:#1e293b;border-radius:8px;padding:9px 11px;margin-bottom:6px;}.dev-user-top{display:flex;align-items:center;gap:6px;margin-bottom:3px;}.dev-user-name{font-size:12px;font-weight:700;color:#e2e8f0;flex:1;}.du-role{font-size:9px;font-weight:700;padding:2px 6px;border-radius:10px;}.du-role.dev{background:#f59e0b;color:#000;}.du-role.user{background:#334155;color:#94a3b8;}.du-status{font-size:9px;font-weight:700;padding:2px 6px;border-radius:10px;}.du-status.on{background:#dcfce7;color:#166534;}.du-status.off{background:#fee2e2;color:#991b1b;}.dev-user-last{font-size:9px;color:#475569;margin-bottom:5px;}.dev-user-btns{display:flex;gap:5px;}.dev-btn{padding:4px 9px;border-radius:6px;border:none;font-size:10px;font-weight:700;cursor:pointer;}.dev-btn.red{background:#ef4444;color:#fff;}.dev-btn.grn{background:#22c55e;color:#fff;}.dev-btn.blu{background:#3b82f6;color:#fff;}.dev-btn.ylw{background:#f59e0b;color:#000;}.dev-input{width:100%;box-sizing:border-box;background:#1e293b;border:1px solid #334155;border-radius:8px;padding:8px 10px;font-size:12px;color:#e2e8f0;font-family:inherit;outline:none;margin-bottom:8px;}.dev-input:focus{border-color:#3b82f6;}.dev-input::placeholder{color:#475569;}.dev-row2{display:flex;gap:6px;margin-bottom:8px;}.dev-row2 .dev-input{margin-bottom:0;}.dev-err{font-size:10px;color:#ef4444;min-height:14px;margin-bottom:5px;}.dev-ok{font-size:10px;color:#22c55e;min-height:14px;margin-bottom:5px;}.dev-log-row{font-size:10px;padding:4px 0;border-bottom:1px solid #1e293b;display:flex;gap:8px;}.dev-log-ts{font-size:9px;color:#334155;flex-shrink:0;}.dev-log-actor{color:#60a5fa;font-weight:700;flex-shrink:0;}.dev-log-action{color:#94a3b8;}';
  document.head.appendChild(ds);

  var overlay=document.createElement('div'); overlay.id='ebm-dev-overlay';
  var wrap=document.createElement('div'); wrap.id='ebm-dev-wrap';

  function closePanel(){
    var o=document.getElementById('ebm-dev-overlay'); if(o)o.parentNode.removeChild(o);
    var s=document.getElementById('ebm-dev-style'); if(s)s.parentNode.removeChild(s);
  }

  function buildPanel(){
    var users=loadUsers();
    var seen2=[]; try{ seen2=JSON.parse(localStorage.getItem('ebm_seen')||'[]'); }catch(e){}
    var ukeys=Object.keys(users);
    var activeCount=ukeys.filter(function(u){return users[u].active;}).length;
    var box=document.createElement('div'); box.id='ebm-dev-box';
    var head=document.createElement('div'); head.id='ebm-dev-head';
    var htitle=document.createElement('div'); htitle.innerHTML='<h3>Dev Panel</h3><span class="dev-badge">DEVELOPER</span>'; htitle.style.cssText='display:flex;align-items:center;';
    var closeBtn=document.createElement('button'); closeBtn.id='ebm-dev-close'; closeBtn.textContent='\u2715'; closeBtn.addEventListener('click',closePanel);
    head.appendChild(htitle); head.appendChild(closeBtn);

    var stats=document.createElement('div'); stats.className='dev-section';
    stats.innerHTML='<h4>System Overview</h4><div class="dev-stat-row"><div class="dev-stat"><div class="sv">'+ukeys.length+'</div><div class="sl">Users</div></div><div class="dev-stat"><div class="sv">'+activeCount+'</div><div class="sl">Active</div></div><div class="dev-stat"><div class="sv">'+seen2.length+'</div><div class="sl">Seen IDs</div></div><div class="dev-stat"><div class="sv" id="dev-sync-count">…</div><div class="sl">Sync events</div></div></div>';
    var clrSeenBtn=document.createElement('button'); clrSeenBtn.className='dev-btn red'; clrSeenBtn.textContent='Clear seen IDs'; clrSeenBtn.style.marginRight='6px';
    clrSeenBtn.addEventListener('click',function(){ if(confirm('Clear all seen listing IDs?')){localStorage.removeItem('ebm_seen');logAction(DEV_USER,'cleared seen IDs');buildPanel();} });
    var expBtn=document.createElement('button'); expBtn.className='dev-btn blu'; expBtn.textContent='Export log';
    expBtn.addEventListener('click',function(){ var l=[]; try{l=JSON.parse(localStorage.getItem(LOG_KEY)||'[]');}catch(e){} var txt=l.map(function(e){return new Date(e.ts).toISOString()+' ['+e.actor+'] '+e.action;}).join('\n'); var a=document.createElement('a'); a.href='data:text/plain;charset=utf-8,'+encodeURIComponent(txt); a.download='ebm_log.txt'; a.click(); });
    stats.appendChild(clrSeenBtn); stats.appendChild(expBtn); box.appendChild(stats);

    var usersSection=document.createElement('div'); usersSection.className='dev-section';
    usersSection.innerHTML='<h4>User Accounts ('+ukeys.length+')</h4>';
    var usersList=document.createElement('div'); usersList.id='dev-users-list';
    usersList.innerHTML='<div style="font-size:10px;color:#475569;padding:4px 0;">Loading live data…</div>';
    usersSection.appendChild(usersList); box.appendChild(usersSection);

    var createSection=document.createElement('div'); createSection.className='dev-section';
    createSection.innerHTML='<h4>Create New Account</h4>';
    var r1=document.createElement('div'); r1.className='dev-row2';
    var nuIn=document.createElement('input'); nuIn.className='dev-input'; nuIn.placeholder='Username'; nuIn.type='text';
    var npIn=document.createElement('input'); npIn.className='dev-input'; npIn.placeholder='Password'; npIn.type='password';
    r1.appendChild(nuIn); r1.appendChild(npIn);
    var ntfyIn=document.createElement('input'); ntfyIn.className='dev-input'; ntfyIn.placeholder='ntfy topic (optional)';
    var cErr=document.createElement('div'); cErr.className='dev-err';
    var cBtn=document.createElement('button'); cBtn.className='dev-btn grn'; cBtn.textContent='+ Create Account'; cBtn.style.cssText='width:100%;padding:7px;font-size:11px;';
    cBtn.addEventListener('click',function(){
      var u=nuIn.value.trim().toLowerCase(),p=npIn.value.trim(),ntfy=ntfyIn.value.trim(); cErr.textContent='';
      if(!u||!p){cErr.textContent='Username and password required.';return;}
      if(u.length<3){cErr.textContent='Must be 3+ chars.';return;}
      if(p.length<4){cErr.textContent='Password must be 4+ chars.';return;}
      var us2=loadUsers(); if(us2[u]){cErr.textContent='"'+u+'" already exists.';return;}
      us2[u]={pass:hashSimple(p),role:'user',created:Date.now(),lastLogin:null,active:true,ntfy:ntfy};
      saveUsers(us2); logAction(DEV_USER,'created '+u);
      nuIn.value=''; npIn.value=''; ntfyIn.value=''; buildPanel();
    });
    createSection.appendChild(r1); createSection.appendChild(ntfyIn); createSection.appendChild(cErr); createSection.appendChild(cBtn);
    box.appendChild(createSection);

    var logSection=document.createElement('div'); logSection.className='dev-section';
    logSection.innerHTML='<h4>Activity Log (all devices)</h4>';
    var logList=document.createElement('div'); logList.id='dev-log-list';
    logList.innerHTML='<div style="font-size:10px;color:#475569;padding:4px 0;">Fetching from sync…</div>';
    logSection.appendChild(logList);
    var clrLogBtn=document.createElement('button'); clrLogBtn.className='dev-btn red'; clrLogBtn.textContent='Clear local log'; clrLogBtn.style.marginTop='8px';
    clrLogBtn.addEventListener('click',function(){ if(!confirm('Clear?')) return; localStorage.removeItem(LOG_KEY); buildPanel(); });
    logSection.appendChild(clrLogBtn); box.appendChild(logSection);

    var pwSection=document.createElement('div'); pwSection.className='dev-section';
    pwSection.innerHTML='<h4>Change My Password</h4>';
    var pw1=document.createElement('input'); pw1.className='dev-input'; pw1.placeholder='New password'; pw1.type='password';
    var pw2=document.createElement('input'); pw2.className='dev-input'; pw2.placeholder='Confirm password'; pw2.type='password';
    var pwErr=document.createElement('div'); pwErr.className='dev-err';
    var pwOk=document.createElement('div'); pwOk.className='dev-ok';
    var pwBtn=document.createElement('button'); pwBtn.className='dev-btn blu'; pwBtn.textContent='Change Password'; pwBtn.style.cssText='width:100%;padding:7px;font-size:11px;';
    pwBtn.addEventListener('click',function(){
      pwErr.textContent=''; pwOk.textContent='';
      if(!pw1.value||pw1.value.length<4){pwErr.textContent='Must be 4+ chars.';return;}
      if(pw1.value!==pw2.value){pwErr.textContent='Do not match.';return;}
      var us2=loadUsers(); us2[DEV_USER].pass=hashSimple(pw1.value); saveUsers(us2);
      logAction(DEV_USER,'changed own password'); pwOk.textContent='\u2713 Updated.'; pw1.value=''; pw2.value='';
    });
    pwSection.appendChild(pw1); pwSection.appendChild(pw2); pwSection.appendChild(pwErr); pwSection.appendChild(pwOk); pwSection.appendChild(pwBtn);
    box.appendChild(pwSection);

    wrap.innerHTML='';
    wrap.appendChild(head); wrap.appendChild(box);
    overlay.innerHTML=''; overlay.appendChild(wrap);

    // Fetch cross-device events from ntfy sync channel
    syncFetch(function(events){
      var sc=document.getElementById('dev-sync-count'); if(sc) sc.textContent=events.length;

      // Build per-user data from sync events
      var lastLoginMap={}, lastIPMap={}, lastUAMap={}, lastScreenMap={};
      events.forEach(function(e){
        if(e.action==='login' && (!lastLoginMap[e.user]||e.ts>lastLoginMap[e.user])){
          lastLoginMap[e.user]=e.ts;
          if(e.ip) lastIPMap[e.user]=e.ip;
          if(e.ua) lastUAMap[e.user]=e.ua;
          if(e.screen) lastScreenMap[e.user]=e.screen;
        }
      });

      // Render user rows with live data
      var ul=document.getElementById('dev-users-list'); if(!ul) return;
      ul.innerHTML='';
      var users2=loadUsers();
      Object.keys(users2).forEach(function(u){
        var info=users2[u]; var isdev2=u===DEV_USER;
        var llTs=lastLoginMap[u]||info.lastLogin;
        var ll=llTs?new Date(llTs).toLocaleString([],{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}):'Never';
        var liveTag=lastLoginMap[u]?'<span style="font-size:8px;background:#22c55e;color:#fff;padding:1px 5px;border-radius:8px;margin-left:4px;">LIVE</span>':'';
        var ip=lastIPMap[u]||'—';
        var ua=lastUAMap[u]||'—';
        var screen2=lastScreenMap[u]||'—';
        // Parse browser/OS from UA
        var browser='Unknown';
        if(ua!=='—'){
          if(/Edg\//.test(ua)) browser='Edge';
          else if(/Chrome\//.test(ua)) browser='Chrome';
          else if(/Firefox\//.test(ua)) browser='Firefox';
          else if(/Safari\//.test(ua)) browser='Safari';
          var os='';
          if(/Windows/.test(ua)) os=' · Windows';
          else if(/Mac OS X/.test(ua)) os=' · macOS';
          else if(/Android/.test(ua)) os=' · Android';
          else if(/iPhone|iPad/.test(ua)) os=' · iOS';
          else if(/Linux/.test(ua)) os=' · Linux';
          browser+=os;
        }
        var row=document.createElement('div'); row.className='dev-user-row';
        var top=document.createElement('div'); top.className='dev-user-top';
        top.innerHTML='<span class="dev-user-name">'+u+'</span><span class="du-role '+(isdev2?'dev':'user')+'">'+(isdev2?'DEV':'USER')+'</span><span class="du-status '+(info.active?'on':'off')+'">'+(info.active?'Active':'Disabled')+'</span>';
        var infoDiv=document.createElement('div'); infoDiv.style.cssText='font-size:9px;color:#475569;margin-bottom:5px;line-height:1.7;';
        infoDiv.innerHTML=
          '<b style="color:#64748b;">Last login:</b> '+ll+liveTag+'<br>'+
          '<b style="color:#64748b;">IP:</b> '+ip+'<br>'+
          '<b style="color:#64748b;">Browser:</b> '+browser+'<br>'+
          '<b style="color:#64748b;">Screen:</b> '+screen2;
        row.appendChild(top); row.appendChild(infoDiv);
        if(!isdev2){
          var btns=document.createElement('div'); btns.className='dev-user-btns';
          var togBtn=document.createElement('button'); togBtn.className='dev-btn '+(info.active?'red':'grn'); togBtn.textContent=info.active?'Disable':'Enable';
          (function(un){togBtn.addEventListener('click',function(){var us3=loadUsers();us3[un].active=!us3[un].active;saveUsers(us3);logAction(DEV_USER,(us3[un].active?'enabled':'disabled')+' '+un);buildPanel();});})(u);
          var rstBtn=document.createElement('button'); rstBtn.className='dev-btn ylw'; rstBtn.textContent='Reset pw';
          (function(un){rstBtn.addEventListener('click',function(){var np=prompt('New pw for "'+un+'":');if(!np||!np.trim())return;var us3=loadUsers();us3[un].pass=hashSimple(np.trim());saveUsers(us3);logAction(DEV_USER,'reset pw for '+un);alert('Done.');});})(u);
          var delBtn=document.createElement('button'); delBtn.className='dev-btn red'; delBtn.textContent='Delete';
          (function(un){delBtn.addEventListener('click',function(){if(!confirm('Delete "'+un+'"?'))return;var us3=loadUsers();delete us3[un];saveUsers(us3);logAction(DEV_USER,'deleted '+un);buildPanel();});})(u);
          btns.appendChild(togBtn); btns.appendChild(rstBtn); btns.appendChild(delBtn); row.appendChild(btns);
        }
        ul.appendChild(row);
      });

      // Render log from ntfy (cross-device) — include IP in log rows
      var ll2=document.getElementById('dev-log-list'); if(!ll2) return;
      ll2.innerHTML='';
      if(!events.length){
        var emp=document.createElement('div'); emp.style.cssText='font-size:10px;color:#334155;padding:4px 0;'; emp.textContent='No activity yet.'; ll2.appendChild(emp);
      } else {
        events.slice(0,60).forEach(function(e){
          var r=document.createElement('div'); r.className='dev-log-row';
          var ts=document.createElement('span'); ts.className='dev-log-ts'; ts.textContent=new Date(e.ts).toLocaleString([],{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
          var actor=document.createElement('span'); actor.className='dev-log-actor'; actor.textContent=e.user||e.actor||'?';
          var action=document.createElement('span'); action.className='dev-log-action'; action.textContent=e.action+(e.ip?' ('+e.ip+')':'');
          r.appendChild(ts); r.appendChild(actor); r.appendChild(action); ll2.appendChild(r);
        });
      }
    });
  }
  buildPanel();
  document.body.appendChild(overlay);
  overlay.addEventListener('click',function(e){ if(e.target===overlay) closePanel(); });
}


// ── Config ────────────────────────────────────────────────────────────────────
var NTFY_TOPIC = 'https://ntfy.sh/claude-sarkisen-ebaymonster1000';
var POLL_MS    = 8000;

// ── Search URL helpers ────────────────────────────────────────────────────────
function buildUrls() {
  var base = new URL(window.location.href);
  ['LH_BIN','LH_Auction','_sop','_ipg','LH_Sold','LH_Complete'].forEach(function(p){ base.searchParams.delete(p); });
  base.searchParams.set('_sop','10');
  base.searchParams.set('_ipg','60');
  base.searchParams.set('LH_BIN','1');
  base.searchParams.set('LH_Sold','0');
  base.searchParams.set('LH_Complete','0');
  var bin = base.toString();
  base.searchParams.delete('LH_BIN');
  base.searchParams.delete('LH_Sold');
  base.searchParams.delete('LH_Complete');
  base.searchParams.set('LH_Auction','1');
  base.searchParams.set('LH_BO','1');
  base.searchParams.set('_sop','1');
  var auction = base.toString();
  return { bin:bin, auction:auction };
}
function getKW() {
  var p = new URLSearchParams(window.location.search);
  return decodeURIComponent((p.get('_nkw')||p.get('q')||'items').replace(/\+/g,' '));
}

var U = buildUrls();
var SEARCH = U.bin, SEARCH_AUCTION = U.auction, SEARCH_KW = getKW();

// ── State ─────────────────────────────────────────────────────────────────────
var seen = (function(){
  try {
    var arr = JSON.parse(localStorage.getItem('ebm_seen')||'[]');
    return new Set(arr);
  } catch(e){ return new Set(); }
})();
var baseline = seen.size > 0; // already have data — skip re-baseline
var totalNew = 0, checks = 0;
// Show existing tracking count immediately if we have persisted seen IDs
if(seen.size > 0) {
  setTimeout(function(){
    var el = document.getElementById('ebm-track');
    if(el) el.textContent = seen.size;
    var st = document.getElementById('ebm-status');
    if(st) st.textContent = 'watching ' + seen.size;
  }, 100);
}

function persistSeen(){
  try {
    var arr = Array.from(seen);
    // Keep only the most recent 2000 IDs
    if(arr.length > 2000) arr = arr.slice(arr.length - 2000);
    localStorage.setItem('ebm_seen', JSON.stringify(arr));
  } catch(e){}
}
var binListings = [];
var soundOn = false, muted = false, actx = null, volume = 0.4;
var listOpen = true, calcOpen = false, themeOpen = false;
var filterMode = localStorage.getItem('ebm_filter') || 'all';
var screenFlash = localStorage.getItem('ebm_screenflash') === 'true';
var searchQuery = '';
var savedListings = (function(){ try{ return JSON.parse(localStorage.getItem('ebm_saved')||'[]'); }catch(e){ return []; } })();
var blockedSellers = (function(){ try{ return JSON.parse(localStorage.getItem('ebm_blocked')||'[]'); }catch(e){ return []; } })();
var unseenCount = 0;
var activeTab = 'bin';
var auctionSeen = new Set(), auctionOnlyIds = new Set(), auctionBaseline = false;
var auctionItems = {}, snipeQueue = {}, auctionAutoSnipe = false, auctionTimer = null;
var lbImgs=[], lbIdx=0, lbScale=1, lbX=0, lbY=0, lbX0=0, lbY0=0, lbDrag=false;
var pollTimer = null, lastPoll = 0, speedGen = 0;
var SPEED_STEPS=[30000,20000,15000,8000,5000,3000,1000];
var SPEED_LABELS=['30s','20s','15s','8s','5s','3s','1s'];

// ── Theme helpers ─────────────────────────────────────────────────────────────
function getAccent() {
  try{ var t=JSON.parse(localStorage.getItem('ebm_theme')||'{}'); return t.ac||'#1a73e8'; }catch(e){ return '#1a73e8'; }
}
function getShadow() {
  try{ var t=JSON.parse(localStorage.getItem('ebm_theme')||'{}'); var gs=parseInt(t.gs)||0; if(gs>0) return '0 0 '+gs+'px '+Math.round(gs/2)+'px '+t.gc+', 0 8px 32px rgba(0,0,0,.18)'; }catch(e){}
  return '0 8px 32px rgba(0,0,0,.18)';
}

// ── CSS ───────────────────────────────────────────────────────────────────────
var style = document.createElement('style');
style.textContent = `
#ebm{position:fixed;bottom:18px;right:18px;z-index:2147483647;width:330px;background:#fff;border:1.5px solid #ccc;border-radius:14px;overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;font-size:13px;color:#111;box-shadow:0 8px 32px rgba(0,0,0,.18);transition:box-shadow .25s;}
#ebm-head{background:#1a73e8;padding:8px 12px;display:flex;align-items:center;justify-content:space-between;cursor:pointer;user-select:none;}
#ebm-head-left{display:flex;flex-direction:column;gap:1px;}
#ebm-head-title{font-weight:700;font-size:12px;color:#fff;}
#ebm-status{font-size:10px;color:rgba(255,255,255,.7);}
#ebm-gear{background:none;border:none;color:rgba(255,255,255,.75);font-size:15px;cursor:pointer;padding:0;line-height:1;}
#ebm-gear:hover{color:#fff;}
#ebm-badge{display:none;background:#ef4444;color:#fff;font-size:10px;font-weight:800;min-width:18px;height:18px;border-radius:9px;padding:0 5px;align-items:center;justify-content:center;text-align:center;box-shadow:0 2px 6px rgba(0,0,0,.4);line-height:18px;pointer-events:none;animation:ebm-badge-pop .2s cubic-bezier(.34,1.56,.64,1);}
#ebm-toast{position:fixed;bottom:88px;right:18px;background:#1f2937;color:#fff;font-size:11px;font-weight:600;padding:7px 13px;border-radius:8px;z-index:2147483647;opacity:0;transition:opacity .2s;pointer-events:none;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;user-select:none;}
#ebm-toast.show{opacity:1;}
@keyframes ebm-badge-pop{from{transform:scale(0)}to{transform:scale(1)}}
#ebm-body{display:block;background:#ffffff;position:relative;z-index:1;}
#ebm-tabs{display:flex;border-bottom:2px solid #f0f0f0;}
.etab{flex:1;padding:6px 0;font-size:9.5px;font-weight:700;cursor:pointer;border:none;background:#fafafa;color:#bbb;text-align:center;border-bottom:2px solid transparent;margin-bottom:-2px;transition:color .12s,border-color .12s;user-select:none;}
#ebm-panel-bin,#ebm-panel-auction,#ebm-panel-saved,#ebm-panel-suggested{display:none;}
#ebm-panel-bin.active,#ebm-panel-auction.active,#ebm-panel-saved.active,#ebm-panel-suggested.active{display:block;}
#ebm-stats{display:flex;border-bottom:1px solid #f0f0f0;}
.est{flex:1;padding:7px 6px;text-align:center;border-right:1px solid #f0f0f0;}
.est:last-child{border-right:none;}
.esv{font-size:19px;font-weight:800;line-height:1;}
.esl{font-size:9px;color:#ccc;text-transform:uppercase;letter-spacing:.05em;margin-top:2px;}
#ebm-toolbar{display:flex;gap:5px;margin:8px 10px 0;align-items:center;}
#ebm-snd{flex:1;padding:5px 8px;border-radius:7px;border:1px solid #ffc107;background:#fff8e1;color:#7a5800;font-size:11px;font-weight:700;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
#ebm-flash-btn,#ebm-calc-btn{padding:5px 7px;border-radius:7px;border:1px solid #e5e7eb;background:#f9fafb;color:#555;font-size:14px;cursor:pointer;line-height:1;flex-shrink:0;}
#ebm-flash-btn.on{background:#fef9c3;border-color:#fde047;color:#854d0e;}
#ebm-vol-row{display:flex;align-items:center;gap:7px;margin:5px 10px 0;}
#ebm-vol-lbl{font-size:11px;color:#ccc;flex-shrink:0;}
#ebm-vol{flex:1;cursor:pointer;accent-color:#1a73e8;margin:0;height:3px;}
#ebm-calc{display:none;margin:6px 10px;padding:9px;background:#f9fafb;border-radius:8px;border:1px solid #f0f0f0;}
#ebm-calc label{font-size:10px;color:#999;display:block;margin-bottom:2px;}
#ebm-calc input{width:100%;box-sizing:border-box;border:1px solid #e5e7eb;border-radius:5px;padding:4px 7px;font-size:12px;margin-bottom:5px;}
#ebm-calc-result{font-size:13px;font-weight:700;text-align:center;padding:5px;border-radius:6px;background:#fff;border:1px solid #f0f0f0;min-height:26px;}
#ebm-filter{display:flex;margin:7px 10px 0;border-radius:7px;overflow:hidden;border:1px solid #e5e7eb;}
.efb{flex:1;padding:4px 0;font-size:11px;font-weight:700;cursor:pointer;border:none;background:#f9fafb;color:#aaa;text-align:center;}
#ebm-search-row{display:flex;align-items:center;gap:5px;margin:6px 10px;}
#ebm-search{flex:1;padding:5px 9px;border-radius:7px;border:1px solid #e5e7eb;font-size:11px;font-family:inherit;color:#111;background:#fff;outline:none;}
#ebm-search-clear{background:none;border:none;color:#ccc;font-size:14px;cursor:pointer;padding:0;line-height:1;flex-shrink:0;display:none;}
#ebm-no-results{padding:8px;font-size:11px;color:#ccc;text-align:center;display:none;}
#ebm-list{max-height:360px;overflow-y:auto;overflow-x:hidden;}
#ebm-list::-webkit-scrollbar{width:3px;}
#ebm-list::-webkit-scrollbar-thumb{background:#e5e7eb;border-radius:3px;}
#ebm-empty{padding:16px;font-size:12px;color:#ccc;text-align:center;}
.ecard-wrap{position:relative;overflow:hidden;}
.ecard-save-bg{position:absolute;inset:0;background:#22c55e;display:flex;align-items:center;padding-left:18px;font-size:15px;font-weight:700;color:#fff;opacity:0;pointer-events:none;z-index:0;}
.ecard-block-bg{position:absolute;inset:0;background:#ef4444;display:flex;align-items:center;justify-content:flex-end;padding-right:18px;font-size:15px;font-weight:700;color:#fff;opacity:0;pointer-events:none;z-index:0;text-shadow:0 0 4px rgba(0,0,0,.5),0 1px 3px rgba(0,0,0,.4);letter-spacing:.02em;}
.ecard{position:relative;z-index:1;background:#fff;padding:9px 10px;border-bottom:1px solid #f5f5f5;animation:ein .15s ease;cursor:grab;touch-action:pan-y;user-select:none;}
.ecard:last-child{border-bottom:none;}
.ecard.swiping{cursor:grabbing;}
.ecard.saved-flash{background:#f0fdf4;transition:background .4s;}
.erow{display:flex;gap:8px;align-items:flex-start;}
.eimgwrap{position:relative;flex-shrink:0;width:60px;}
.eimg{width:60px;height:60px;object-fit:cover;border-radius:7px;border:1px solid #f0f0f0;cursor:pointer;display:block;}
.eexp{position:absolute;bottom:2px;right:2px;width:15px;height:15px;border-radius:3px;background:rgba(0,0,0,.5);color:#fff;font-size:8px;display:flex;align-items:center;justify-content:center;cursor:pointer;border:none;padding:0;}
.ebody{flex:1;min-width:0;}
.etitle{font-weight:600;font-size:11.5px;line-height:1.35;margin-bottom:3px;color:#111;}
.emeta{display:flex;align-items:center;gap:5px;}
.eprice{font-size:12px;color:#0a5c9e;font-weight:700;}
.eopen{margin-left:auto;font-size:10.5px;font-weight:700;color:#fff!important;background:#1a73e8;border-radius:5px;padding:3px 8px;text-decoration:none;white-space:nowrap;}
.etime{font-size:9.5px;color:#ddd;margin-top:3px;}
.enew{display:inline-block;background:#fef9c3;border:1px solid #fde047;color:#854d0e;font-size:9.5px;font-weight:700;border-radius:4px;padding:1px 5px;margin-bottom:3px;}
.eactions{display:flex;gap:4px;margin-top:5px;}
.eactions button,.eactions a{flex:1;padding:4px 0;border-radius:6px;font-size:10.5px;font-weight:700;cursor:pointer;border:1px solid #e5e7eb;background:#f9fafb;color:#555;text-align:center;text-decoration:none;white-space:nowrap;}
.eact-msg{border-color:#86efac!important;background:#f0fdf4!important;color:#166534!important;}
.eact-buy{border-color:#f59e0b!important;background:#fffbeb!important;color:#92400e!important;}
.eact-buy.buying{background:#f59e0b!important;border-color:#f59e0b!important;color:#fff!important;}
.eact-buy.done{background:#22c55e!important;border-color:#22c55e!important;color:#fff!important;}
.eact-buy.err{background:#fee2e2!important;border-color:#f87171!important;color:#991b1b!important;}
.eact-rm{border-color:#fca5a5!important;background:#fff5f5!important;color:#991b1b!important;}
.eactions button:disabled{opacity:.5;cursor:wait;}
.emsgbox{display:none;margin-top:5px;}
.emsgtxt{width:100%;box-sizing:border-box;border:1px solid #e5e7eb;border-radius:6px;font-size:10.5px;padding:5px;resize:vertical;min-height:60px;font-family:inherit;color:#111;}
.emsgsend{display:block;width:100%;margin-top:3px;padding:4px;border-radius:6px;border:1px solid #86efac;background:#22c55e;color:#fff;font-size:10.5px;font-weight:700;cursor:pointer;}
#ebm-panel-auction #ebm-auction-toolbar{display:flex;align-items:center;gap:5px;margin:7px 10px;}
#ebm-autosnipe-btn{flex:1;padding:5px;border-radius:7px;border:1px solid #fca5a5;background:#fff5f5;color:#991b1b;font-size:11px;font-weight:700;cursor:pointer;}
#ebm-autosnipe-btn.on{background:#dc2626;border-color:#dc2626;color:#fff;}
#ebm-auction-refresh{padding:5px 7px;border-radius:7px;border:1px solid #e5e7eb;background:#f9fafb;color:#555;font-size:13px;cursor:pointer;line-height:1;}
#ebm-snipe-queue{margin:0 10px 5px;padding:6px 9px;border-radius:7px;background:#fef3c7;border:1px solid #fcd34d;font-size:10px;color:#92400e;display:none;line-height:1.5;}
#ebm-snipe-queue strong{display:block;margin-bottom:1px;font-size:10.5px;}
#ebm-auction-list{max-height:380px;overflow-y:auto;overflow-x:hidden;}
#ebm-auction-list::-webkit-scrollbar{width:3px;}
#ebm-auction-list::-webkit-scrollbar-thumb{background:#e5e7eb;border-radius:3px;}
#ebm-auction-empty{padding:14px;font-size:12px;color:#ccc;text-align:center;}
.eacard{padding:9px 10px;border-bottom:1px solid #f5f5f5;animation:ein .15s ease;}
.eacard:last-child{border-bottom:none;}
.eacountdown{font-size:10.5px;font-weight:700;padding:2px 6px;border-radius:4px;background:#fee2e2;color:#991b1b;margin-bottom:3px;display:inline-block;}
.eacountdown.urgent{background:#dc2626;color:#fff;animation:eapulse .7s infinite;}
.eacountdown.done{background:#f0f0f0;color:#aaa;}
@keyframes eapulse{0%,100%{opacity:1}50%{opacity:.5}}
.eabid{font-size:11px;color:#059669;font-weight:600;}
.easnipe-row{display:flex;gap:4px;margin-top:5px;}
.easnipe-btn{flex:1;padding:4px;border-radius:6px;border:1px solid #fca5a5;background:#fff5f5;color:#991b1b;font-size:10.5px;font-weight:700;cursor:pointer;}
.easnipe-btn.armed{background:#dc2626;border-color:#dc2626;color:#fff;}
.easnipe-btn.fired{background:#9ca3af;border-color:#9ca3af;color:#fff;cursor:default;}
.easnipe-cancel{padding:4px 7px;border-radius:6px;border:1px solid #e5e7eb;background:#f9fafb;color:#666;font-size:10.5px;cursor:pointer;display:none;}
.easnipe-info{font-size:9.5px;color:#aaa;margin-top:2px;}
#ebm-panel-saved #ebm-saved-list{max-height:380px;overflow-y:auto;overflow-x:hidden;}
#ebm-panel-saved #ebm-saved-list::-webkit-scrollbar{width:3px;}
#ebm-panel-saved #ebm-saved-list::-webkit-scrollbar-thumb{background:#e5e7eb;border-radius:3px;}
.escard{padding:9px 10px;border-bottom:1px solid #f5f5f5;animation:ein .15s ease;}
.escard:last-child{border-bottom:none;}
.escard-saved-at{font-size:9.5px;color:#ddd;margin-top:2px;}
#ebm-saved-clear{display:block;width:calc(100% - 20px);margin:0 10px 10px;padding:5px;border-radius:7px;border:1px solid #fca5a5;background:#fff5f5;color:#991b1b;font-size:11px;font-weight:700;cursor:pointer;}
#ebm-screen-flash{display:none;position:fixed;inset:0;z-index:2147483645;pointer-events:none;}
#ebm-overlay{display:none;position:fixed;inset:0;background:rgba(0,0,0,.4);z-index:2147483648;}
#ebm-theme{display:none;position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);width:315px;background:#fff;border-radius:14px;border:1px solid #e5e7eb;box-shadow:0 20px 60px rgba(0,0,0,.2);padding:16px;z-index:2147483649;max-height:88vh;overflow-y:auto;}
#ebm-theme-close{position:absolute;top:10px;right:10px;background:none;border:none;font-size:15px;cursor:pointer;color:#bbb;padding:2px 6px;border-radius:5px;}
#ebm-theme-close:hover{background:#f5f5f5;color:#333;}
#ebm-theme h4{font-size:10px;font-weight:700;color:#aaa;margin:0 0 8px;text-transform:uppercase;letter-spacing:.06em;}
.eth-row{display:flex;align-items:center;gap:7px;margin-bottom:7px;}
.eth-lbl{font-size:10.5px;color:#777;width:110px;flex-shrink:0;}
.eth-color{width:30px;height:22px;border-radius:4px;border:1px solid #e5e7eb;padding:0;cursor:pointer;flex-shrink:0;}
.eth-range{flex:1;cursor:pointer;accent-color:#1a73e8;margin:0;}
.eth-val{font-size:9.5px;color:#aaa;min-width:30px;text-align:right;flex-shrink:0;}
.eth-swatches{display:flex;gap:4px;flex-wrap:wrap;margin-bottom:9px;}
.eth-swatch{width:20px;height:20px;border-radius:4px;cursor:pointer;border:2px solid transparent;}
.eth-swatch:hover{box-shadow:0 0 0 2px #aaa;}
.eth-apply{display:block;width:100%;padding:6px;border-radius:7px;border:none;background:#1a73e8;color:#fff;font-size:12px;font-weight:700;cursor:pointer;}
.eth-reset{display:block;width:100%;padding:5px;border-radius:7px;border:1px solid #e5e7eb;background:#fff;color:#aaa;font-size:11px;cursor:pointer;margin-top:5px;}
#ebm-buy-modal{display:none;position:fixed;inset:0;z-index:2147483649;align-items:center;justify-content:center;background:rgba(0,0,0,.5);}
#ebm-buy-modal.show{display:flex;}
#ebm-buy-box{background:#fff;border-radius:14px;padding:20px;width:270px;box-shadow:0 20px 60px rgba(0,0,0,.3);font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;}
#ebm-buy-box h3{font-size:13px;font-weight:700;margin:0 0 7px;color:#111;}
.ebm-buy-title{font-size:11.5px;color:#555;margin-bottom:10px;line-height:1.4;}
.ebm-buy-price{font-size:22px;font-weight:800;color:#0a5c9e;margin-bottom:14px;}
.ebm-buy-warn{font-size:10px;color:#bbb;margin-bottom:12px;line-height:1.4;}
#ebm-buy-confirm{width:100%;padding:9px;border-radius:8px;border:none;background:#22c55e;color:#fff;font-size:13px;font-weight:700;cursor:pointer;margin-bottom:5px;}
#ebm-buy-cancel{width:100%;padding:6px;border-radius:8px;border:1px solid #e5e7eb;background:#fff;color:#aaa;font-size:11px;cursor:pointer;}
#ebm-lb{display:none;position:fixed;inset:0;background:rgba(0,0,0,.92);z-index:2147483648;align-items:center;justify-content:center;overflow:hidden;}
#ebm-lb-img{max-width:82vw;max-height:84vh;border-radius:8px;box-shadow:0 8px 40px rgba(0,0,0,.6);transform-origin:center;transition:transform .12s;cursor:grab;user-select:none;}
#ebm-lb-img.dragging{cursor:grabbing;transition:none;}
#ebm-lb-prev,#ebm-lb-next{position:absolute;top:50%;transform:translateY(-50%);background:rgba(255,255,255,.12);border:none;color:#fff;font-size:26px;cursor:pointer;padding:10px 15px;border-radius:8px;z-index:2;}
#ebm-lb-prev:hover,#ebm-lb-next:hover{background:rgba(255,255,255,.25);}
#ebm-lb-prev{left:14px;}#ebm-lb-next{right:14px;}
#ebm-lb-close{position:absolute;top:12px;right:12px;background:rgba(255,255,255,.12);border:none;color:#fff;font-size:17px;cursor:pointer;padding:5px 10px;border-radius:6px;}
#ebm-lb-zoom{position:absolute;bottom:12px;right:12px;display:flex;gap:5px;}
#ebm-lb-zoom button{background:rgba(255,255,255,.12);border:none;color:#fff;font-size:15px;cursor:pointer;padding:4px 9px;border-radius:5px;}
#ebm-lb-counter{position:absolute;bottom:12px;left:50%;transform:translateX(-50%);color:rgba(255,255,255,.6);font-size:11px;font-family:inherit;}
@keyframes ein{from{opacity:0;transform:translateY(-3px)}to{opacity:1;transform:translateY(0)}}
`;
document.head.appendChild(style);

// ── Panel HTML ────────────────────────────────────────────────────────────────
var panel = document.createElement('div');
panel.id = 'ebm';
panel.innerHTML = `
  <div id="ebm-head">
    <div id="ebm-head-left">
      <span id="ebm-head-title">📡 ${getKW()}</span>
      <span id="ebm-status">starting…</span>
    </div>
    <div style="display:flex;align-items:center;gap:7px;position:relative;z-index:1;">
      <div id="ebm-badge">0</div>
      <button id="ebm-gear">⚙</button>
    </div>
  </div>
  <div id="ebm-body">
    <div id="ebm-tabs">
      <button class="etab" id="ebm-tab-bin">🛒 BIN</button>
      <button class="etab" id="ebm-tab-auction">🔨 Auctions</button>
      <button class="etab" id="ebm-tab-saved">🔖 Saved</button>
      <button class="etab" id="ebm-tab-suggested">✨ For You</button>
    </div>
    <div id="ebm-panel-bin">
      <div id="ebm-stats">
        <div class="est"><div class="esv" id="ebm-new">0</div><div class="esl">New</div></div>
        <div class="est"><div class="esv" id="ebm-track">—</div><div class="esl">Tracking</div></div>
        <div class="est"><div class="esv" id="ebm-chk">0</div><div class="esl">Checks</div></div>
      </div>
      <div id="ebm-toolbar">
        <button id="ebm-snd">🔇 Unlock sound</button>
        <button id="ebm-flash-btn">⚡</button>
        <button id="ebm-calc-btn">🧮</button>
      </div>
      <div id="ebm-vol-row"><span id="ebm-vol-lbl">🔈</span><input type="range" id="ebm-vol" min="0" max="100" value="40"></div>
      <div id="ebm-calc">
        <label>Cost ($)</label><input type="number" id="ebm-c1" placeholder="e.g. 10.00" step="0.01">
        <label>Sell ($)</label><input type="number" id="ebm-c2" placeholder="e.g. 25.00" step="0.01">
        <div id="ebm-calc-result">Enter values above</div>
      </div>
      <div id="ebm-filter">
        <button class="efb" id="ebm-f-all">All</button>
        <button class="efb" id="ebm-f-lots">Bulk/Lots</button>
        <button class="efb" id="ebm-f-new">New sellers</button>
      </div>
      <div id="ebm-search-row">
        <input type="text" id="ebm-search" placeholder="🔍 Search listings…">
        <button id="ebm-search-clear">✕</button>
      </div>
      <div id="ebm-no-results">No listings match your search.</div>
      <div id="ebm-list"><div id="ebm-empty">Waiting for new listings…</div></div>
    </div>
    <div id="ebm-panel-auction">
      <div id="ebm-auction-toolbar">
        <button id="ebm-autosnipe-btn">🎯 Auto-Snipe: OFF</button>
        <button id="ebm-auction-refresh">↺</button>
      </div>
      <div id="ebm-snipe-queue"><strong>⏳ Snipe Queue</strong><span id="ebm-snipe-queue-list"></span></div>
      <div id="ebm-auction-list"><div id="ebm-auction-empty">Switch to this tab to load auctions.</div></div>
    </div>
    <div id="ebm-panel-saved">
      <div id="ebm-saved-list"><div style="padding:20px;font-size:12px;color:#ccc;text-align:center;">Swipe a listing right to save it.</div></div>
      <button id="ebm-saved-clear">🗑 Clear all saved</button>
    </div>
    <div id="ebm-panel-suggested">
      <div style="display:flex;align-items:center;gap:6px;margin:8px 10px 0;">
        <button id="ebm-suggested-refresh" style="flex:1;padding:5px;border-radius:7px;border:1px solid #e5e7eb;background:#f9fafb;color:#555;font-size:11px;font-weight:700;cursor:pointer;">↺ Refresh suggestions</button>
      </div>
      <div id="ebm-suggested-status" style="font-size:10px;color:#aaa;text-align:center;padding:4px 10px;display:none;"></div>
      <div id="ebm-suggested-list" style="max-height:380px;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;"><div style="padding:20px;font-size:12px;color:#ccc;text-align:center;">Click refresh to load personalised suggestions.<br><br>Make sure you are logged into eBay in this browser.</div></div>
    </div>
  </div>
`;
document.body.appendChild(panel);
panel.addEventListener('wheel', function(e){ e.stopPropagation(); }, {passive:false});

// Add DEV badge to header if developer is logged in
if(isDev()){
  var devBadge=document.createElement('span');
  devBadge.textContent='DEV';
  devBadge.style.cssText='background:#f59e0b;color:#000;font-size:8px;font-weight:800;padding:1px 5px;border-radius:8px;letter-spacing:.05em;margin-left:5px;vertical-align:middle;position:relative;z-index:1;';
  document.getElementById('ebm-head-title').appendChild(devBadge);
}

// ── Update checker ────────────────────────────────────────────────────────────
var CURRENT_VERSION = '25.0';
var UPDATE_URL = 'https://raw.githubusercontent.com/sarkisen/ebay-monitor/main/ebay-monitor.user.js';
var INSTALL_URL = 'https://raw.githubusercontent.com/sarkisen/ebay-monitor/main/ebay-monitor.user.js';

function checkForUpdate(){
  GM_xmlhttpRequest({
    method:'GET', url:UPDATE_URL+'?_nc='+Date.now(),
    headers:{'Cache-Control':'no-cache'},
    onload:function(resp){
      var match=resp.responseText.match(/@version\s+([\d.]+)/);
      if(!match) return;
      var latest=match[1];
      if(latest!==CURRENT_VERSION){
        showUpdateBadge(latest);
      }
    },
    onerror:function(){}
  });
}

function showUpdateBadge(newVersion){
  var existing=document.getElementById('ebm-update-badge');
  if(existing) return;
  var badge=document.createElement('div');
  badge.id='ebm-update-badge';
  badge.title='Update available: v'+newVersion+' — click to install';
  badge.style.cssText='width:20px;height:20px;border-radius:50%;background:#f59e0b;border:2px solid #fff;box-shadow:0 2px 8px rgba(245,158,11,.6);cursor:pointer;position:relative;z-index:1;display:flex;align-items:center;justify-content:center;animation:ebm-badge-pop .3s cubic-bezier(.34,1.56,.64,1),ebm-update-pulse 2s ease-in-out infinite;flex-shrink:0;';
  badge.innerHTML='<span style="font-size:9px;font-weight:900;color:#000;line-height:1;">↑</span>';
  badge.addEventListener('click',function(e){
    e.stopPropagation();
    if(confirm('Update eBay Monitor to v'+newVersion+'?\n\nTampermonkey will open the install page — click "Update" to apply.')){
      window.open(INSTALL_URL,'_blank');
    }
  });
  // Insert before gear button
  var gearWrapper=document.getElementById('ebm-gear').parentNode;
  gearWrapper.insertBefore(badge,document.getElementById('ebm-gear'));
  // Add pulse animation
  var animStyle=document.getElementById('ebm-update-anim');
  if(!animStyle){
    animStyle=document.createElement('style');
    animStyle.id='ebm-update-anim';
    animStyle.textContent='@keyframes ebm-update-pulse{0%,100%{box-shadow:0 2px 8px rgba(245,158,11,.6)}50%{box-shadow:0 2px 18px rgba(245,158,11,.9),0 0 0 4px rgba(245,158,11,.2)}}';
    document.head.appendChild(animStyle);
  }
  showToast('⬆ Update available: v'+newVersion);
}

// Check for updates on load and every 30 minutes
setTimeout(checkForUpdate, 3000);
setInterval(checkForUpdate, 30*60*1000);

// Standalone elements (always on body so they work from any tab)
var overlay = document.createElement('div'); overlay.id='ebm-overlay'; document.body.appendChild(overlay);
var sfEl    = document.createElement('div'); sfEl.id='ebm-screen-flash'; document.body.appendChild(sfEl);
var toastEl = document.createElement('div'); toastEl.id='ebm-toast'; document.body.appendChild(toastEl);
var toastTimer=null;
function showToast(msg){ toastEl.textContent=msg; toastEl.classList.add('show'); if(toastTimer) clearTimeout(toastTimer); toastTimer=setTimeout(function(){ toastEl.classList.remove('show'); },2200); }

var lbEl = document.createElement('div'); lbEl.id='ebm-lb';
lbEl.innerHTML = '<button id="ebm-lb-prev">&#8249;</button><img id="ebm-lb-img" src="" alt=""><button id="ebm-lb-next">&#8250;</button><button id="ebm-lb-close">&#x2715;</button><div id="ebm-lb-counter"></div><div id="ebm-lb-zoom"><button id="ebm-lb-zout">−</button><button id="ebm-lb-zreset">1:1</button><button id="ebm-lb-zin">+</button></div>';
document.body.appendChild(lbEl);

var buyModal = document.createElement('div'); buyModal.id='ebm-buy-modal';
buyModal.innerHTML = '<div id="ebm-buy-box"><h3>⚡ 1-Click Buy</h3><div class="ebm-buy-title" id="ebm-buy-title"></div><div class="ebm-buy-price" id="ebm-buy-price"></div><div class="ebm-buy-warn">⚠️ This immediately purchases using your eBay session. Cannot be undone.</div><button id="ebm-buy-confirm">✓ Confirm Purchase</button><button id="ebm-buy-cancel">Cancel</button></div>';
document.body.appendChild(buyModal);

var themeEl = document.createElement('div'); themeEl.id='ebm-theme';
themeEl.innerHTML = `
  <button id="ebm-theme-close">&#x2715;</button>
  <h4>UI Customisation</h4>
  <div class="eth-row"><span class="eth-lbl">Header gradient</span><input type="color" class="eth-color" id="eth-hg1" value="#1a73e8"><input type="color" class="eth-color" id="eth-hg2" value="#1a73e8"></div>
  <div class="eth-row"><span class="eth-lbl">Accent colour</span><input type="color" class="eth-color" id="eth-ac" value="#1a73e8"></div>
  <input type="hidden" id="eth-bg" value="#ffffff">
  <div class="eth-row"><span class="eth-lbl">Border colour</span><input type="color" class="eth-color" id="eth-bc" value="#cccccc"></div>
  <div class="eth-row"><span class="eth-lbl">Border width</span><input type="range" class="eth-range" id="eth-bw" min="0" max="6" step="0.5" value="3"><span class="eth-val" id="eth-bw-val">3px</span></div>
  <div class="eth-row"><span class="eth-lbl">Corner radius</span><input type="range" class="eth-range" id="eth-br" min="0" max="24" step="1" value="24"><span class="eth-val" id="eth-br-val">24px</span></div>
  <div class="eth-row"><span class="eth-lbl">Outer glow</span><input type="color" class="eth-color" id="eth-gc" value="#1a73e8"><input type="range" class="eth-range" id="eth-gs" min="0" max="40" step="1" value="0"><span class="eth-val" id="eth-gs-val">0px</span></div>
  <div style="margin-bottom:8px;">
    <div style="font-size:9.5px;color:#ccc;margin-bottom:4px;">Sky &amp; Weather</div>
    <div class="eth-swatches">
      <div class="eth-swatch" style="background:linear-gradient(135deg,#1e3a5f,#0f1f3d)" data-preset="slate" title="Slate — clean default"></div>
      <div class="eth-swatch" style="background:linear-gradient(135deg,#0b0c2a,#1a1040)" data-preset="midnight" title="Midnight — city lights at night"></div>
      <div class="eth-swatch" style="background:linear-gradient(135deg,#064e3b,#0c1a2e)" data-preset="aurora" title="Aurora — northern lights"></div>
      <div class="eth-swatch" style="background:linear-gradient(135deg,#c2410c,#7c2d12)" data-preset="sunrise" title="Sunrise — golden hour sky"></div>
      <div class="eth-swatch" style="background:linear-gradient(135deg,#1d4ed8,#1e3a8a)" data-preset="morning" title="Morning — blue sky with clouds"></div>
      <div class="eth-swatch" style="background:linear-gradient(135deg,#1e293b,#0f172a)" data-preset="storm" title="Storm — dark clouds rolling in"></div>
    </div>
    <div style="font-size:9.5px;color:#ccc;margin-bottom:4px;margin-top:8px;">Nature</div>
    <div class="eth-swatches">
      <div class="eth-swatch" style="background:linear-gradient(135deg,#14532d,#052e16)" data-preset="forest" title="Forest — ancient redwoods"></div>
      <div class="eth-swatch" style="background:linear-gradient(135deg,#0c4a6e,#082f49)" data-preset="ocean" title="Ocean — deep blue water"></div>
      <div class="eth-swatch" style="background:linear-gradient(135deg,#92400e,#451a03)" data-preset="desert" title="Desert — golden sand dunes"></div>
      <div class="eth-swatch" style="background:linear-gradient(135deg,#0369a1,#0c4a6e)" data-preset="glacier" title="Glacier — arctic ice"></div>
    </div>
    <div style="font-size:9.5px;color:#ccc;margin-bottom:4px;margin-top:8px;">Urban &amp; Elemental</div>
    <div class="eth-swatches">
      <div class="eth-swatch" style="background:linear-gradient(135deg,#0f172a,#1e1b4b)" data-preset="city" title="City — skyline after dark"></div>
      <div class="eth-swatch" style="background:linear-gradient(135deg,#4a044e,#1a0030)" data-preset="neon" title="Neon — rain-slicked streets"></div>
      <div class="eth-swatch" style="background:linear-gradient(135deg,#991b1b,#450a0a)" data-preset="lava" title="Lava — volcanic eruption"></div>
      <div class="eth-swatch" style="background:linear-gradient(135deg,#2e1065,#0d0221)" data-preset="galaxy" title="Galaxy — deep space nebula"></div>
      <div class="eth-swatch" style="background:linear-gradient(135deg,#14532d,#052e16)" data-preset="toxic" title="Toxic — circuit board glow"></div>
      <div class="eth-swatch" style="background:linear-gradient(135deg,#881337,#4c0519)" data-preset="rose" title="Rose — garden in bloom"></div>
    </div>
  </div>
  <button class="eth-apply" id="eth-apply">Apply</button>
  <button class="eth-reset" id="eth-reset">Reset to default</button>
  <div style="margin-top:10px;">
    <div style="font-size:10px;color:#aaa;margin-bottom:4px;">Header scene image URL (optional)</div>
    <input type="text" id="eth-scene-url" placeholder="https://picsum.photos/id/1040/660/52" style="width:100%;box-sizing:border-box;border:1px solid #e5e7eb;border-radius:6px;padding:5px 8px;font-size:10px;font-family:inherit;color:#111;">
    <div style="font-size:9.5px;color:#ccc;margin-top:3px;">Presets auto-fill this. Paste any image URL to use a custom scene.</div>
  </div>
  <div style="margin-top:14px;border-top:1px solid #eee;padding-top:12px;">
    <h4 style="margin-bottom:10px;">Monitor Settings</h4>
    <div class="eth-row"><span class="eth-lbl">Refresh speed</span><input type="range" class="eth-range" id="eth-speed" min="0" max="6" step="1" value="3"><span class="eth-val" id="eth-speed-val">8s</span></div>
    <div style="display:flex;justify-content:space-between;font-size:9px;color:#bbb;margin:-4px 0 10px 110px;"><span>Slow</span><span>Fast</span></div>
    <div style="font-size:11px;color:#666;margin-bottom:4px;font-weight:600;">eBay Session Cookie</div>
    <div style="font-size:10px;color:#aaa;margin-bottom:6px;line-height:1.4;">For 1-click Buy. Open eBay → F12 → Application → Cookies → copy the <code style="background:#f5f5f5;padding:1px 3px;border-radius:3px;">s</code> cookie value.</div>
    <input type="password" id="eth-session" placeholder="Paste eBay session cookie…" style="width:100%;box-sizing:border-box;border:1px solid #d1d5db;border-radius:6px;padding:6px 8px;font-size:11px;font-family:inherit;margin-bottom:4px;">
    <button id="eth-session-save" style="width:100%;padding:5px;border-radius:6px;border:1px solid #86efac;background:#f0fdf4;color:#166534;font-size:11px;font-weight:700;cursor:pointer;">Save session</button>
    <div id="eth-session-status" style="font-size:10px;text-align:center;margin-top:4px;color:#aaa;"></div>
    <div style="margin-top:12px;border-top:1px solid #eee;padding-top:10px;">
      <div style="font-size:11px;color:#666;margin-bottom:4px;font-weight:600;">Blocked Sellers</div>
      <div id="eth-blocked-list" style="font-size:10.5px;color:#666;max-height:80px;overflow-y:auto;"></div>
      <button id="eth-clear-blocked" style="width:100%;margin-top:5px;padding:5px;border-radius:6px;border:1px solid #fca5a5;background:#fff5f5;color:#991b1b;font-size:11px;cursor:pointer;font-weight:700;">Clear all blocked sellers</button>
    </div>
    <div style="margin-top:14px;border-top:1px solid #eee;padding-top:12px;">
      <button id="eth-logout" style="width:100%;padding:7px;border-radius:8px;border:1px solid #e5e7eb;background:#f9fafb;color:#666;font-size:11px;font-weight:700;cursor:pointer;">🚪 Sign out</button>
    </div>
  </div>
`
document.body.appendChild(themeEl);

document.getElementById('eth-logout').addEventListener('click', function(){
  if(confirm('Sign out of eBay Monitor?')){ doLogout(); }
});

// ── Tab switching ─────────────────────────────────────────────────────────────
function switchTab(tab) {
  activeTab = tab;
  var accent = getAccent();
  ['bin','auction','saved','suggested'].forEach(function(t) {
    var btn = document.getElementById('ebm-tab-'+t);
    var pnl = document.getElementById('ebm-panel-'+t);
    var on  = t === tab;
    btn.className = 'etab' + (on?' on':'');
    btn.style.color = on ? accent : '#bbb';
    btn.style.borderBottomColor = on ? accent : 'transparent';
    pnl.style.display = on ? 'block' : 'none';
    if (on) pnl.classList.add('active'); else pnl.classList.remove('active');
  });
  if (tab === 'auction' && !auctionBaseline) {
    pollAuctions();
    auctionTimer = setInterval(pollAuctions, 30000);
  } else if (tab !== 'auction' && auctionTimer) {
    clearInterval(auctionTimer); auctionTimer = null;
  }
}
['bin','auction','saved','suggested'].forEach(function(t){
  document.getElementById('ebm-tab-'+t).addEventListener('click', function(){ switchTab(t); });
});
switchTab('bin');

// Header collapse
document.getElementById('ebm-head').addEventListener('click', function(){
  listOpen = !listOpen;
  document.getElementById('ebm-body').style.display = listOpen ? 'block' : 'none';
  if(listOpen){ unseenCount=0; updateBadge(); applyBinFilter(); }
});

function updateBadge(){
  var badge=document.getElementById('ebm-badge');
  if(!badge) return;
  if(unseenCount>0 && !listOpen){ badge.textContent=unseenCount>99?'99+':unseenCount; badge.style.display='flex'; }
  else badge.style.display='none';
}

// ── Theme ─────────────────────────────────────────────────────────────────────
var PRESETS = {
  slate:    {hg1:'#1e3a5f',hg2:'#0f1f3d',ac:'#3b82f6',bg:'#ffffff',bc:'#bfdbfe',gc:'#3b82f6',gs:0, bw:'3',br:'24',scene:''},
  midnight: {hg1:'#0b0c2a',hg2:'#1a1040',ac:'#818cf8',bg:'#ffffff',bc:'#c7d2fe',gc:'#6366f1',gs:16,bw:'3',  br:'24',scene:'https://picsum.photos/id/1040/660/52'},
  aurora:   {hg1:'#064e3b',hg2:'#0c1a2e',ac:'#34d399',bg:'#ffffff',bc:'#6ee7b7',gc:'#10b981',gs:18,bw:'3',  br:'24',scene:'https://picsum.photos/id/858/660/52'},
  sunrise:  {hg1:'#c2410c',hg2:'#7c2d12',ac:'#fb923c',bg:'#ffffff',bc:'#fed7aa',gc:'#f97316',gs:10,bw:'3',br:'24',scene:'https://picsum.photos/id/827/660/52'},
  morning:  {hg1:'#1d4ed8',hg2:'#1e3a8a',ac:'#60a5fa',bg:'#ffffff',bc:'#bfdbfe',gc:'#3b82f6',gs:8, bw:'3',  br:'24',scene:'https://picsum.photos/id/1015/660/52'},
  storm:    {hg1:'#1e293b',hg2:'#0f172a',ac:'#94a3b8',bg:'#ffffff',bc:'#cbd5e1',gc:'#64748b',gs:6, bw:'3',  br:'24',scene:'https://picsum.photos/id/1022/660/52'},
  forest:   {hg1:'#14532d',hg2:'#052e16',ac:'#4ade80',bg:'#ffffff',bc:'#bbf7d0',gc:'#22c55e',gs:8, bw:'3',br:'24',scene:'https://picsum.photos/id/15/660/52'},
  ocean:    {hg1:'#0c4a6e',hg2:'#082f49',ac:'#38bdf8',bg:'#ffffff',bc:'#bae6fd',gc:'#0ea5e9',gs:12,bw:'3',br:'24',scene:'https://picsum.photos/id/1011/660/52'},
  desert:   {hg1:'#92400e',hg2:'#451a03',ac:'#fbbf24',bg:'#ffffff',bc:'#fde68a',gc:'#f59e0b',gs:8, bw:'3',br:'24',scene:'https://picsum.photos/id/452/660/52'},
  glacier:  {hg1:'#0369a1',hg2:'#0c4a6e',ac:'#7dd3fc',bg:'#ffffff',bc:'#bae6fd',gc:'#38bdf8',gs:14,bw:'3',  br:'24',scene:'https://picsum.photos/id/903/660/52'},
  city:     {hg1:'#0f172a',hg2:'#1e1b4b',ac:'#a78bfa',bg:'#ffffff',bc:'#ddd6fe',gc:'#8b5cf6',gs:20,bw:'3',  br:'24',scene:'https://picsum.photos/id/1060/660/52'},
  neon:     {hg1:'#4a044e',hg2:'#1a0030',ac:'#e879f9',bg:'#ffffff',bc:'#f0abfc',gc:'#d946ef',gs:26,bw:'3',  br:'24',scene:'https://picsum.photos/id/1072/660/52'},
  lava:     {hg1:'#991b1b',hg2:'#450a0a',ac:'#f87171',bg:'#ffffff',bc:'#fecaca',gc:'#ef4444',gs:20,bw:'3',  br:'24', scene:'https://picsum.photos/id/1019/660/52'},
  galaxy:   {hg1:'#2e1065',hg2:'#0d0221',ac:'#c084fc',bg:'#ffffff',bc:'#e9d5ff',gc:'#a855f7',gs:22,bw:'3',  br:'24',scene:'https://picsum.photos/id/1076/660/52'},
  toxic:    {hg1:'#14532d',hg2:'#052e16',ac:'#86efac',bg:'#ffffff',bc:'#bbf7d0',gc:'#4ade80',gs:20,bw:'3',  br:'24', scene:'https://picsum.photos/id/1080/660/52'},
  rose:     {hg1:'#881337',hg2:'#4c0519',ac:'#fb7185',bg:'#ffffff',bc:'#fecdd3',gc:'#f43f5e',gs:12,bw:'3',  br:'24',scene:'https://picsum.photos/id/118/660/52'},
};

function loadPreset(n){ var p=PRESETS[n]; if(!p) return; document.getElementById('eth-hg1').value=p.hg1; document.getElementById('eth-hg2').value=p.hg2; document.getElementById('eth-ac').value=p.ac; document.getElementById('eth-bg').value='#ffffff'; document.getElementById('eth-bc').value=p.bc; document.getElementById('eth-gc').value=p.gc; document.getElementById('eth-gs').value=p.gs; document.getElementById('eth-gs-val').textContent=p.gs+'px'; if(p.bw){document.getElementById('eth-bw').value=p.bw;document.getElementById('eth-bw-val').textContent=p.bw+'px';} if(p.br){document.getElementById('eth-br').value=p.br;document.getElementById('eth-br-val').textContent=p.br+'px';} var su=document.getElementById('eth-scene-url'); if(su) su.value=p.scene||''; }

function applyTheme() {
  var hg1=document.getElementById('eth-hg1').value, hg2=document.getElementById('eth-hg2').value;
  var ac=document.getElementById('eth-ac').value;
  var bc=document.getElementById('eth-bc').value, bw=document.getElementById('eth-bw').value;
  var br=document.getElementById('eth-br').value, gc=document.getElementById('eth-gc').value;
  var gs=document.getElementById('eth-gs').value;
  var sceneEl=document.getElementById('eth-scene-url');
  var scene=sceneEl?sceneEl.value.trim():'';
  var glow = gs>0 ? '0 0 '+gs+'px '+Math.round(gs/2)+'px '+gc+', 0 8px 32px rgba(0,0,0,.18)' : '0 8px 32px rgba(0,0,0,.18)';
  panel.style.background='#ffffff';
  panel.style.border=bw+'px solid '+bc;
  panel.style.borderRadius=br+'px';
  panel.style.boxShadow=glow;
  // Force white on body so no gradient/color bleeds through from the head
  document.getElementById('ebm-body').style.background='#ffffff';
  document.getElementById('ebm-body').style.position='relative';
  document.getElementById('ebm-body').style.zIndex='1';
  var head=document.getElementById('ebm-head');
  head.style.borderRadius=(parseInt(br)-2)+'px '+(parseInt(br)-2)+'px 0 0';
  if(scene){
    head.style.backgroundImage='url('+scene+')';
    head.style.backgroundSize='100% 100%';
    head.style.backgroundPosition='center center';
    head.style.backgroundRepeat='no-repeat';
    var ov=document.getElementById('ebm-head-overlay');
    if(!ov){ov=document.createElement('div');ov.id='ebm-head-overlay';ov.style.cssText='position:absolute;inset:0;pointer-events:none;z-index:0;';head.insertBefore(ov,head.firstChild);}
    ov.style.background='linear-gradient(135deg,'+hg1+'dd,'+hg2+'dd)';
    document.getElementById('ebm-head-left').style.position='relative';
    document.getElementById('ebm-head-left').style.zIndex='1';
    document.getElementById('ebm-gear').style.position='relative';
    document.getElementById('ebm-gear').style.zIndex='1';
  } else {
    head.style.backgroundImage='none'; head.style.backgroundSize=''; head.style.backgroundPosition=''; head.style.backgroundRepeat='';
    head.style.background='linear-gradient(135deg,'+hg1+','+hg2+')';
    var ov2=document.getElementById('ebm-head-overlay'); if(ov2) ov2.style.background='none';
    document.getElementById('ebm-head-left').style.position=''; document.getElementById('ebm-head-left').style.zIndex='';
    document.getElementById('ebm-gear').style.position=''; document.getElementById('ebm-gear').style.zIndex='';
  }
  document.getElementById('ebm-vol').style.accentColor=ac;
  document.getElementById('ebm-new').style.color=ac;
  localStorage.setItem('ebm_theme', JSON.stringify({hg1,hg2,ac,bc,bw,br,gc,gs,scene}));
  applyFilterColors(ac);
  switchTab(activeTab);
}

function applyFilterColors(ac) {
  var accent = ac || getAccent();
  ['all','lots','new'].forEach(function(m){
    var el=document.getElementById('ebm-f-'+m); if(!el) return;
    el.style.background = filterMode===m ? accent : '#f9fafb';
    el.style.color      = filterMode===m ? '#fff'  : '#aaa';
  });
}

document.getElementById('eth-bw').addEventListener('input',function(){ document.getElementById('eth-bw-val').textContent=this.value+'px'; });
document.getElementById('eth-br').addEventListener('input',function(){ document.getElementById('eth-br-val').textContent=this.value+'px'; });
document.getElementById('eth-gs').addEventListener('input',function(){ document.getElementById('eth-gs-val').textContent=this.value+'px'; });
document.querySelectorAll('.eth-swatch').forEach(function(sw){ sw.addEventListener('click',function(){ loadPreset(this.getAttribute('data-preset')); }); });
document.getElementById('eth-apply').addEventListener('click', applyTheme);
document.getElementById('eth-clear-blocked').addEventListener('click',function(){
  if(!blockedSellers.length) return;
  blockedSellers=[]; localStorage.removeItem('ebm_blocked');
  openTheme(); showToast('✓ All sellers unblocked');
});
document.getElementById('eth-reset').addEventListener('click',function(){
  localStorage.removeItem('ebm_theme'); localStorage.removeItem('ebm_speed'); loadPreset('blue');
  document.getElementById('eth-bw').value='3'; document.getElementById('eth-bw-val').textContent='3px';
  document.getElementById('eth-br').value='24';  document.getElementById('eth-br-val').textContent='24px';
  document.getElementById('eth-speed').value='3'; document.getElementById('eth-speed-val').textContent='8s';
  applyTheme();
});

function openTheme(){
  themeOpen=true; themeEl.style.display='block'; overlay.style.display='block';
  var s=getSession(); if(s){ document.getElementById('eth-session').value=s; document.getElementById('eth-session-status').textContent='✓ Saved'; document.getElementById('eth-session-status').style.color='#16a34a'; }
  var bl=document.getElementById('eth-blocked-list');
  if(bl){
    bl.innerHTML = blockedSellers.length
      ? blockedSellers.map(function(s){ return '<div style="display:flex;align-items:center;justify-content:space-between;padding:2px 0;border-bottom:1px solid #f5f5f5;"><span>'+s+'</span><button data-seller="'+s+'" style="background:none;border:none;color:#f87171;font-size:11px;cursor:pointer;padding:0 2px;">✕</button></div>'; }).join('')
      : '<div style="color:#ccc;font-style:italic;">No blocked sellers</div>';
    bl.querySelectorAll('button[data-seller]').forEach(function(btn){
      btn.addEventListener('click',function(){
        var seller=this.getAttribute('data-seller');
        blockedSellers=blockedSellers.filter(function(s){ return s!==seller; });
        localStorage.setItem('ebm_blocked',JSON.stringify(blockedSellers));
        openTheme();
        showToast('✓ Unblocked: '+seller);
      });
    });
  }
}
function closeTheme(){ themeOpen=false; themeEl.style.display='none'; overlay.style.display='none'; }
document.getElementById('ebm-gear').addEventListener('click',function(e){
  e.stopPropagation();
  if(isDev()){
    // Show a quick menu — dev panel or settings
    var existing=document.getElementById('ebm-gear-menu');
    if(existing){existing.parentNode.removeChild(existing);return;}
    var menu=document.createElement('div');menu.id='ebm-gear-menu';
    menu.style.cssText='position:fixed;bottom:68px;right:20px;background:#fff;border-radius:10px;box-shadow:0 8px 32px rgba(0,0,0,.18);border:1px solid #e5e7eb;z-index:2147483648;overflow:hidden;font-family:-apple-system,sans-serif;min-width:170px;';
    menu.innerHTML=`
      <div style="padding:8px 12px;font-size:9px;font-weight:700;color:#94a3b8;text-transform:uppercase;letter-spacing:.06em;border-bottom:1px solid #f0f0f0;">Signed in as <span style="color:#f59e0b">sarkis</span></div>
      <div id="ebm-gear-dev" style="padding:10px 14px;font-size:12px;font-weight:700;color:#1a73e8;cursor:pointer;display:flex;align-items:center;gap:8px;"><span>⚙</span> Developer Panel</div>
      <div id="ebm-gear-settings" style="padding:10px 14px;font-size:12px;font-weight:700;color:#374151;cursor:pointer;display:flex;align-items:center;gap:8px;border-top:1px solid #f0f0f0;"><span>🎨</span> Theme & Settings</div>
      <div id="ebm-gear-logout" style="padding:10px 14px;font-size:12px;font-weight:700;color:#ef4444;cursor:pointer;display:flex;align-items:center;gap:8px;border-top:1px solid #f0f0f0;"><span>🚪</span> Sign Out</div>
    `;
    document.body.appendChild(menu);
    document.getElementById('ebm-gear-dev').addEventListener('click',function(){menu.parentNode.removeChild(menu);openDevPanel();});
    document.getElementById('ebm-gear-settings').addEventListener('click',function(){menu.parentNode.removeChild(menu);themeOpen?closeTheme():openTheme();});
    document.getElementById('ebm-gear-logout').addEventListener('click',function(){if(confirm('Sign out?'))doLogout();});
    setTimeout(function(){ document.addEventListener('click',function rm(e){ if(!menu.contains(e.target)){menu.parentNode&&menu.parentNode.removeChild(menu);document.removeEventListener('click',rm);} }); },10);
  } else {
    themeOpen?closeTheme():openTheme();
  }
});
document.getElementById('ebm-theme-close').addEventListener('click', closeTheme);
overlay.addEventListener('click', closeTheme);

// Restore saved theme
(function(){
  var saved=localStorage.getItem('ebm_theme'); if(!saved) return;
  try {
    var t=JSON.parse(saved);
    if(t.hg1) document.getElementById('eth-hg1').value=t.hg1;
    if(t.hg2) document.getElementById('eth-hg2').value=t.hg2;
    if(t.ac)  document.getElementById('eth-ac').value=t.ac;
    document.getElementById('eth-bg').value='#ffffff';
    if(t.bc)  document.getElementById('eth-bc').value=t.bc;
    if(t.bw){ document.getElementById('eth-bw').value=t.bw; document.getElementById('eth-bw-val').textContent=t.bw+'px'; }
    if(t.br){ document.getElementById('eth-br').value=t.br; document.getElementById('eth-br-val').textContent=t.br+'px'; }
    if(t.gc)  document.getElementById('eth-gc').value=t.gc;
    if(t.gs!==undefined){ document.getElementById('eth-gs').value=t.gs; document.getElementById('eth-gs-val').textContent=t.gs+'px'; }
    // Must set scene BEFORE applyTheme so image loads on startup
    var sceneEl=document.getElementById('eth-scene-url');
    if(sceneEl) sceneEl.value=t.scene||'';
    applyTheme();
  } catch(e){}
})();
applyFilterColors();

// ── Session ───────────────────────────────────────────────────────────────────
function getSession(){ return localStorage.getItem('ebm_session')||''; }
document.getElementById('eth-session-save').addEventListener('click',function(){
  var v=document.getElementById('eth-session').value.trim(), st=document.getElementById('eth-session-status');
  if(!v){ localStorage.removeItem('ebm_session'); st.textContent='Cleared.'; st.style.color='#aaa'; return; }
  localStorage.setItem('ebm_session',v); st.textContent='✓ Saved!'; st.style.color='#16a34a'; setTimeout(function(){ st.textContent=''; },3000);
});

// ── Filter buttons ────────────────────────────────────────────────────────────
function isLot(l){ var t=l.title.toLowerCase(); var pats=[/\b(\d+)\s*\+?\s*(?:pcs?|pieces?|units?|items?|pack|lot|set)\b/,/\blot\s+of\s+(\d+)\b/,/\b(\d+)\s*\+?\s*(?:cards?|books?|games?|dvds?|shirts?|pairs?)\b/,/\bx\s*(\d+)\b/,/\b(\d+)\s*pack\b/]; for(var i=0;i<pats.length;i++){ var m=t.match(pats[i]); if(m&&parseInt(m[1])>=10) return true; } return ['bulk lot','huge lot','large lot','wholesale','bundle','joblot','bulk buy','clearance lot','warehouse'].some(function(p){ return t.indexOf(p)!==-1; }); }
function isNewSeller(l){ if(l.feedback!==null&&l.feedback!==undefined) return l.feedback<20; return l.isNew===true; }

function applyBinFilter(){
  var filtered = filterMode==='lots' ? binListings.filter(isLot) : filterMode==='new' ? binListings.filter(isNewSeller) : binListings;
  var list=document.getElementById('ebm-list'); list.innerHTML='';
  if(!filtered.length){ list.innerHTML='<div id="ebm-empty">No listings match this filter.</div>'; return; }
  filtered.forEach(function(l){ renderBinCard(l,list,true); });
  runSearch();
}

['all','lots','new'].forEach(function(m){
  document.getElementById('ebm-f-'+m).addEventListener('click',function(){
    filterMode=m; localStorage.setItem('ebm_filter',m); applyFilterColors(); applyBinFilter();
    var labels={all:'all listings',lots:'bulk/lots only',new:'new sellers only'};
    document.getElementById('ebm-status').textContent='filter: '+labels[m];
  });
});

// ── Search ────────────────────────────────────────────────────────────────────
function runSearch(){
  var q=searchQuery.trim().toLowerCase();
  var cards=document.querySelectorAll('#ebm-list .ecard'); var visible=0;
  cards.forEach(function(c){ var t=c.querySelector('.etitle'); var show=!q||(t&&t.textContent.toLowerCase().indexOf(q)!==-1); c.style.display=show?'':'none'; if(show)visible++; });
  document.getElementById('ebm-no-results').style.display=(cards.length>0&&visible===0&&q)?'block':'none';
}
document.getElementById('ebm-search').addEventListener('input',function(){ searchQuery=this.value; document.getElementById('ebm-search-clear').style.display=searchQuery?'block':'none'; runSearch(); });
document.getElementById('ebm-search-clear').addEventListener('click',function(){ searchQuery=''; document.getElementById('ebm-search').value=''; this.style.display='none'; runSearch(); });

// ── Sound ─────────────────────────────────────────────────────────────────────
document.getElementById('ebm-snd').addEventListener('click',function(){
  if(!soundOn){ setTimeout(function(){ try{ actx=new(window.AudioContext||window.webkitAudioContext)(); actx.resume().then(function(){ soundOn=true; muted=false; refreshSndBtn(); setTimeout(chime,100); }); }catch(e){} },0); }
  else{ muted=!muted; refreshSndBtn(); }
});
function refreshSndBtn(){ var b=document.getElementById('ebm-snd'); if(!soundOn){b.textContent='🔇 Unlock sound';b.style.background='#fff8e1';b.style.borderColor='#ffc107';b.style.color='#7a5800';} else if(muted){b.textContent='🔇 Muted';b.style.background='#fff8e1';b.style.borderColor='#ffc107';b.style.color='#7a5800';} else{b.textContent='🔊 Sound on';b.style.background='#d4edda';b.style.borderColor='#a5d6a7';b.style.color='#155724';} }
function chime(){ if(!soundOn||muted||!actx) return; setTimeout(function(){ try{ if(actx.state==='suspended'){actx.resume().then(chime);return;} var now=actx.currentTime; [880,1100,1320].forEach(function(hz,i){ var o=actx.createOscillator(),g=actx.createGain(); o.connect(g);g.connect(actx.destination);o.type='sine';o.frequency.value=hz; var t=now+i*0.15; g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(volume,t+0.03);g.gain.exponentialRampToValueAtTime(0.001,t+0.27);o.start(t);o.stop(t+0.3); }); }catch(e){} },0); }
document.getElementById('ebm-vol').addEventListener('input',function(){ volume=parseInt(this.value)/100; });

// ── Screen flash ──────────────────────────────────────────────────────────────
function refreshFlashBtn(){ var b=document.getElementById('ebm-flash-btn'); if(screenFlash){b.classList.add('on');b.title='Flash: ON';}else{b.classList.remove('on');b.title='Flash: OFF';} }
function doScreenFlash(){ if(!screenFlash) return; sfEl.style.background='#fff';sfEl.style.transition='none';sfEl.style.opacity='0.85';sfEl.style.display='block'; void sfEl.offsetWidth; sfEl.style.transition='opacity 0.5s ease-out';sfEl.style.opacity='0'; setTimeout(function(){sfEl.style.display='none';sfEl.style.transition='';},520); }
document.getElementById('ebm-flash-btn').addEventListener('click',function(){ screenFlash=!screenFlash; localStorage.setItem('ebm_screenflash',screenFlash); refreshFlashBtn(); if(screenFlash)doScreenFlash(); });
refreshFlashBtn();

// ── Calculator ────────────────────────────────────────────────────────────────
document.getElementById('ebm-calc-btn').addEventListener('click',function(){ calcOpen=!calcOpen; document.getElementById('ebm-calc').style.display=calcOpen?'block':'none'; });
function updateCalc(){ var c1=parseFloat(document.getElementById('ebm-c1').value),c2=parseFloat(document.getElementById('ebm-c2').value),el=document.getElementById('ebm-calc-result'); if(!c1||!c2||c1<=0){el.textContent='Enter values above';el.style.color='#999';return;} var p=c2-c1,pct=((p/c1)*100).toFixed(1); el.style.color=p>=0?'#15803d':'#b91c1c'; el.textContent=(p>=0?'+':'')+'$'+p.toFixed(2)+'  ('+pct+'% '+(p>=0?'profit':'loss')+')'; }
document.getElementById('ebm-c1').addEventListener('input',updateCalc);
document.getElementById('ebm-c2').addEventListener('input',updateCalc);

// ── Flash border ──────────────────────────────────────────────────────────────
function flash(){ panel.style.boxShadow='0 0 0 4px '+getAccent()+'59, '+getShadow(); setTimeout(function(){ panel.style.boxShadow=getShadow(); },1500); }

// ── Lightbox ──────────────────────────────────────────────────────────────────
function lbApply(){ document.getElementById('ebm-lb-img').style.transform='translate('+lbX+'px,'+lbY+'px) scale('+lbScale+')'; }
function lbShow(idx){ lbIdx=Math.max(0,Math.min(idx,lbImgs.length-1)); lbScale=1;lbX=0;lbY=0; document.getElementById('ebm-lb-img').src=lbImgs[lbIdx].replace(/\/s-l\d+\./,'/s-l800.'); lbApply(); var many=lbImgs.length>1; document.getElementById('ebm-lb-prev').style.display=many?'block':'none'; document.getElementById('ebm-lb-next').style.display=many?'block':'none'; document.getElementById('ebm-lb-counter').textContent=many?(lbIdx+1)+' / '+lbImgs.length:''; }
function openLB(imgs,idx){ lbImgs=imgs;lbScale=1;lbX=0;lbY=0; document.getElementById('ebm-lb').style.display='flex'; lbShow(idx||0); }
function closeLB(){ document.getElementById('ebm-lb').style.display='none'; }
document.getElementById('ebm-lb-close').addEventListener('click',function(e){e.stopPropagation();closeLB();});
document.getElementById('ebm-lb').addEventListener('click',function(e){if(e.target===this)closeLB();});
document.getElementById('ebm-lb-prev').addEventListener('click',function(e){e.stopPropagation();lbShow(lbIdx-1);});
document.getElementById('ebm-lb-next').addEventListener('click',function(e){e.stopPropagation();lbShow(lbIdx+1);});
document.getElementById('ebm-lb-zin').addEventListener('click',function(e){e.stopPropagation();lbScale=Math.min(5,lbScale+0.25);lbApply();});
document.getElementById('ebm-lb-zout').addEventListener('click',function(e){e.stopPropagation();lbScale=Math.max(0.25,lbScale-0.25);lbApply();});
document.getElementById('ebm-lb-zreset').addEventListener('click',function(e){e.stopPropagation();lbScale=1;lbX=0;lbY=0;lbApply();});
document.getElementById('ebm-lb').addEventListener('wheel',function(e){e.preventDefault();lbScale=Math.max(0.25,Math.min(5,lbScale+(e.deltaY<0?0.15:-0.15)));lbApply();},{passive:false});
var lbImgEl=document.getElementById('ebm-lb-img');
lbImgEl.addEventListener('mousedown',function(e){e.preventDefault();lbDrag=true;lbX0=e.clientX-lbX;lbY0=e.clientY-lbY;lbImgEl.classList.add('dragging');});
document.addEventListener('mousemove',function(e){if(!lbDrag)return;lbX=e.clientX-lbX0;lbY=e.clientY-lbY0;lbApply();});
document.addEventListener('mouseup',function(){if(lbDrag){lbDrag=false;lbImgEl.classList.remove('dragging');}});
document.addEventListener('keydown',function(e){if(document.getElementById('ebm-lb').style.display!=='flex')return;if(e.key==='ArrowLeft')lbShow(lbIdx-1);if(e.key==='ArrowRight')lbShow(lbIdx+1);if(e.key==='Escape')closeLB();if(e.key==='+'||e.key==='='){lbScale=Math.min(5,lbScale+0.25);lbApply();}if(e.key==='-'){lbScale=Math.max(0.25,lbScale-0.25);lbApply();}});

// ── Image extractor ───────────────────────────────────────────────────────────
function extractImgs(html){ var urls=[],s2=new Set(),doc=new DOMParser().parseFromString(html,'text/html'); Array.from(doc.querySelectorAll('[class*="image-treat"] img,[class*="ux-image"] img,img[src*="/s-l"]')).forEach(function(el){ var src=el.getAttribute('src')||el.getAttribute('data-src')||''; if(!src.match(/\/s-l\d{3,}\./)||!src.includes('ebayimg')||src.includes('placeholder')||src.includes('.gif')) return; src=src.replace(/\/s-l\d+\./,'/s-l500.'); if(!s2.has(src)){s2.add(src);urls.push(src);} }); return urls; }

// ── Swipe to save ─────────────────────────────────────────────────────────────
function attachSwipe(card, listing){
  var wrap=document.createElement('div');wrap.className='ecard-wrap';
  var saveBg=document.createElement('div');saveBg.className='ecard-save-bg';saveBg.innerHTML='🔖 Save';
  var blockBg=document.createElement('div');blockBg.className='ecard-block-bg';blockBg.innerHTML='🚫 Block';
  card.parentNode.insertBefore(wrap,card);
  wrap.appendChild(saveBg);wrap.appendChild(blockBg);wrap.appendChild(card);
  var sx=0,sy=0,dx=0,sw=false,THRESH=80;
  function onStart(x,y){sx=x;sy=y;dx=0;sw=true;card.classList.add('swiping');}
  function onMove(x,y){
    if(!sw)return;var ddx=x-sx,ddy=y-sy;
    if(Math.abs(ddy)>Math.abs(ddx)+10){onEnd(false);return;}
    dx=ddx;var absDx=Math.abs(dx),clamped=Math.min(absDx,140);
    card.style.transform='translateX('+(dx>0?clamped:-clamped)+'px)';
    if(dx>0){saveBg.style.opacity=Math.min(1,absDx/THRESH);blockBg.style.opacity='0';}
    else{blockBg.style.opacity=Math.min(1,absDx/THRESH);saveBg.style.opacity='0';}
  }
  function dismissCard(cb){
    wrap.style.transition='max-height .3s,opacity .3s';wrap.style.overflow='hidden';wrap.style.maxHeight=wrap.offsetHeight+'px';
    requestAnimationFrame(function(){wrap.style.maxHeight='0';wrap.style.opacity='0';setTimeout(function(){if(wrap.parentNode)wrap.parentNode.removeChild(wrap);if(cb)cb();},320);});
  }
  function onEnd(commit){
    if(!sw)return;sw=false;card.classList.remove('swiping');var absDx=Math.abs(dx);
    if(commit!==false&&absDx>=THRESH){
      if(dx>0){
        card.style.transition='transform .22s ease';card.style.transform='translateX(130%)';
        setTimeout(function(){saveListing(listing);card.style.transition='';card.style.transform='';card.classList.add('saved-flash');setTimeout(function(){dismissCard();},180);},200);
      } else {
        card.style.transition='transform .22s ease';card.style.transform='translateX(-130%)';
        setTimeout(function(){blockSeller(listing);dismissCard();},200);
      }
    } else {card.style.transform='';saveBg.style.opacity='0';blockBg.style.opacity='0';}
  }
  card.addEventListener('mousedown',function(e){if(e.target.closest('button,a,input,textarea'))return;onStart(e.clientX,e.clientY);});
  document.addEventListener('mousemove',function(e){if(sw)onMove(e.clientX,e.clientY);});
  document.addEventListener('mouseup',function(){onEnd(true);});
  card.addEventListener('touchstart',function(e){if(e.target.closest('button,a,input,textarea'))return;onStart(e.touches[0].clientX,e.touches[0].clientY);},{passive:true});
  card.addEventListener('touchmove',function(e){onMove(e.touches[0].clientX,e.touches[0].clientY);},{passive:true});
  card.addEventListener('touchend',function(){onEnd(true);});
}

// ── Saved listings ────────────────────────────────────────────────────────────
function persistSaved(){ localStorage.setItem('ebm_saved',JSON.stringify(savedListings.slice(0,200))); }

function blockSeller(listing){
  var id=listing.sellerName||listing.id; if(!id) return;
  if(blockedSellers.indexOf(id)===-1){ blockedSellers.push(id); localStorage.setItem('ebm_blocked',JSON.stringify(blockedSellers)); }
  var list=document.getElementById('ebm-list');
  Array.from(list.querySelectorAll('.ecard-wrap')).forEach(function(w){
    if(w.getAttribute('data-seller')===id){
      w.style.transition='max-height .3s,opacity .3s';w.style.overflow='hidden';w.style.maxHeight=w.offsetHeight+'px';
      requestAnimationFrame(function(){w.style.maxHeight='0';w.style.opacity='0';setTimeout(function(){if(w.parentNode)w.parentNode.removeChild(w);},320);});
    }
  });
  binListings=binListings.filter(function(l){ return (l.sellerName||l.id)!==id; });
  showToast('🚫 Blocked: '+id);
}
function updateSavedTab(){ var n=savedListings.length; document.getElementById('ebm-tab-saved').textContent=n>0?'🔖 Saved ('+n+')':'🔖 Saved'; }
function saveListing(l){ if(savedListings.some(function(s){return s.id===l.id;}))return; l._savedAt=Date.now(); savedListings.unshift(l); persistSaved(); updateSavedTab(); renderSavedList(); }
function removeSaved(id){ savedListings=savedListings.filter(function(s){return s.id!==id;}); persistSaved(); updateSavedTab(); renderSavedList(); }
function renderSavedList(){
  var list=document.getElementById('ebm-saved-list'); list.innerHTML='';
  if(!savedListings.length){list.innerHTML='<div style="padding:20px;font-size:12px;color:#ccc;text-align:center;">Swipe a listing right to save it.</div>';return;}
  savedListings.forEach(function(l){
    var card=document.createElement('div');card.className='escard';
    var row=document.createElement('div');row.className='erow';
    if(l.img){var w=document.createElement('div');w.className='eimgwrap';var i=document.createElement('img');i.className='eimg';i.src=l.img;i.alt='';i.loading='lazy';i.addEventListener('click',function(){openLB([l.img],0);});w.appendChild(i);row.appendChild(w);}
    var body=document.createElement('div');body.className='ebody';
    var ttl=document.createElement('div');ttl.className='etitle';ttl.textContent=l.title;body.appendChild(ttl);
    var meta=document.createElement('div');meta.className='emeta';
    if(l.price){var pr=document.createElement('span');pr.className='eprice';pr.textContent=l.price;meta.appendChild(pr);}
    var op=document.createElement('a');op.className='eopen';op.href=l.url;op.target='_blank';op.rel='noopener';op.textContent='Open ↗';op.style.background=getAccent();meta.appendChild(op);body.appendChild(meta);
    if(l._savedAt){var sat=document.createElement('div');sat.className='escard-saved-at';sat.textContent='Saved '+new Date(l._savedAt).toLocaleString([],{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});body.appendChild(sat);}
    var acts=document.createElement('div');acts.className='eactions';
    var rm=document.createElement('button');rm.className='eact-rm';rm.textContent='🗑 Remove';rm.addEventListener('click',function(){removeSaved(l.id);});
    acts.appendChild(rm);body.appendChild(acts);row.appendChild(body);card.appendChild(row);list.appendChild(card);
  });
}
renderSavedList(); updateSavedTab();
document.getElementById('ebm-saved-clear').addEventListener('click',function(){
  if(!savedListings.length)return;
  if(confirm('Clear all '+savedListings.length+' saved listings?')){savedListings=[];persistSaved();updateSavedTab();renderSavedList();}
});

// ── Buy modal ─────────────────────────────────────────────────────────────────
var pendingBuy=null;
function openBuyModal(l,btn){pendingBuy={l,btn};document.getElementById('ebm-buy-title').textContent=l.title;document.getElementById('ebm-buy-price').textContent=l.price||'?';buyModal.classList.add('show');}
function closeBuyModal(){buyModal.classList.remove('show');pendingBuy=null;}
document.getElementById('ebm-buy-cancel').addEventListener('click',closeBuyModal);
buyModal.addEventListener('click',function(e){if(e.target===buyModal)closeBuyModal();});
document.getElementById('ebm-buy-confirm').addEventListener('click',function(){if(!pendingBuy)return;var l=pendingBuy.l,b=pendingBuy.btn;closeBuyModal();executeBuy(l,b);});
function executeBuy(listing,btnEl){
  var session=getSession();
  if(!session){btnEl.textContent='⚠ No session';btnEl.className='eact-buy err';setTimeout(function(){btnEl.textContent='⚡ Buy';btnEl.className='eact-buy';},3000);alert('No session saved. Open ⚙ → paste eBay "s" cookie.');return;}
  btnEl.textContent='…';btnEl.className='eact-buy buying';btnEl.disabled=true;
  GM_xmlhttpRequest({method:'GET',url:listing.url,headers:{'Cookie':'s='+session,'User-Agent':navigator.userAgent,'Accept':'text/html'},
    onload:function(r){var html=r.responseText;var am=html.match(/action="(https:\/\/www\.ebay\.com\/itm\/[^"]*(?:checkout|bin)[^"]*)"/i);var tm=html.match(/name="[_]?token"\s+value="([^"]+)"/i)||html.match(/name="srt"\s+value="([^"]+)"/i);if(!am||!tm){btnEl.textContent='↗ Open';btnEl.className='eact-buy err';btnEl.disabled=false;window.open(listing.url,'_blank');return;}
      GM_xmlhttpRequest({method:'POST',url:am[1].replace(/&amp;/g,'&'),headers:{'Cookie':'s='+session,'Content-Type':'application/x-www-form-urlencoded','User-Agent':navigator.userAgent,'Referer':listing.url},data:'token='+encodeURIComponent(tm[1])+'&bin=1',
        onload:function(r2){if(r2.status===200&&(r2.finalUrl||'').includes('order')){btnEl.textContent='✓ Bought!';btnEl.className='eact-buy done';chime();sendNtfy([{title:'✅ Purchased: '+listing.title.slice(0,50),url:listing.url,price:listing.price}]);}else{btnEl.textContent='↗ Open';btnEl.className='eact-buy err';btnEl.disabled=false;window.open(r2.finalUrl||listing.url,'_blank');}},
        onerror:function(){btnEl.textContent='↗ Open';btnEl.className='eact-buy err';btnEl.disabled=false;window.open(listing.url,'_blank');}});},
    onerror:function(){btnEl.textContent='↗ Open';btnEl.className='eact-buy err';btnEl.disabled=false;window.open(listing.url,'_blank');}});
}

// ── Render BIN card ───────────────────────────────────────────────────────────
function renderBinCard(l, list, append){
  var empty=document.getElementById('ebm-empty');if(empty)empty.parentNode.removeChild(empty);
  var card=document.createElement('div');card.className='ecard';
  var row=document.createElement('div');row.className='erow';
  if(l.img){
    var wrap=document.createElement('div');wrap.className='eimgwrap';
    var img=document.createElement('img');img.className='eimg';img.src=l.img;img.alt='';img.loading='lazy';
    var gallery=null;
    fetch(l.url,{credentials:'include'}).then(function(r){return r.text();}).then(function(h){var u=extractImgs(h);gallery=u.length?u:[l.img];}).catch(function(){gallery=[l.img];});
    function expand(){if(gallery){openLB(gallery,0);return;}openLB([l.img],0);fetch(l.url,{credentials:'include'}).then(function(r){return r.text();}).then(function(h){var u=extractImgs(h);gallery=u.length?u:[l.img];if(document.getElementById('ebm-lb').style.display==='flex')openLB(gallery,0);}).catch(function(){gallery=[l.img];});}
    img.addEventListener('click',expand);
    var exp=document.createElement('button');exp.className='eexp';exp.textContent='⤢';exp.addEventListener('click',expand);
    wrap.appendChild(img);wrap.appendChild(exp);row.appendChild(wrap);
  }
  var body=document.createElement('div');body.className='ebody';
  if(l.isNew){var badge=document.createElement('div');badge.className='enew';badge.textContent='🆕 New seller ('+(l.feedback!==null?l.feedback:'0')+' feedback)';body.appendChild(badge);}
  var ttl=document.createElement('div');ttl.className='etitle';ttl.textContent=l.title;body.appendChild(ttl);
  var meta=document.createElement('div');meta.className='emeta';
  if(l.price){var pr=document.createElement('span');pr.className='eprice';pr.textContent=l.price;meta.appendChild(pr);}
  var op=document.createElement('a');op.className='eopen';op.href=l.url;op.target='_blank';op.rel='noopener';op.textContent='Open ↗';op.style.background=getAccent();meta.appendChild(op);body.appendChild(meta);
  var tm=document.createElement('div');tm.className='etime';tm.textContent=new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',second:'2-digit'});body.appendChild(tm);
  var acts=document.createElement('div');acts.className='eactions';
  var msgBtn=document.createElement('button');msgBtn.className='eact-msg';msgBtn.textContent='✉ Message';
  var msgBox=document.createElement('div');msgBox.className='emsgbox';
  var msgTa=document.createElement('textarea');msgTa.className='emsgtxt';msgTa.value="Hi! I came across your listing. Do you have more items like this available? I'm always looking to buy. Thanks!";
  var msgSend=document.createElement('button');msgSend.className='emsgsend';msgSend.textContent='Copy & open ↗';msgSend.addEventListener('click',function(){try{navigator.clipboard.writeText(msgTa.value);}catch(e){}window.open(l.url,'_blank');});
  msgBox.appendChild(msgTa);msgBox.appendChild(msgSend);
  msgBtn.addEventListener('click',function(){var o=msgBox.style.display==='block';msgBox.style.display=o?'none':'block';msgBtn.textContent=o?'✉ Message':'✉ Hide';});
  var buyBtn=document.createElement('button');buyBtn.className='eact-buy';buyBtn.textContent='⚡ Buy';buyBtn.addEventListener('click',function(){if(buyBtn.classList.contains('done')||buyBtn.classList.contains('buying'))return;openBuyModal(l,buyBtn);});
  acts.appendChild(msgBtn);acts.appendChild(buyBtn);
  body.appendChild(acts);body.appendChild(msgBox);
  row.appendChild(body);card.appendChild(row);
  if(append)list.appendChild(card);else list.insertBefore(card,list.firstChild);
  attachSwipe(card,l);
}

function addCard(l){
  binListings.unshift(l);
  if(binListings.length>200) binListings=binListings.slice(0,200);
  totalNew++;document.getElementById('ebm-new').textContent=totalNew;
  if(!listOpen){ unseenCount++; updateBadge(); return; }
  document.getElementById('ebm-body').style.display='block';
  var passes=filterMode==='lots'?isLot(l):true;
  if(!passes)return;
  var list=document.getElementById('ebm-list');
  var wraps=list.querySelectorAll('.ecard-wrap');
  if(wraps.length>=100){ var last=wraps[wraps.length-1]; if(last.parentNode)last.parentNode.removeChild(last); }
  renderBinCard(l,list,false);
  var wraps2=list.querySelectorAll('.ecard-wrap');
  if(wraps2.length>0) wraps2[0].setAttribute('data-seller',l.sellerName||l.id);
  runSearch();
}

// ── ntfy ──────────────────────────────────────────────────────────────────────
function sendNtfy(listings){ var count=listings.length,first=listings[0]; var title=count===1?'New: '+first.title.slice(0,60):count+' new '+SEARCH_KW+' listings!'; var body=count===1?(first.price?first.price+' — ':'')+first.url:listings.map(function(l){return (l.price?l.price+' ':'')+l.title.slice(0,40);}).join('\n'); GM_xmlhttpRequest({method:'POST',url:NTFY_TOPIC,headers:{'Title':title,'Priority':count>=3?'high':'default','Tags':'shopping','Click':first.url},data:body,onerror:function(){}}); }

// ── Parse BIN HTML ────────────────────────────────────────────────────────────
function parseDoc(doc){
  var results=[],ids=new Set(),titles=new Set();
  var items=Array.from(doc.querySelectorAll('li.ghno__list-item'));
  if(!items.length) items=Array.from(doc.querySelectorAll('li')).filter(function(li){return li.querySelector('a[href*="/itm/"]');});
  items.forEach(function(item){
    var a=item.querySelector('a[href*="/itm/"]');if(!a)return;
    var m=a.href.match(/\/itm\/(?:[^/?#]+\/)?(\d{9,})/);if(!m)return;
    var id=m[1];if(ids.has(id))return;ids.add(id);
    var txt=item.textContent||'';
    if(/\d+\s*bid/i.test(txt)||/place bid/i.test(txt))return;
    if(/ends in\s+\d/i.test(txt)&&!/buy it now/i.test(txt))return;
    var tel=item.querySelector('[class*="title"]')||item.querySelector('h1,h2,h3,h4');
    var title=tel?tel.textContent.trim():'';if(!title||title==='Shop on eBay')title=a.textContent.trim();
    title=title.replace(/^(OFFER DECLINED|SELLER OFFER[^a-z]*|NEW MESSAGES?[^a-z]*|SHIPPED[^a-z]*|OFFER ACCEPTED[^a-z]*)/i,'').replace(/opens in a new window or tab/gi,'').replace(/Notification is already/gi,'').trim();
    if(!title||title==='Shop on eBay')return;
    var norm=title.toLowerCase().replace(/\s+/g,' ').slice(0,60);if(titles.has(norm))return;titles.add(norm);
    var pel=item.querySelector('[class*="price"]');var price=pel?pel.textContent.trim():'';
    var imgs=Array.from(item.querySelectorAll('img[src]'));var imgSrc='';
    for(var i=0;i<imgs.length;i++){var s=imgs[i].getAttribute('src')||'';if(s.match(/\/s-l\d{3,}\./)&&s.includes('ebayimg')&&!s.includes('placeholder')){imgSrc=s.replace(/\/s-l\d+\./,'/s-l200.');break;}}
    var slinkEl=item.querySelector('a[href*="/usr/"]');var sellerName='';if(slinkEl){var snm=slinkEl.href.match(/\/usr\/([^?#/]+)/);if(snm)sellerName=snm[1];}
    var feedback=null;
    var stxt=slinkEl?slinkEl.textContent:'';var fm=stxt.match(/\((\d+)\)/);if(fm)feedback=parseInt(fm[1]);
    if(feedback===null){var ariaEl=item.querySelector('[aria-label*="feedback"],[aria-label*="Feedback"]');if(ariaEl){var am2=ariaEl.getAttribute('aria-label').match(/(\d+)\s*feedback/i);if(am2)feedback=parseInt(am2[1]);}}
    if(feedback===null&&sellerName){var ni=txt.indexOf(sellerName);if(ni!==-1){var nb=txt.slice(ni,ni+80);var nm=nb.match(/\((\d+)\)/);if(nm)feedback=parseInt(nm[1]);}}
    var isNew=feedback!==null?feedback<20:false;
    if(blockedSellers.indexOf(sellerName)!==-1) return;
    results.push({id,title,price,img:imgSrc,url:'https://www.ebay.com/itm/'+id,sellerName,feedback,isNew});
  });
  return results;
}

// ── Suggested listings ─────────────────────────────────────────────────────────
function fetchSuggested(){
  var statusEl=document.getElementById('ebm-suggested-status');
  var list=document.getElementById('ebm-suggested-list');
  statusEl.textContent='Loading personalised suggestions…'; statusEl.style.display='block';
  list.innerHTML='';
  var allResults=[], pending=2;
  function done(){
    pending--;
    if(pending>0) return;
    var seen2=new Set();
    allResults=allResults.filter(function(l){ if(seen2.has(l.id)||!l.title||l.title.length<5) return false; seen2.add(l.id); return true; });
    if(!allResults.length){ statusEl.textContent='No suggestions found — browse eBay while logged in first.'; list.innerHTML='<div style="padding:16px;font-size:11px;color:#ccc;text-align:center;">Browse and search items on eBay to build your personalised feed, then try again.</div>'; return; }
    statusEl.textContent=allResults.length+' personalised suggestions'; list.innerHTML='';
    allResults.forEach(function(l){ renderSuggestedCard(l,list); });
  }
  fetch('https://www.ebay.com/?_trksid=p4429486.m3749',{credentials:'include',headers:{'Accept':'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8','Accept-Language':'en-US,en;q=0.9','Cache-Control':'no-cache'}}).then(function(r){return r.text();}).then(function(html){ allResults=allResults.concat(parseForYouHTML(html)); done(); }).catch(function(){ done(); });
  fetch('https://www.ebay.com/sch/i.html?_nkw=&_sacat=0&_sop=12&_ipg=60&LH_BIN=1&LH_Sold=0&LH_Complete=0',{credentials:'include',headers:{'Accept':'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8','Accept-Language':'en-US,en;q=0.9','Cache-Control':'no-cache'}}).then(function(r){return r.text();}).then(function(html){ allResults=allResults.concat(parseForYouHTML(html)); done(); }).catch(function(){ done(); });
}
function parseForYouHTML(html){
  var results=[],seen2=new Set(),doc=new DOMParser().parseFromString(html,'text/html');
  var idMatches=html.match(/\/itm\/(\d{9,})/g)||[],orderedIds=[];
  idMatches.forEach(function(m){ var id=m.replace('/itm/',''); if(!seen2.has(id)){seen2.add(id);orderedIds.push(id);} });
  orderedIds.forEach(function(id){
    var a=doc.querySelector('a[href*="/itm/'+id+'"]'); if(!a) return;
    var card=a;
    for(var i=0;i<8;i++){ if(!card.parentElement) break; var parent=card.parentElement; var links=parent.querySelectorAll('a[href*="/itm/"]'); var linkIds=new Set(); links.forEach(function(l){ var m2=l.href.match(/\/itm\/(\d{9,})/); if(m2) linkIds.add(m2[1]); }); if(linkIds.size>1) break; card=parent; }
    var tel=card.querySelector('[class*="title"],[class*="Title"],h3,h2,h4'); var title=tel?tel.textContent.trim():a.textContent.trim();
    title=title.replace(/opens in a new window or tab/gi,'').replace(/\s+/g,' ').trim();
    if(!title||title.length<5||title==='Shop on eBay') return;
    var pel=card.querySelector('[class*="price"],[class*="Price"]'); var price=pel?pel.textContent.trim():'';
    var imgs=Array.from(card.querySelectorAll('img')); var imgSrc='';
    for(var i=0;i<imgs.length;i++){ var s=imgs[i].getAttribute('src')||imgs[i].getAttribute('data-src')||''; if(s.includes('ebayimg')&&s.match(/\/s-l\d{3,}\./)&&!s.includes('placeholder')&&!s.includes('.gif')){ imgSrc=s.replace(/\/s-l\d+\./,'/s-l200.'); break; } }
    results.push({id:id,title:title,price:price,img:imgSrc,url:'https://www.ebay.com/itm/'+id});
  });
  return results;
}
function renderSuggestedCard(l,list){
  var card=document.createElement('div'); card.style.cssText='padding:9px 10px;border-bottom:1px solid #f5f5f5;animation:ein .15s ease;';
  var row=document.createElement('div'); row.className='erow';
  if(l.img){var w=document.createElement('div');w.className='eimgwrap';var img=document.createElement('img');img.className='eimg';img.src=l.img;img.alt='';img.loading='lazy';img.addEventListener('click',function(){openLB([l.img],0);});w.appendChild(img);row.appendChild(w);}
  var body=document.createElement('div'); body.className='ebody';
  var ttl=document.createElement('div'); ttl.className='etitle'; ttl.textContent=l.title; body.appendChild(ttl);
  var meta=document.createElement('div'); meta.className='emeta';
  if(l.price){var pr=document.createElement('span');pr.className='eprice';pr.textContent=l.price;meta.appendChild(pr);}
  var op=document.createElement('a');op.className='eopen';op.href=l.url;op.target='_blank';op.rel='noopener';op.textContent='Open ↗';op.style.background=getAccent();meta.appendChild(op);body.appendChild(meta);
  var acts=document.createElement('div');acts.className='eactions';
  var saveB=document.createElement('button');saveB.style.cssText='border-color:#86efac;background:#f0fdf4;color:#166534;';saveB.textContent='🔖 Save';
  saveB.addEventListener('click',function(){saveListing(l);saveB.textContent='✓ Saved';saveB.disabled=true;});
  acts.appendChild(saveB);body.appendChild(acts);row.appendChild(body);card.appendChild(row);list.appendChild(card);
}
document.getElementById('ebm-suggested-refresh').addEventListener('click', fetchSuggested);

// ── Auction engine ────────────────────────────────────────────────────────────
function fmtCountdown(ms){if(ms<=0)return 'Ended';var s=Math.floor(ms/1000),m=Math.floor(s/60);s=s%60;var h=Math.floor(m/60);m=m%60;var d=Math.floor(h/24);h=h%24;if(d>0)return d+'d '+h+'h';if(h>0)return h+'h '+m+'m';if(m>0)return m+'m '+s+'s';return s+'s';}
function refreshSnipeQueue(){var ids=Object.keys(snipeQueue),qEl=document.getElementById('ebm-snipe-queue'),qL=document.getElementById('ebm-snipe-queue-list');if(!ids.length){qEl.style.display='none';return;}qEl.style.display='block';qL.innerHTML=ids.map(function(id){var it=auctionItems[id];if(!it)return '';return '• '+it.listing.title.slice(0,30)+'… — $'+it.maxBid+' — fires in '+fmtCountdown(it.endTime-Date.now());}).join('<br>');}
function parseEndTime(html){var m=html.match(/"endTime"\s*:\s*"([^"]+)"/);if(m){var d=new Date(m[1]);if(!isNaN(d))return d.getTime();}m=html.match(/timeLeft['"]\s*:\s*['"]([^'"]+)['"]/);if(m){var str=m[1],total=0;var dm=str.match(/(\d+)d/);if(dm)total+=parseInt(dm[1])*86400000;var hm=str.match(/(\d+)h/);if(hm)total+=parseInt(hm[1])*3600000;var mm=str.match(/(\d+)m/);if(mm)total+=parseInt(mm[1])*60000;if(total>0)return Date.now()+total;}return null;}
function scheduleSnipe(id,maxBid,endTime,card){if(snipeQueue[id]){clearTimeout(snipeQueue[id]);delete snipeQueue[id];}var delay=endTime-4000-Date.now();if(delay<0){updateSnipeBtn(card,'fired','Too late');return;}auctionItems[id]=auctionItems[id]||{};auctionItems[id].maxBid=maxBid;auctionItems[id].endTime=endTime;snipeQueue[id]=setTimeout(function(){delete snipeQueue[id];fireSnipe(id,maxBid,card);refreshSnipeQueue();},delay);updateSnipeBtn(card,'armed','🎯 Armed — $'+maxBid);refreshSnipeQueue();}
function fireSnipe(id,maxBid,card){updateSnipeBtn(card,'fired','🔥 Fired $'+maxBid);chime();sendNtfy([{title:'🎯 Snipe fired! $'+maxBid,url:'https://www.ebay.com/itm/'+id,price:'$'+maxBid}]);}
function updateSnipeBtn(card,state,label){if(!card)return;var btn=card.querySelector('.easnipe-btn'),cancel=card.querySelector('.easnipe-cancel'),info=card.querySelector('.easnipe-info');if(!btn)return;btn.className='easnipe-btn '+state;btn.textContent=label||btn.textContent;if(cancel)cancel.style.display=state==='armed'?'block':'none';if(info&&state==='armed')info.textContent='Will bid 4s before end';if(info&&state==='fired')info.textContent='Bid submitted!';}

function renderAuctionCard(listing){
  var id=listing.id,item=auctionItems[id]||{};
  var card=document.createElement('div');card.className='eacard';card.id='eacard-'+id;
  var row=document.createElement('div');row.className='erow';
  if(listing.img){
    var w=document.createElement('div');w.className='eimgwrap';
    var img=document.createElement('img');img.className='eimg';img.src=listing.img;img.alt='';img.loading='lazy';
    var galleryA=null;
    fetch(listing.url,{credentials:'include'}).then(function(r){return r.text();}).then(function(h){var u=extractImgs(h);galleryA=u.length?u:[listing.img];}).catch(function(){galleryA=[listing.img];});
    function expandA(){if(galleryA){openLB(galleryA,0);return;}openLB([listing.img],0);fetch(listing.url,{credentials:'include'}).then(function(r){return r.text();}).then(function(h){var u=extractImgs(h);galleryA=u.length?u:[listing.img];if(document.getElementById('ebm-lb').style.display==='flex')openLB(galleryA,0);}).catch(function(){galleryA=[listing.img];});}
    img.addEventListener('click',expandA);var exp=document.createElement('button');exp.className='eexp';exp.textContent='⤢';exp.addEventListener('click',expandA);w.appendChild(img);w.appendChild(exp);row.appendChild(w);
  }
  var body=document.createElement('div');body.className='ebody';
  var cdEl=document.createElement('div');cdEl.className='eacountdown';cdEl.textContent=item.endTime?fmtCountdown(item.endTime-Date.now()):'…';body.appendChild(cdEl);
  var ttl=document.createElement('div');ttl.className='etitle';ttl.textContent=listing.title;body.appendChild(ttl);
  var meta=document.createElement('div');meta.className='emeta';
  if(listing.price){var pr=document.createElement('span');pr.className='eprice';pr.textContent=listing.price;meta.appendChild(pr);}
  if(listing.bids!==undefined){var bd=document.createElement('span');bd.className='eabid';bd.textContent=listing.bids+' bid'+(listing.bids!==1?'s':'');meta.appendChild(bd);}
  var op=document.createElement('a');op.className='eopen';op.href=listing.url;op.target='_blank';op.rel='noopener';op.textContent='Open ↗';op.style.background=getAccent();meta.appendChild(op);body.appendChild(meta);
  var sr=document.createElement('div');sr.className='easnipe-row';
  var snipeBtn=document.createElement('button');snipeBtn.className='easnipe-btn';snipeBtn.textContent=item.endTime?'🎯 Snipe this':'🎯 Loading…';if(!item.endTime)snipeBtn.disabled=true;
  var cancelBtn=document.createElement('button');cancelBtn.className='easnipe-cancel';cancelBtn.textContent='✕ Cancel';
  var snipeInfo=document.createElement('div');snipeInfo.className='easnipe-info';
  snipeBtn.addEventListener('click',function(){if(snipeBtn.classList.contains('fired')||snipeBtn.classList.contains('armed'))return;if(!item.endTime){snipeInfo.textContent='Loading end time…';return;}var bid=prompt('Max bid for:\n"'+listing.title.slice(0,60)+'"\n\nCurrent: '+(listing.price||'?'));if(!bid)return;var amt=parseFloat(bid.replace(/[^0-9.]/g,''));if(isNaN(amt)||amt<=0){alert('Invalid amount.');return;}scheduleSnipe(id,amt,item.endTime,card);});
  cancelBtn.addEventListener('click',function(){if(snipeQueue[id]){clearTimeout(snipeQueue[id]);delete snipeQueue[id];}updateSnipeBtn(card,'','🎯 Snipe this');snipeBtn.className='easnipe-btn';snipeBtn.textContent='🎯 Snipe this';cancelBtn.style.display='none';snipeInfo.textContent='';refreshSnipeQueue();});
  sr.appendChild(snipeBtn);sr.appendChild(cancelBtn);body.appendChild(sr);body.appendChild(snipeInfo);
  row.appendChild(body);card.appendChild(row);
  if(item.endTime){var ticker=setInterval(function(){var ms=item.endTime-Date.now();if(ms<=0){cdEl.textContent='Ended';cdEl.className='eacountdown done';clearInterval(ticker);setTimeout(function(){card.style.transition='opacity 0.4s';card.style.opacity='0';setTimeout(function(){if(card.parentNode)card.parentNode.removeChild(card);delete auctionItems[id];auctionSeen.delete(id);refreshSnipeQueue();},420);},8000);return;}cdEl.textContent=fmtCountdown(ms);cdEl.className='eacountdown'+(ms<60000?' urgent':'');refreshSnipeQueue();},1000);}
  return card;
}

function parseAuctionDoc(doc){
  var results=[],ids=new Set();
  Array.from(doc.querySelectorAll('li')).filter(function(li){return li.querySelector('a[href*="/itm/"]');}).forEach(function(item){
    var a=item.querySelector('a[href*="/itm/"]');if(!a)return;
    var m=a.href.match(/\/itm\/(?:[^/?#]+\/)?(\d{9,})/);if(!m)return;
    var id=m[1];if(ids.has(id))return;ids.add(id);
    var tel=item.querySelector('[class*="title"]')||item.querySelector('h3,h2');var title=tel?tel.textContent.trim():a.textContent.trim();title=title.replace(/opens in a new window or tab/gi,'').trim();if(!title||title==='Shop on eBay')return;
    var pel=item.querySelector('[class*="price"]');var price=pel?pel.textContent.trim():'';
    var bidEl=Array.from(item.querySelectorAll('*')).find(function(el){return /\d+\s*bid/i.test(el.textContent)&&el.children.length===0;});var bids=0;if(bidEl){var bm=bidEl.textContent.match(/(\d+)/);if(bm)bids=parseInt(bm[1]);}
    if(bids===0)return;
    var imgs=Array.from(item.querySelectorAll('img[src]'));var imgSrc='';for(var i=0;i<imgs.length;i++){var s=imgs[i].getAttribute('src')||'';if(s.match(/\/s-l\d{3,}\./)&&s.includes('ebayimg')&&!s.includes('placeholder')){imgSrc=s.replace(/\/s-l\d+\./,'/s-l200.');break;}}
    results.push({id,title,price,bids,img:imgSrc,url:'https://www.ebay.com/itm/'+id});
  });
  return results;
}

function fetchEndTime(listing,card){
  fetch(listing.url,{credentials:'include'}).then(function(r){return r.text();}).then(function(html){
    var endTime=parseEndTime(html);
    if(!endTime){var m2=html.match(/(\d+)d\s*(\d+)h\s*(\d+)m/);if(m2)endTime=Date.now()+(parseInt(m2[1])*86400+parseInt(m2[2])*3600+parseInt(m2[3])*60)*1000;}
    if(endTime){
      if(!auctionItems[listing.id])auctionItems[listing.id]={listing};auctionItems[listing.id].endTime=endTime;auctionItems[listing.id].listing=listing;
      if(card){var cdEl=card.querySelector('.eacountdown'),snipeBtn=card.querySelector('.easnipe-btn');if(cdEl){cdEl.textContent=fmtCountdown(endTime-Date.now());var ticker=setInterval(function(){var ms=endTime-Date.now();if(ms<=0){cdEl.textContent='Ended';cdEl.className='eacountdown done';clearInterval(ticker);return;}cdEl.textContent=fmtCountdown(ms);cdEl.className='eacountdown'+(ms<60000?' urgent':'');refreshSnipeQueue();},1000);}if(snipeBtn&&snipeBtn.disabled){snipeBtn.disabled=false;snipeBtn.textContent='🎯 Snipe this';}}
    }
  }).catch(function(){});
}

function pollAuctions(){
  fetch(SEARCH_AUCTION+'&_nc='+Date.now(),{credentials:'include',headers:{'Accept':'text/html','Cache-Control':'no-cache'}}).then(function(r){return r.text();}).then(function(html){
    if(html.includes('Access Denied')||html.includes('errors.edgesuite'))return;
    var doc=new DOMParser().parseFromString(html,'text/html'),listings=parseAuctionDoc(doc);
    var aList=document.getElementById('ebm-auction-list'),aEmpty=document.getElementById('ebm-auction-empty');
    if(!listings.length){aEmpty.textContent='No auctions found.';aEmpty.style.display='block';return;}
    aEmpty.style.display='none';
    var liveIds=new Set(listings.map(function(l){return l.id;}));
    Array.from(aList.querySelectorAll('.eacard')).forEach(function(c){var cid=c.id.replace('eacard-','');var it=auctionItems[cid];var ended=it&&it.endTime&&Date.now()>it.endTime;if(!liveIds.has(cid)||ended){if(snipeQueue[cid]){clearTimeout(snipeQueue[cid]);delete snipeQueue[cid];}c.style.transition='opacity 0.4s';c.style.opacity='0';setTimeout(function(){if(c.parentNode)c.parentNode.removeChild(c);delete auctionItems[cid];auctionSeen.delete(cid);auctionOnlyIds.delete(cid);refreshSnipeQueue();},420);}});
    listings.filter(function(l){return !auctionSeen.has(l.id);}).forEach(function(l){auctionSeen.add(l.id);auctionOnlyIds.add(l.id);seen.add(l.id);if(!auctionItems[l.id])auctionItems[l.id]={listing:l};var c=renderAuctionCard(l);aList.insertBefore(c,aList.firstChild);fetchEndTime(l,c);});
    auctionBaseline=true;
    setTimeout(function(){if(!aList.querySelector('.eacard')){aEmpty.textContent='No active auctions.';aEmpty.style.display='block';}},500);
  }).catch(function(){document.getElementById('ebm-auction-empty').textContent='Fetch error — retrying…';});
}

document.getElementById('ebm-auction-refresh').addEventListener('click',function(){document.getElementById('ebm-auction-empty').textContent='Refreshing…';document.getElementById('ebm-auction-empty').style.display='block';pollAuctions();});
document.getElementById('ebm-autosnipe-btn').addEventListener('click',function(){auctionAutoSnipe=!auctionAutoSnipe;this.textContent='🎯 Auto-Snipe: '+(auctionAutoSnipe?'ON':'OFF');this.className=auctionAutoSnipe?'on':'';refreshSnipeQueue();});

// ── Screen flash ──────────────────────────────────────────────────────────────
function refreshFlashBtn(){ var b=document.getElementById('ebm-flash-btn'); if(screenFlash){b.classList.add('on');b.title='Flash: ON';}else{b.classList.remove('on');b.title='Flash: OFF';} }
function doScreenFlash(){ if(!screenFlash)return; sfEl.style.background='#fff';sfEl.style.transition='none';sfEl.style.opacity='0.85';sfEl.style.display='block'; void sfEl.offsetWidth; sfEl.style.transition='opacity 0.5s ease-out';sfEl.style.opacity='0'; setTimeout(function(){sfEl.style.display='none';sfEl.style.transition='';},520); }

// ── URL change watcher ────────────────────────────────────────────────────────
var lastHref=window.location.href;
var lastKW=getKW();
setInterval(function(){
  if(window.location.href===lastHref)return;
  lastHref=window.location.href;
  // Only reset if we're actually on a search page with a changed keyword
  // Navigating to a seller page (/usr/) or listing page (/itm/) and back
  // should NOT wipe seen — those pages don't change what we're monitoring
  var isSearchPage=/\/sch\//.test(window.location.pathname);
  var newKW=getKW();
  if(!isSearchPage) return; // seller page, listing page etc — ignore
  if(newKW===lastKW) return; // same search, just URL params changed — ignore
  lastKW=newKW;
  var nu=buildUrls();SEARCH=nu.bin;SEARCH_AUCTION=nu.auction;SEARCH_KW=newKW;
  seen.clear();baseline=false;totalNew=0;checks=0;binListings=[];
  localStorage.removeItem('ebm_seen');
  document.getElementById('ebm-new').textContent='0';document.getElementById('ebm-track').textContent='—';document.getElementById('ebm-chk').textContent='0';
  document.getElementById('ebm-list').innerHTML='<div id="ebm-empty">Waiting for new listings…</div>';
  document.getElementById('ebm-head-title').textContent='📡 '+SEARCH_KW;
  auctionSeen.clear();auctionOnlyIds.clear();auctionBaseline=false;auctionItems={};Object.keys(snipeQueue).forEach(function(id){clearTimeout(snipeQueue[id]);});snipeQueue={};
  document.getElementById('ebm-auction-list').innerHTML='<div id="ebm-auction-empty">Switch to this tab to load auctions.</div>';
  poll();
},1000);

// ── Poll ──────────────────────────────────────────────────────────────────────
function jitter(ms){ return ms + Math.floor((Math.random()-0.5)*ms*0.3); }

function poll(){
  var myGen=speedGen;
  lastPoll=Date.now();checks++;
  document.getElementById('ebm-chk').textContent=checks;
  document.getElementById('ebm-status').textContent='checking…';

  fetch(SEARCH+'&_nc='+Date.now(),{
    credentials:'include',
    headers:{'Accept':'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8','Accept-Language':'en-US,en;q=0.9','Cache-Control':'no-cache','Pragma':'no-cache','Upgrade-Insecure-Requests':'1'}
  }).then(function(resp){
    if(myGen!==speedGen)return null;
    if(!resp.ok){document.getElementById('ebm-status').textContent='⏸ '+resp.status+' — waiting…';if(pollTimer)clearTimeout(pollTimer);pollTimer=setTimeout(poll,90000);return null;}
    return resp.text();
  }).then(function(html){
    if(!html)return;
    if(html.includes('Access Denied')||html.includes('errors.edgesuite')){document.getElementById('ebm-status').textContent='⏸ blocked — waiting 90s…';if(pollTimer)clearTimeout(pollTimer);pollTimer=setTimeout(poll,90000);return;}
    if(pollTimer)clearTimeout(pollTimer);
    pollTimer=setTimeout(poll,jitter(POLL_MS));

    var doc=new DOMParser().parseFromString(html,'text/html'),listings=parseDoc(doc);
    var ids=new Set(listings.map(function(l){return l.id;}));

    if(!baseline){
      ids.forEach(function(id){seen.add(id);});
      persistSeen();
      baseline=true;document.getElementById('ebm-track').textContent=seen.size;document.getElementById('ebm-status').textContent='watching '+seen.size;
      var toShow=filterMode==='lots'?listings.filter(isLot):filterMode==='new'?listings.filter(isNewSeller):listings;
      toShow.slice(0,5).forEach(function(l){addCard(l);}); return;
    }

    var fresh=listings.filter(function(l){return !seen.has(l.id)&&!auctionOnlyIds.has(l.id);});
    ids.forEach(function(id){seen.add(id);});
    if(seen.size>2000){var arr=Array.from(seen);arr.splice(0,arr.length-1000);seen=new Set(arr);}
    persistSeen();
    document.getElementById('ebm-track').textContent=seen.size;

    if(!fresh.length){document.getElementById('ebm-status').textContent=new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',second:'2-digit'});return;}

    chime();flash();doScreenFlash();
    var toShow=filterMode==='lots'?fresh.filter(isLot):filterMode==='new'?fresh.filter(isNewSeller):fresh;
    if(toShow.length){toShow.forEach(function(l){addCard(l);});sendNtfy(toShow);}
    document.getElementById('ebm-status').textContent=new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',second:'2-digit'});
  }).catch(function(){
    document.getElementById('ebm-status').textContent='error — retrying…';
    if(pollTimer)clearTimeout(pollTimer);
    pollTimer=setTimeout(poll,jitter(POLL_MS));
  });
}

// ── Speed ─────────────────────────────────────────────────────────────────────
document.getElementById('eth-speed').addEventListener('input',function(){document.getElementById('eth-speed-val').textContent=SPEED_LABELS[parseInt(this.value)];});
document.getElementById('eth-speed').addEventListener('change',function(){
  var step=parseInt(this.value);POLL_MS=SPEED_STEPS[step];localStorage.setItem('ebm_speed',step);document.getElementById('eth-speed-val').textContent=SPEED_LABELS[step];
  speedGen++;if(pollTimer)clearTimeout(pollTimer);poll();
});
(function(){var step=parseInt(localStorage.getItem('ebm_speed')||'3');POLL_MS=SPEED_STEPS[step];document.getElementById('eth-speed').value=step;document.getElementById('eth-speed-val').textContent=SPEED_LABELS[step];})();

// ── Visibility & watchdog ─────────────────────────────────────────────────────
document.addEventListener('visibilitychange',function(){if(document.visibilityState==='visible'){if(pollTimer)clearTimeout(pollTimer);poll();}});
setInterval(function(){if(baseline&&(Date.now()-lastPoll)>Math.max(POLL_MS*3,30000)){document.getElementById('ebm-status').textContent='restarting…';speedGen++;if(pollTimer)clearTimeout(pollTimer);poll();}},15000);

// ── Start ─────────────────────────────────────────────────────────────────────
setTimeout(poll,1500);

})();
