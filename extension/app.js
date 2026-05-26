'use strict';
var openTabs=[],domainGroups=[],currentPage='tabs',historyOffset=0;
var HISTORY_BATCH=30;

/* ==== Chrome Tabs ==== */
async function fetchOpenTabs(){
  try{var eid=chrome.runtime.id;var nu='chrome-extension://'+eid+'/index.html';var tabs=await chrome.tabs.query({});
  openTabs=tabs.map(function(t){return{id:t.id,url:t.url,title:t.title,windowId:t.windowId,active:t.active,isTabOut:t.url===nu||t.url==='chrome://newtab/'};});}catch(e){openTabs=[];}
}
async function closeTabsByUrls(urls){
  if(!urls||!urls.length)return;var hosts=[],exact=new Set();
  urls.forEach(function(u){if(u.startsWith('file://'))exact.add(u);else try{hosts.push(new URL(u).hostname);}catch(e){}});
  var all=await chrome.tabs.query({});
  var ids=all.filter(function(t){var u=t.url||'';if(u.startsWith('file://')&&exact.has(u))return true;try{return hosts.indexOf(new URL(u).hostname)>=0;}catch(e){return false;}}).map(function(t){return t.id;});
  if(ids.length>0)await chrome.tabs.remove(ids);await fetchOpenTabs();
}
async function closeTabsExact(urls){
  if(!urls||!urls.length)return;var s=new Set(urls);var all=await chrome.tabs.query({});
  var ids=all.filter(function(t){return s.has(t.url);}).map(function(t){return t.id;});
  if(ids.length>0)await chrome.tabs.remove(ids);await fetchOpenTabs();
}
async function focusTab(url){
  if(!url)return;var all=await chrome.tabs.query({});var cw=await chrome.windows.getCurrent();
  var m=all.filter(function(t){return t.url===url;});
  if(!m.length){try{var h=new URL(url).hostname;m=all.filter(function(t){try{return new URL(t.url).hostname===h;}catch(e){return false;}});}catch(e){}}
  if(!m.length)return;var mt=m.find(function(t){return t.windowId!==cw.id;})||m[0];
  await chrome.tabs.update(mt.id,{active:true});await chrome.windows.update(mt.windowId,{focused:true});
}
async function closeDuplicateTabs(urls,keepOne){
  var all=await chrome.tabs.query({});var toClose=[];
  urls.forEach(function(u){var m=all.filter(function(t){try{return new URL(t.url).hostname===new URL(u).hostname;}catch(e){return false;}});
  if(keepOne&&m.length>1)toClose.push.apply(toClose,m.slice(1).map(function(t){return t.id;}));
  else if(!keepOne)toClose.push.apply(toClose,m.map(function(t){return t.id;}));});
  if(toClose.length>0)await chrome.tabs.remove([...new Set(toClose)]);await fetchOpenTabs();
}

/* ==== Utils ==== */
function getDomainFromUrl(url){try{var h=new URL(url).hostname;if(!h)return null;var p=h.split('.');if(p.length<=2)return h;if(p[0]==='www')return p.slice(1).join('.');return h;}catch(e){return null;}}
function friendlyDomain(d){var m={'google.com':'Google','youtube.com':'YouTube','github.com':'GitHub','gmail.com':'Gmail','x.com':'X','twitter.com':'X','linkedin.com':'LinkedIn','reddit.com':'Reddit','notion.so':'Notion','figma.com':'Figma','localhost':'Localhost'};return m[d]||d.split('.')[0].charAt(0).toUpperCase()+d.split('.')[0].slice(1);}
function esc(s){if(!s)return'';return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}

function getLandingPages(){
  return[{label:'Home',url:'https://www.google.com/',icon:'home',match:function(t){return t.url==='https://www.google.com/'||t.url==='https://www.google.com';}},
  {label:'Gmail',url:'https://mail.google.com/mail/u/0/',icon:'mail',match:function(t){return t.url&&t.url.startsWith('https://mail.google.com');}},
  {label:'GitHub',url:'https://github.com/',icon:'code',match:function(t){return t.url&&/^https:\/\/github\.com\/?$/.test(t.url);}},
  {label:'LinkedIn',url:'https://www.linkedin.com/feed/',icon:'work',match:function(t){return t.url&&t.url.startsWith('https://www.linkedin.com/feed');}},
  {label:'YouTube',url:'https://www.youtube.com/',icon:'play_circle',match:function(t){return t.url&&/^https:\/\/www\.youtube\.com\/?$/.test(t.url);}},
  {label:'X',url:'https://x.com/',icon:'tag',match:function(t){return t.url&&/^https:\/\/(x\.com|twitter\.com)\/?$/.test(t.url);}}];
}
function getGroupIcon(d){var m={'__landing-pages__':'home','google.com':'search','youtube.com':'play_circle','github.com':'code','gmail.com':'mail','x.com':'tag','linkedin.com':'work','reddit.com':'forum','notion.so':'description','figma.com':'palette','localhost':'dns'};return m[d]||'language';}

/* ==== Group Tabs ==== */
function groupTabsByDomain(){
  var lps=getLandingPages(),matched=new Set(),groups=[];
  var lt=openTabs.filter(function(t){for(var i=0;i<lps.length;i++){if(lps[i].match(t)){matched.add(t.id);return true;}}return false;});
  if(lt.length>0)groups.push({domain:'__landing-pages__',tabs:lt,landingPages:lps.filter(function(lp){return lt.some(function(t){return lp.match(t);});})});
  var dm={};
  openTabs.forEach(function(tab){if(matched.has(tab.id))return;if(!tab.url||tab.url.startsWith('chrome')||tab.url.startsWith('about:'))return;var d=getDomainFromUrl(tab.url);if(!d)return;if(!dm[d])dm[d]=[];dm[d].push(tab);});
  Object.keys(dm).forEach(function(domain){var urls={};dm[domain].forEach(function(t){urls[t.url]=(urls[t.url]||0)+1;});groups.push({domain:domain,tabs:dm[domain],hasDupes:Object.values(urls).some(function(c){return c>1;})});});
  return groups;
}

/* ==== Sound + Confetti + Toast ==== */
function playCloseSound(){try{var c=new(window.AudioContext||window.webkitAudioContext)();var o=c.createOscillator(),g=c.createGain();o.connect(g);g.connect(c.destination);o.type='sine';o.frequency.setValueAtTime(800,c.currentTime);o.frequency.exponentialRampToValueAtTime(200,c.currentTime+0.3);g.gain.setValueAtTime(0.15,c.currentTime);g.gain.exponentialRampToValueAtTime(0.001,c.currentTime+0.3);o.start(c.currentTime);o.stop(c.currentTime+0.3);}catch(e){}}
function shootConfetti(x,y){var c=document.getElementById('confettiCanvas');if(!c){c=document.createElement('canvas');c.id='confettiCanvas';document.body.appendChild(c);}c.width=window.innerWidth;c.height=window.innerHeight;var ctx=c.getContext('2d');var cols=['#c8713a','#5a7a62','#5a6b7a','#b35a5a','#c8c6c6','#e7deda'];var ps=[];for(var i=0;i<50;i++)ps.push({x:x,y:y,vx:(Math.random()-0.5)*8,vy:(Math.random()-0.7)*8,s:Math.random()*5+2,c:cols[Math.floor(Math.random()*cols.length)],l:1,d:Math.random()*0.02+0.01,r:Math.random()*Math.PI*2,rs:(Math.random()-0.5)*0.2});var f=0;function a(){ctx.clearRect(0,0,c.width,c.height);var alive=false;ps.forEach(function(p){if(p.l<=0)return;alive=true;p.x+=p.vx;p.y+=p.vy;p.vy+=0.15;p.l-=p.d;p.r+=p.rs;ctx.save();ctx.translate(p.x,p.y);ctx.rotate(p.r);ctx.globalAlpha=p.l;ctx.fillStyle=p.c;ctx.fillRect(-p.s/2,-p.s/2,p.s,p.s);ctx.restore();});if(alive&&f<120){f++;requestAnimationFrame(a);}else ctx.clearRect(0,0,c.width,c.height);}a();}
function showToast(msg){var t=document.getElementById('toast'),tx=document.getElementById('toastText');if(!t||!tx)return;tx.textContent=msg;t.classList.add('show');clearTimeout(t._t);t._t=setTimeout(function(){t.classList.remove('show');},2500);}
function animateCardOut(c){c.classList.add('removing');setTimeout(function(){c.remove();},300);}

/* ==== Page Switch ==== */
function switchPage(page){
  currentPage=page;
  document.querySelectorAll('.page-content').forEach(function(p){p.style.display='none';});
  var t=document.getElementById('page-'+page);if(t)t.style.display='';
  document.querySelectorAll('.nav-item').forEach(function(n){var a=n.dataset.page===page;n.classList.toggle('active',a);var ic=n.querySelector('.material-symbols-outlined');if(ic)ic.style.fontVariationSettings=a?"'FILL' 1":"'FILL' 0";});
  if(page==='tabs')renderMissions();else if(page==='bookmarks')renderBookmarks();else if(page==='history')renderHistory();
}

/* ==== RENDER: TABS ==== */
function renderMissions(){
  domainGroups=groupTabsByDomain();var c=document.getElementById('openTabsMissions');if(!c)return;
  var real=openTabs.filter(function(t){return!t.isTabOut&&t.url&&!t.url.startsWith('chrome')&&!t.url.startsWith('about:');});
  var b=document.getElementById('tabOutDupeBanner');var dc=openTabs.filter(function(t){return t.isTabOut;}).length;
  if(b)b.style.display=dc>1?'flex':'none';var ce=document.getElementById('tabOutDupeCount');if(ce)ce.textContent=dc;
  var ca=document.getElementById('closeAllCount');if(ca)ca.textContent=real.length;
  c.innerHTML='';
  if(!domainGroups.length){c.innerHTML='<div style="text-align:center;padding:80px 20px;color:var(--on-surface-v);grid-column:1/-1"><span class="material-symbols-outlined" style="font-size:48px;opacity:0.3;display:block;margin-bottom:16px">tab</span><p style="font-family:var(--font-d);font-size:20px;font-weight:500;color:var(--on-surface);margin-bottom:8px">No open tabs</p><p style="font-size:14px">Enjoy the silence.</p></div>';return;}
  domainGroups.forEach(function(g){var card=document.createElement('div');card.className='group-card';var isL=g.domain==='__landing-pages__';var icon=isL?'home':getGroupIcon(g.domain);var label=isL?'Homepages':friendlyDomain(g.domain);var maxS=isL?6:5;var vis=g.tabs.slice(0,maxS);var extra=g.tabs.length-maxS;var th='';
  if(isL&&g.landingPages){th='<div class="tab-list">'+g.landingPages.map(function(lp){var mt=g.tabs.find(function(t){return lp.match(t);});var dc=g.tabs.filter(function(t){return lp.match(t);}).length;var bd=dc>1?'<span class="badge-count">'+dc+'x</span>':'';return'<div class="tab-item" data-url="'+(mt?mt.url:lp.url)+'"><span class="tab-title">'+lp.label+bd+'</span></div>';}).join('')+'</div>';}
  else{var uc={};g.tabs.forEach(function(t){uc[t.url]=(uc[t.url]||0)+1;});th='<div class="tab-list">'+vis.map(function(tab){var ti=tab.title||tab.url||'Untitled';var bd=(uc[tab.url]||0)>1?'<span class="badge-count">'+uc[tab.url]+'x</span>':'';return'<div class="tab-item" data-url="'+tab.url+'"><span class="tab-title">'+esc(ti)+bd+'</span></div>';}).join('');if(extra>0)th+='<div class="tab-collapse">+'+extra+' more tabs</div>';th+='</div>';}
  var dh='';if(g.hasDupes){var du=[];var seen={};g.tabs.forEach(function(t){if(seen[t.url])du.push(encodeURIComponent(t.url));seen[t.url]=1;});dh='<button class="card-action-btn btn-dedup" data-action="dedup-keep-one" data-dupe-urls="'+du.join(',')+'">Close duplicates</button>';}
  var did='domain-'+g.domain.replace(/[^a-z0-9]/g,'-');
  card.innerHTML='<div class="card-header"><div class="card-header-left"><div class="card-icon"><span class="material-symbols-outlined">'+icon+'</span></div><div><div class="card-title">'+esc(label)+'</div><div class="card-count">'+g.tabs.length+' Tab'+(g.tabs.length!==1?'s':'')+'</div></div></div><button class="card-close" data-action="close-domain-tabs" data-domain-id="'+did+'" title="Close all"><span class="material-symbols-outlined">close</span></button></div>'+th+'<div class="card-footer"><button class="card-action-btn btn-hibernate" data-action="close-domain-tabs" data-domain-id="'+did+'">Hibernate</button><button class="card-action-btn btn-focus" data-action="focus-domain" data-domain="'+g.domain+'">Focus</button>'+dh+'</div>';
  c.appendChild(card);});
}

/* ==== RENDER: BOOKMARKS (Chrome Bookmarks API) ==== */
var DOM_ICONS={'github.com':'code','figma.com':'palette','notion.so':'description','youtube.com':'play_circle','reddit.com':'forum','linkedin.com':'work','gmail.com':'mail','stackoverflow.com':'help','dev.to':'code','medium.com':'article','localhost':'dns','processon.com':'account_tree','baidu.com':'search','zhihu.com':'help','juejin.cn':'code','csdn.net':'code'};
var FOLD_ICONS={'dev':'code','编程':'code','技术':'code','前端':'code','设计':'palette','read':'auto_stories','阅读':'auto_stories','文章':'auto_stories','博客':'auto_stories','tool':'build','工具':'build','收藏':'bookmark','常用':'star','work':'work','工作':'work','公司':'business','学习':'school','news':'newspaper','周刊':'newspaper','社交':'tag','国外':'public','foreign':'public'};
function getDomIcon(d){for(var k in DOM_ICONS)if(d.indexOf(k)>=0)return DOM_ICONS[k];return'language';}
function getFoldIcon(n){var l=(n||'').toLowerCase();for(var k in FOLD_ICONS)if(l.indexOf(k)>=0)return FOLD_ICONS[k];return'folder';}
function flattenBm(nodes){var r=[];function w(ns){ns.forEach(function(n){if(n.url)r.push({id:n.id,title:n.title||'',url:n.url,dateAdded:n.dateAdded});if(n.children)w(n.children);});}w(nodes);return r;}
function buildFolderMap(nodes,p){var map={};function w(ns,cp){ns.forEach(function(n){var mp=cp?(cp+' / '+(n.title||'Other')):(n.title||'Root');if(n.url)map[n.id]=cp||'Other';if(n.children)w(n.children,mp);});}w(nodes,p||'');return map;}

async function renderBookmarks(){
  console.log('[TabOut] renderBookmarks called');
  var grid=document.getElementById('bookmarksGrid'),empty=document.getElementById('bookmarksEmpty');
  if(!grid||!empty)return;
  var allBm=[],fm={};
  try{var tree=await chrome.bookmarks.getTree();console.log('[TabOut] tree:',JSON.stringify(tree).substring(0,200));
  allBm=flattenBm(tree);fm=buildFolderMap(tree);console.log('[TabOut] bookmarks:',allBm.length,'folders:',Object.keys(fm).length);}
  catch(e){console.error('[TabOut] bookmarks error:',e);grid.style.display='none';empty.style.display='';return;}
  if(!allBm.length){console.log('[TabOut] no bookmarks found');grid.style.display='none';empty.style.display='';return;}
  grid.style.display='';empty.style.display='none';
  var fg={};allBm.forEach(function(bm){var f=fm[bm.id]||'Other';if(!fg[f])fg[f]=[];fg[f].push(bm);});
  var cats=Object.keys(fg).map(function(f){return{label:f.split(' / ').pop()||f,fullLabel:f,icon:getFoldIcon(f),items:fg[f]};});
  cats.sort(function(a,b){var aB=a.fullLabel.indexOf('Bookmarks bar')>=0||a.fullLabel.indexOf('书签栏')>=0;var bB=b.fullLabel.indexOf('Bookmarks bar')>=0||b.fullLabel.indexOf('书签栏')>=0;if(aB&&!bB)return-1;if(!aB&&bB)return 1;return b.items.length-a.items.length;});
  if(cats.length===1&&cats[0].items.length>8){var cat=cats[0];var dm={};cat.items.forEach(function(bm){var d='other';try{d=new URL(bm.url).hostname.replace('www.','');}catch(e){}if(!dm[d])dm[d]=[];dm[d].push(bm);});cats=Object.keys(dm).sort(function(a,b){return dm[b].length-dm[a].length;}).map(function(d){return{label:friendlyDomain(d),fullLabel:d,icon:getDomIcon(d),items:dm[d]};});}
  grid.innerHTML='';cats.forEach(function(cat,idx){var card=document.createElement('div');var isL=idx===0&&cat.items.length>4;card.className='bento-card'+(isL?' bento-card-lg':' bento-card-sm');var mx=isL?4:3;var vis=cat.items.slice(0,mx);var ext=cat.items.length-mx;
  var ih=vis.map(function(item){var d='';try{d=new URL(item.url).hostname.replace('www.','');}catch(e){}return'<a class="bento-item" href="#" data-action="open-bookmark" data-bookmark-url="'+esc(item.url)+'"><div class="bento-item-header"><span class="bento-item-title">'+esc(item.title||'Untitled')+'</span><span class="material-symbols-outlined">open_in_new</span></div><span class="bento-item-desc">'+esc(d)+'</span></a>';}).join('');
  var eh=ext>0?'<span class="bento-tag" style="cursor:default;opacity:0.7">+'+ext+' more</span>':'';
  card.innerHTML='<div class="bento-header"><div class="bento-header-left"><div class="bento-icon"><span class="material-symbols-outlined">'+cat.icon+'</span></div><h3 class="bento-title">'+esc(cat.label)+'</h3></div><span class="bento-count">'+cat.items.length+' saved</span></div><div class="'+(isL?'bento-items-grid':'')+'">'+ih+eh+'</div>';grid.appendChild(card);});
}

/* ==== RENDER: HISTORY ==== */
async function fetchHist(off,max){try{var items=await chrome.history.search({text:'',startTime:Date.now()-7*24*60*60*1000,maxResults:(off||0)+(max||HISTORY_BATCH)});return items.slice(off||0);}catch(e){return[];}}
function getFreqSites(items){var dc={};items.forEach(function(it){try{var d=new URL(it.url).hostname;if(!d||d.startsWith('chrome')||d.startsWith('about:'))return;if(!dc[d])dc[d]={c:0,t:it.title||d};dc[d].c+=it.visitCount||1;}catch(e){}});return Object.keys(dc).sort(function(a,b){return dc[b].c-dc[a].c;}).slice(0,5).map(function(d){return{domain:d,title:dc[d].t,count:dc[d].c};});}
function getHistIcon(d){var m={'github.com':'code','figma.com':'design_services','notion.so':'article','youtube.com':'play_arrow','stackoverflow.com':'help','linkedin.com':'work','medium.com':'article','dev.to':'code','reddit.com':'forum','google.com':'search','localhost':'dns'};return m[d]||'language';}
function groupByDate(items){var g={},now=new Date(),today=now.toDateString(),yesterday=new Date(now-864e5).toDateString();items.forEach(function(it){var d=new Date(it.lastVisitTime||0),ds=d.toDateString();var label=ds===today?'Today':ds===yesterday?'Yesterday':d.toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});if(!g[label])g[label]=[];g[label].push(it);});return g;}

async function renderHistory(append){
  var items=await fetchHist(historyOffset);var grid=document.getElementById('frequentGrid'),tl=document.getElementById('historyTimeline');
  if(!grid||!tl)return;
  var all=await fetchHist(0,200);var freq=getFreqSites(all);
  grid.innerHTML=freq.map(function(s){return'<a class="frequent-card" href="#" data-action="focus-history" data-url="https://'+s.domain+'"><div class="frequent-icon"><span class="material-symbols-outlined">'+getHistIcon(s.domain)+'</span></div><span class="frequent-label">'+esc(s.domain)+'</span></a>';}).join('');
  if(!append)tl.innerHTML='';var groups=groupByDate(items);
  Object.keys(groups).forEach(function(dl){if(tl.querySelector('[data-date="'+dl+'"]'))return;
  var g=document.createElement('div');g.className='timeline-date-group';g.dataset.date=dl;var isF=!tl.children.length;
  g.innerHTML='<div class="timeline-dot '+(isF?'primary':'muted')+'"></div><h4 class="timeline-date">'+esc(dl)+'</h4><div class="timeline-items">'+groups[dl].map(function(it){var dm='';try{dm=new URL(it.url).hostname;}catch(e){}return'<div class="timeline-item" data-action="focus-history" data-url="'+esc(it.url)+'"><div class="timeline-item-left"><span class="timeline-time">'+new Date(it.lastVisitTime||0).toLocaleTimeString('en-US',{hour:'2-digit',minute:'2-digit',hour12:false})+'</span><div class="timeline-item-icon"><span class="material-symbols-outlined">'+getHistIcon(dm)+'</span></div><div class="timeline-item-info"><span class="timeline-item-title">'+esc(it.title||'Untitled')+'</span><span class="timeline-item-domain">'+esc(dm)+'</span></div></div><button class="timeline-item-close" data-action="delete-history" title="Remove"><span class="material-symbols-outlined">close</span></button></div>';}).join('')+'</div>';tl.appendChild(g);});
  var lm=document.getElementById('loadMoreHistory');if(lm)lm.style.display=items.length<HISTORY_BATCH?'none':'';
}

/* ==== EVENTS ==== */
document.addEventListener('click',async function(e){
  var ae=e.target.closest('[data-action]'),ne=e.target.closest('[data-page]');
  if(ne&&!ae){e.preventDefault();if(ne.dataset.page)switchPage(ne.dataset.page);return;}
  if(!ae)return;var action=ae.dataset.action,card=ae.closest('.group-card');
  if(ae.classList.contains('tab-item')||ae.closest('.tab-item')){var it=ae.classList.contains('tab-item')?ae:ae.closest('.tab-item');if(it&&it.dataset.url){focusTab(it.dataset.url);window.close();}return;}
  if(action==='open-bookmark'||action==='focus-history'){e.preventDefault();var url=ae.dataset.bookmarkUrl||ae.dataset.url;if(url){focusTab(url);window.close();}return;}
  if(action==='delete-history'){e.stopPropagation();var ti=ae.closest('.timeline-item');if(ti&&chrome.history){try{await chrome.history.deleteUrl({url:ti.dataset.url||''});}catch(e){}ti.style.opacity='0';setTimeout(function(){ti.remove();},200);}return;}
  if(action==='close-tabout-dupes'){var tc=openTabs.filter(function(t){return t.isTabOut;}).slice(1).map(function(t){return t.id;});if(tc.length>0)await chrome.tabs.remove(tc);await fetchOpenTabs();renderMissions();showToast('Closed duplicate Tab Out tabs');return;}
  if(action==='focus-domain'){var g=domainGroups.find(function(gr){return gr.domain===ae.dataset.domain;});if(g&&g.tabs.length>0){focusTab(g.tabs[0].url);window.close();}return;}
  if(action==='close-domain-tabs'){var dg=domainGroups.find(function(gr){return'domain-'+gr.domain.replace(/[^a-z0-9]/g,'-')===ae.dataset.domainId;});if(!dg)return;var urls=dg.tabs.map(function(t){return t.url;});if(dg.domain==='__landing-pages__')await closeTabsExact(urls);else await closeTabsByUrls(urls);if(card){playCloseSound();animateCardOut(card);}showToast('Closed '+urls.length+' tab'+(urls.length!==1?'s':'')+' from '+(dg.domain==='__landing-pages__'?'Homepages':friendlyDomain(dg.domain)));renderMissions();return;}
  if(action==='dedup-keep-one'){var du=(ae.dataset.dupeUrls||'').split(',').map(function(u){return decodeURIComponent(u);}).filter(Boolean);if(!du.length)return;await closeDuplicateTabs(du,true);playCloseSound();showToast('Closed duplicates, kept one copy each');renderMissions();return;}
  if(action==='close-all-open-tabs'){var au=openTabs.filter(function(t){return t.url&&!t.url.startsWith('chrome')&&!t.url.startsWith('about:');}).map(function(t){return t.url;});await closeTabsByUrls(au);playCloseSound();document.querySelectorAll('.group-card').forEach(function(c){shootConfetti(c.getBoundingClientRect().left+c.offsetWidth/2,c.getBoundingClientRect().top+c.offsetHeight/2);animateCardOut(c);});showToast('All tabs closed. Fresh start.');setTimeout(renderMissions,400);return;}
});
var lmb=document.getElementById('loadMoreHistory');if(lmb)lmb.addEventListener('click',function(){historyOffset+=HISTORY_BATCH;renderHistory(true);});
var chb=document.getElementById('clearHistoryBtn');if(chb)chb.addEventListener('click',async function(){if(chrome.history){await chrome.history.deleteAll();historyOffset=0;renderHistory();showToast('History cleared');}});

/* ==== SEARCH ==== */
function setupSearch(){
  var ti=document.getElementById('searchInput');if(ti)ti.addEventListener('input',function(){var q=ti.value.toLowerCase().trim();document.querySelectorAll('#openTabsMissions .group-card').forEach(function(c){if(!q){c.style.display='';return;}var t=(c.querySelector('.card-title')||{}).textContent||'';var m=t.toLowerCase().indexOf(q)>=0;c.querySelectorAll('.tab-title').forEach(function(s){if(s.textContent.toLowerCase().indexOf(q)>=0)m=true;});c.style.display=m?'':'none';});});
  var bi=document.getElementById('bookmarkSearch');if(bi)bi.addEventListener('input',function(){var q=bi.value.toLowerCase().trim();document.querySelectorAll('#bookmarksGrid .bento-card').forEach(function(c){if(!q){c.style.display='';return;}var t=(c.querySelector('.bento-title')||{}).textContent||'';var m=t.toLowerCase().indexOf(q)>=0;c.querySelectorAll('.bento-item-title').forEach(function(s){if(s.textContent.toLowerCase().indexOf(q)>=0)m=true;});c.style.display=m?'':'none';});});
  var hi=document.getElementById('historySearch');if(hi)hi.addEventListener('input',function(){var q=hi.value.toLowerCase().trim();document.querySelectorAll('#historyTimeline .timeline-item').forEach(function(i){if(!q){i.style.display='';return;}var t=(i.querySelector('.timeline-item-title')||{}).textContent||'';var d=(i.querySelector('.timeline-item-domain')||{}).textContent||'';i.style.display=(t.toLowerCase().indexOf(q)>=0||d.toLowerCase().indexOf(q)>=0)?'':'none';});});
}

/* ==== INIT ==== */

/* ==== Theme ==== */
function applyTheme(theme){
  document.documentElement.setAttribute('data-theme',theme);
  var icon=document.getElementById('themeIcon');
  var label=document.getElementById('themeLabel');
  if(icon&&label){icon.textContent=theme==='dark'?'light_mode':'dark_mode';label.textContent=theme==='dark'?'Light Mode':'Dark Mode';}
}
function setupTheme(){
  chrome.storage.local.get('tabout-theme',function(r){
    var theme=(r&&r['tabout-theme'])||'dark';
    applyTheme(theme);
  });
  var btn=document.getElementById('themeToggle');
  if(btn)btn.addEventListener('click',function(){
    var current=document.documentElement.getAttribute('data-theme')||'dark';
    var next=current==='dark'?'light':'dark';
    applyTheme(next);
    chrome.storage.local.set({'tabout-theme':next});
  });
}
async function init(){
  setupTheme();
  await fetchOpenTabs();renderMissions();setupSearch();
  document.querySelectorAll('.nav-item[data-page]').forEach(function(n){n.addEventListener('click',function(e){e.preventDefault();switchPage(n.dataset.page);});});
  document.querySelectorAll('.bottom-action[data-page]').forEach(function(b){b.addEventListener('click',function(){switchPage(b.dataset.page);});});
  var sb=document.getElementById('syncBtn');if(sb)sb.addEventListener('click',async function(){await fetchOpenTabs();renderMissions();showToast('Tabs refreshed');});
  var bs=document.getElementById('bottomSync');if(bs)bs.addEventListener('click',async function(){await fetchOpenTabs();renderMissions();showToast('Tabs refreshed');});
  var ba=document.getElementById('bottomAdd');if(ba)ba.addEventListener('click',function(){chrome.tabs.create({url:'chrome://newtab/'});});
  var mm=document.getElementById('mobileMenuBtn');if(mm)mm.addEventListener('click',function(){document.getElementById('sidebar').classList.toggle('open');});
}
init();
