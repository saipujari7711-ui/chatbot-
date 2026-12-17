const $ = (id) => document.getElementById(id);
let chats = [], currentId = null, busy = false;
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function api(url, options = {}) {
  const response = await fetch(url, { ...options, headers: { "Content-Type": "application/json", ...(options.headers || {}) } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Request failed.");
  return data;
}
function showLogin() { $("app").classList.add("hidden"); $("login-screen").classList.remove("hidden"); $("password").focus(); }
function showApp() { $("login-screen").classList.add("hidden"); $("app").classList.remove("hidden"); refreshChats(); }
async function boot() {
  try { const state = await api("/api/session"); state.authenticated ? showApp() : showLogin(); }
  catch { showLogin(); }
}
$("login-form").addEventListener("submit", async e => {
  e.preventDefault(); $("login-error").textContent = "";
  try { await api("/api/login", { method:"POST", body:JSON.stringify({password:$("password").value}) }); $("password").value=""; showApp(); }
  catch(err) { $("login-error").textContent=err.message; }
});
$("logout").addEventListener("click", async () => { await api("/api/logout",{method:"POST"}); showLogin(); });
async function refreshChats() {
  try { const data=await api("/api/chats"); chats=data.chats; renderHistory(); }
  catch(err) { if(err.message.includes("unlock")) showLogin(); else toast(err.message); }
}
function renderHistory() {
  $("history").innerHTML = chats.length ? chats.map(c => `<div class="history-item ${c.id===currentId?'active':''}" data-id="${escapeHtml(c.id)}"><span class="history-title">${escapeHtml(c.title)}</span><span class="history-actions"><button data-action="rename" title="Rename">✎</button><button data-action="delete" title="Delete">×</button></span></div>`).join("") : '<p class="empty">Your conversations will appear here.</p>';
}
$("history").addEventListener("click", async e => {
  const item=e.target.closest(".history-item"); if(!item) return;
  const id=item.dataset.id, action=e.target.closest("button")?.dataset.action;
  if(action==="delete") { if(!confirm("Delete this conversation?")) return; await api("/api/chats/"+id,{method:"DELETE"}); if(currentId===id) newChat(); await refreshChats(); }
  else if(action==="rename") { const c=chats.find(x=>x.id===id); const title=prompt("Conversation name",c?.title||""); if(title?.trim()) { await api("/api/chats/"+id,{method:"PATCH",body:JSON.stringify({title:title.trim()})}); await refreshChats(); } }
  else await loadChat(id);
});
function newChat() { currentId=null; $("messages").innerHTML='<div id="welcome" class="welcome"><div class="welcome-icon">✦</div><p class="eyebrow">A SPACE TO THINK</p><h1>What can I help<br>you with today?</h1><p class="muted">Ask a question, explore an idea, or create something.</p><div class="suggestions"><button data-prompt="Explain pointers in C with a simple example">Explain C pointers</button><button data-prompt="Help me plan my week productively">Plan my week</button><button data-prompt="Write a clean responsive HTML component">Build something</button></div></div>'; renderHistory(); }
$("new-chat").addEventListener("click",()=>{newChat();$("sidebar").classList.remove("open");});
$("open-sidebar").addEventListener("click",()=>$("sidebar").classList.add("open"));
$("close-sidebar").addEventListener("click",()=>$("sidebar").classList.remove("open"));
$("theme-toggle").addEventListener("click",()=>{document.body.classList.toggle("light");localStorage.setItem("myai_theme",document.body.classList.contains("light")?"light":"dark");});
if(localStorage.getItem("myai_theme")==="light") document.body.classList.add("light");
async function loadChat(id) {
  const data=await api("/api/chats/"+id); currentId=id; $("messages").innerHTML="";
  data.messages.forEach(m=>appendMessage(m.role,m.content,m.provider,m.image_data,false));
  $("sidebar").classList.remove("open"); renderHistory();
}
function appendMessage(role,content,provider,imageData,tools=true) {
  const welcome=$("welcome"); if(welcome) welcome.remove();
  const wrap=document.createElement("article"); wrap.className="message "+role;
  const label=role==="assistant"?(provider||"MY AI").toUpperCase():"YOU";
  const body=imageData?'<img alt="Generated image" src="'+imageData+'">':escapeHtml(content).replace(/```([\s\S]*?)```/g,(_,code)=>'<pre><code>'+code.trim()+'</code></pre>').replace(/`([^`]+)`/g,'<code>$1</code>').replace(/\*\*(.+?)\*\*/g,'<strong>$1</strong>');
  wrap.innerHTML='<div class="role-label">'+label+'</div><div class="bubble">'+body+'</div>'+(tools&&role==="assistant"?'<div class="message-tools"><button data-copy>Copy</button></div>':"");
  if(tools&&role==="assistant") wrap.querySelector("[data-copy]").addEventListener("click",()=>navigator.clipboard.writeText(content).then(()=>toast("Copied")));
  $("messages").appendChild(wrap); $("messages").scrollTop=$("messages").scrollHeight;
  return wrap;
}
$("messages").addEventListener("click",e=>{const b=e.target.closest("[data-prompt]");if(b){$("message").value=b.dataset.prompt;sendMessage();}});
$("composer").addEventListener("submit",e=>{e.preventDefault();sendMessage();});
$("message").addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();sendMessage();}});
$("message").addEventListener("input",e=>{e.target.style.height="auto";e.target.style.height=Math.min(e.target.scrollHeight,150)+"px";});
async function sendMessage() {
  const input=$("message"), text=input.value.trim(); if(!text||busy)return;
  busy=true; $("send").disabled=true; input.value="";input.style.height="auto";
  appendMessage("user",text,"",null,false);
  const waiting=appendMessage("assistant","Thinking…",$("provider").value,null,false);
  try {
    const data=await api("/api/chat",{method:"POST",body:JSON.stringify({conversationId:currentId,message:text,provider:$("provider").value})});
    currentId=data.conversationId; waiting.remove();
    appendMessage("assistant",data.message.content,data.message.provider,data.message.image_data);
    await refreshChats();
  } catch(err) { waiting.querySelector(".bubble").textContent="Error: "+err.message; }
  finally {busy=false;$("send").disabled=false;input.focus();}
}
function toast(message) { const el=document.createElement("div");el.textContent=message;el.style.cssText="position:fixed;bottom:20px;left:50%;transform:translateX(-50%);padding:10px 16px;background:#343837;border-radius:10px;z-index:20";document.body.appendChild(el);setTimeout(()=>el.remove(),2200); }
boot();