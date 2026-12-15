const $=s=>document.querySelector(s),main=$('article'),modal=$('dialog'),icon=n=>'<i style="--i:url(i/'+n+'.svg)"></i>',btn=(s,a,c='')=>'<button class="'+c+'" onclick="'+a+'">'+s+'</button>',esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
let decks=[
['Cell Biology','dna','#9adbb5',8,2,126,'Which organelle produces most of a cell’s ATP?','Mitochondria','What is the basic unit of life?','The cell'],
['Japanese N5','languages','#f3a1a9',5,3,240,'What does 水 mean?','Water · みず (mizu)','What does 山 mean?','Mountain · やま (yama)'],
['Neuroscience','brain','#b9a5fa',3,1,84,'What carries signals away from the neuron’s cell body?','The axon','What insulates an axon?','The myelin sheath'],
['World History','landmark','#efc389',2,0,162,'When did the Berlin Wall fall?','1989','When did World War I end?','1918'],
['Organic Chemistry','atom','#93bfec',0,0,98,'What is the simplest alkane?','Methane','What is the formula for ethane?','C₂H₆']]
let page=0,filter=false,queue=[],shown=false,game=false,score=0,seconds,interval,reviewed=0
const pages=['Dashboard','Decks','Play','Stats','Settings'],count=n=>decks.reduce((s,d)=>s+d[n],0),date=new Date().toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric'})
const logo='<div class=logo><svg viewBox="0 0 34 34"><rect x="1" y="6" width="24" height="25" rx="6" transform="rotate(-10 12 18)" fill="#6355ce"/><rect x="6" y="2" width="26" height="26" rx="6" fill="#9884ff"/><path fill="white" d="M19 5L11 17H18L16 25L27 12H20L23 5Z"/></svg>Study Sprint</div>'
let done=16
function go(n=0){
if(document.body.classList.contains('studying'))pauseStudy();document.body.classList.remove('studying');workspace=-1;
history.replaceState(null,'',location.pathname+location.search+(['','#decks','#play','#stats','#settings'][n]))
clearInterval(interval);modal.close();page=n;shown=false;queue=[];game=false;filter=false
$('aside').innerHTML=logo+pages.map((s,j)=>btn(icon(['layout-dashboard','layers','gamepad-2','chart-no-axes-column','settings'][j])+s,'go('+j+')',n===j?'active':'')).join('')+btn(icon('flame')+'12 days','go(3)','streak push')
document.body.dataset.page=n;window.scrollTo(0,0)
if(n<2)main.innerHTML='<header><h1>'+['Today','My decks','Play','Statistics'][n]+'</h1><p>'+[date,decks.length+' decks · '+count(5)+' cards','Timed practice','Last 7 days'][n]+'</p>'+btn(icon('upload')+'Import','create(true)','outline push')+btn(icon('plus')+'New deck','create()','primary')+'</header>'
let due=count(3),fresh=count(4),num=decks.filter(d=>d[3]).length
let hero=heroPanel(due,fresh,num)
let list='<section class="panel decks"><div class=title><h2>'+(n?'Deck library':'My decks')+'</h2>'+(n?'<div class=flex>'+btn(icon('bookmark')+'Saved ('+saved.size+')','savedList()','link')+btn(icon('book-open')+'Browse cards','browse()','link')+'</div>':btn('View all '+icon('chevron-right'),'go(1)','link'))+'</div><div id=rows></div></section>'
if(n===0)main.innerHTML+='<div class=grid>'+hero+progressPanel()+list+forecast()+'</div>'
if(n===1)library()
if(!n){rows();if(!prefs.forecast){$('.forecast').remove();$('.decks').style.gridColumn='1/-1'}}
if(n===2)playMenu()
if(n===3)stats();if(n===4)settings();wireForecast()
}
function progressPanel(){
let goal=prefs.goal,pct=Math.min(100,Math.round(done/goal*100)),week=''
for(let i=-6;i<=0;i++){
let d=new Date();d.setDate(d.getDate()+i)
week+='<div>'+d.toLocaleDateString('en',{weekday:'short'})+'<b class="'+(i?'done':'now')+'">'+icon('check')+'</b></div>'
}
return '<section class="panel progress"><div class=title><h2>Daily progress</h2>'+btn(icon('arrow-up-right'),'go(3)','statsLink')+'</div><div class=summary><div class=ring><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="43" fill="none" stroke="#313b52" stroke-width="10"/><circle cx="50" cy="50" r="43" fill="none" pathLength="100" stroke-dasharray="'+pct+' 100" stroke-linecap="round" stroke="#5ee2bb" stroke-width="10"/></svg>'+pct+'%</div><div><strong>'+done+' <span class=sub>of</span> '+goal+'</strong><p>Daily goal · '+count(3)+' due</p></div></div><div class=week>'+week+'</div></section>'
}
function forecast(){
let bars=[12,23,15,31,18,9,13].map((v,i)=>{let d=new Date();d.setDate(d.getDate()+i+1);return '<div class=bar>'+v+'<b style="height:'+v*2.7+'%"></b><small>'+d.toLocaleDateString('en',{weekday:'short'})+'</small></div>'}).join('')
return '<section class="panel forecast"><div class=title><h2>Review forecast</h2>'+icon('calendar-range')+'</div><p>121 cards due over the next 7 days</p><div class=chart>'+bars+'</div><div class="foot flex">'+icon('clock-3')+'Tomorrow<strong class=push>12 cards · 3 min</strong></div></section>'
}
function rows(){
$('#rows').innerHTML='<div class="row head"><span>Deck</span><span>Due</span><span>New</span><span>Mastery</span></div>'+decks.map((d,j)=>{
let v=[78,52,64,89,36][j]||0
return '<div class=row onclick="detail('+j+')">'+btn('<div class=cover style="color:'+d[2]+'">'+icon(d[1])+'</div><div>'+esc(d[0])+'<small>'+d[5]+' cards'+examCaption(j)+'</small></div>','event.stopPropagation();detail('+j+')','name')+[3,4].map(k=>d[k]?'<button class="count '+(k===3?'due':'new')+'" title="'+(k===3?'Review due cards':'Learn new cards')+'" aria-label="'+(k===3?'Review ':'Learn ')+d[k]+' cards in '+esc(d[0]).replaceAll('"','&quot;')+'" onclick="event.stopPropagation();start('+j+','+k+',true)">'+d[k]+'</button>':'<span class="'+(d[k]?k===3?'due':'new':'muted')+'">'+(d[k]||'–')+'</span>').join('')+'<div class="flex master"><div class=track><div style="width:'+v+'%;background:'+d[2]+'"></div></div>'+v+'%</div><button class=quick title="Study this deck" onclick="event.stopPropagation();start('+j+')"><svg viewBox="0 0 18 18"><path fill="currentColor" d="M4 3Q4 1 6 2L16 8Q17 9 16 10L6 16Q4 17 4 15Z"/></svg></button></div>'
}).join('')
}
function pop(title,html){modal.innerHTML='<div class=flex><h2>'+title+'</h2>'+btn(icon('x'),'modal.close()','push')+'</div>'+html;modal.showModal()}
function create(importing=false,j=-1){
if(!importing){
pop(j<0?'Create deck':'Add card','<form>'+(j<0?'<input required maxlength=35 placeholder="Deck name" id=deckname>':'')+'Question<textarea required rows=3 id=front></textarea>Answer<textarea required rows=5 id=back></textarea><button class=primary>Save in preview</button></form>')
$('form').onsubmit=e=>{e.preventDefault();if(j<0)j=decks.push([$('#deckname').value,'book-open','#99cebb',0,0,0])-1
let d=decks[j];if(d.ids)d.ids.push([d,d.length,4]);d.push($('#front').value,$('#back').value);d[4]++;d[5]++;go(1)};return}

pop(importing?'Import cards':j<0?'Create deck':'Add card','<form>'+(j<0?'<input required maxlength=35 placeholder="Deck name" id=deckname>':'')+'<p>'+(importing?'Paste one pair per line, separated by a tab.':'Enter a question and answer on separate lines.')+'</p><textarea required rows=5 placeholder="'+(importing?'France&#9;Paris':'Capital of France?&#10;Paris')+'"></textarea><p id=error></p><br><button class=primary>Save in preview</button></form>')
$('form').onsubmit=e=>{e.preventDefault();let lines=$('textarea').value.trim().split('\n'),pairs=importing?lines.map(l=>l.split('\t')):[lines];if(pairs.some(a=>a.length!==2||a.some(s=>!s.trim()))){$('#error').textContent='Check the question and answer format.';return}if(j<0)j=decks.push([$('#deckname').value,'book-open','#99cebb',0,0,0])-1;let d=decks[j];if(d.ids)pairs.forEach((a,i)=>d.ids.push([d,d.length+2*i,4]));d.push(...pairs.flat());d[4]+=pairs.length;d[5]+=pairs.length;go(1)}
}
let total
function start(j=-1,kind=3,only=false){
modal.close();let list=j<0?decks:[decks[j]]
queue=list.flatMap(d=>{
let available=d.ids||(d.ids=Array.from({length:d[3]+d[4]},(_,k)=>[d,k*2+6,k<d[3]?3:4]))
return j<0||only?available.filter(a=>a[2]===kind):available.slice()
})
if(!queue.length)queue=list.flatMap(d=>Array.from({length:(d.length-6)/2},(_,k)=>[d,k*2+6,0]))
if(!queue.length){if(j>=0)editor(j);return}
prepareQueue();if(queue.length)initSession()}
function rate(j){if(!shown||!queue.length)return;past.push({item:queue[0],j,typed});typed='';let item=queue.shift(),[d,k,kind]=item;log.push([d,k,j,kind]);if(!j)queue.push(item);else if(kind){d[kind]--;d.ids=d.ids.filter(a=>a!==item);done++}reviewed++;shown=false;card()}
function topbar(s){return '<header>'+btn(icon('arrow-left')+'Back','go(page)')+'<div class=push>'+s+'</div></header>'}
decks[0].push('Where is most DNA stored in a human cell?','The nucleus','What is the main component of plant cell walls?','Cellulose','Which organelle carries out photosynthesis?','The chloroplast','What structures assemble proteins?','Ribosomes','Which organelle sorts and packages proteins?','The Golgi apparatus','Which molecule carries genetic instructions to ribosomes?','Messenger RNA','What is diffusion of water across a selectively permeable membrane called?','Osmosis','What divides a nucleus into two genetically identical nuclei?','Mitosis')
decks[1].push('What does 月 mean?','Moon or month','What does 犬 mean?','Dog · いぬ (inu)','What does 雨 mean?','Rain · あめ (ame)','What does 本 mean?','Book · ほん (hon)','What does 花 mean?','Flower · はな (hana)','What does 火 mean?','Fire · ひ (hi)')
decks[2].push('Which brain region coordinates balance?','The cerebellum','What is the junction between neurons called?','A synapse')
const defaults={goal:40,timer:60,hardPlay:0,cap:100,newMax:20,retention:90,steps:10,leech:4,theme:0,layout:0,motion:true,playType:0,order:0,typed:false,times:true,shuffle:false,forecast:true,large:false,grade:false}
let prefs={...defaults,...JSON.parse(localStorage.getItem('sprintDemo10')||'{}')},typed='',log=[],period=30
function save(key,val){prefs[key]=val;if(key==="timer")play.time=val;if(key==="hardPlay")play.difficulty=val;if(key==="playType")play.type=val;applyLook();localStorage.setItem('sprintDemo10',JSON.stringify(prefs));document.body.classList.toggle('large',prefs.large)}
function reveal(){typed=$('#attempt')?.value||'';shown=true;card()}
function section(title,ico,html){return `<section class="panel box"><h2 class=flex>${icon(ico)}${title}</h2>${html}</section>`}
function settings(){
const option=(key,label,hint)=>`<label class=option><span>${label}<small>${hint}</small></span>${key==='goal'?`<input type=number min=1 max=500 value="${prefs.goal}" onchange="this.value=Math.max(1,Math.min(500,Math.round(+this.value)));save('goal',+this.value)">`:`<input role=switch type=checkbox ${prefs[key]?'checked':''} onchange="save('${key}',this.checked)">`}</label>`
main.innerHTML=`<header><h1>Settings</h1><p>Saved on this browser</p>${btn(icon('rotate-ccw')+'Restore defaults','resetPrefs()','outline push')}</header>
<div class=columns><div>
${section('Study preferences','sliders-horizontal',option('goal','Daily card goal','Set the target for your progress ring.')+option('typed','Type answers','Write an answer before revealing the back.')+option('shuffle','Shuffle cards','Mix the order of each study session.')+option('times','Show review intervals','See when each rating brings the card back.'))}
${section('Play','gamepad-2',option('grade','Count Play answers as reviews','Correct answers clear due cards. New cards stay in Learn.'))}
</div><div>
${section('Display','palette',option('large','Large card text','Increase question and answer size.')+option('forecast','Review forecast','Show the next seven days on Today.'))}
${section('Data & sync','database',`<p>Sample decks and study history reset on reload. Account sync is disconnected in this preview.</p><div class=bottom>${btn(icon('upload')+'Import cards','create(true)','outline') }${btn(icon('download')+'Export CSV','exportCsv()','outline')}</div>`)}
</div></div>`
settingsPlus()}
function resetPrefs(){pop('Restore defaults?','<p>Only preview preferences will change.</p><br>'+btn('Restore','prefs={...defaults};play.time=prefs.timer;play.type=0;play.difficulty=0;save(\'large\',false);go(4)','primary'))}
function cards(j=-1){return decks.flatMap((d,i)=>j<0||i===j?Array.from({length:(d.length-6)/2},(_,k)=>[d,6+2*k,0]):[])}
function exportCsv(j=-1){
let csv=['Deck,Question,Answer',...cards(j).map(([d,k])=>[d[0],d[k],d[k+1]].map(s=>'"'+s.replace(/^[=+@-]/,"'$&").replaceAll('"','""')+'"').join(','))].join('\r\n')
let a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));a.download='study-sprint-sample.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)}
function practice(items){if(!items.length){notify('Add a card first.');return}modal.close();queue=items.slice();initSession()}
function detail(j){let d=decks[j];pop(esc(d[0]),`<p>${d[5]} cards · ${d[3]} due · ${d[4]} new ${d.exam?' · Exam '+d.exam:''}</p><br>${btn('Study deck '+icon('arrow-right'),'start('+j+')','primary')}<br><br>${[['plus','Add card','create(false,'],['book-open','Browse cards','browse('],['graduation-cap','Exam prep · all sample cards','practice(cards('],['pen-line','Edit deck & exam date','edit('],['download','Export CSV','exportCsv(']].map(([i,t,a])=>btn(icon(i)+t,a+j+(i==='graduation-cap'?'))':')'))).join('')}`)}
function edit(j){let d=decks[j];pop('Edit deck',`<form>Deck name<input required maxlength=35 id=nm>Exam date<input type=date id=ex value="${d.exam||''}">Deck color<input type=color id=co value="${d[2]}"><button class=primary>Save changes</button></form>`);$('#nm').value=d[0];$('form').onsubmit=e=>{e.preventDefault();d[0]=$('#nm').value;d.exam=$('#ex').value;d[2]=$('#co').value;go(page)}}
function browse(j=-1){pop('Browse sample cards','<div id=results>'+cards(j).map(([d,k])=>`<details><summary>${esc(d[k])}</summary><p>${esc(d[k+1])}</p>${btn('Edit card','editCard('+decks.indexOf(d)+','+k+')','link')}</details>`).join('')+'</div>')}
function editCard(j,k){let d=decks[j];pop('Edit card','<form>Question<textarea required>'+esc(d[k])+'</textarea>Answer<textarea required id=back>'+esc(d[k+1])+'</textarea><button class=primary>Save changes</button></form>');$('form').onsubmit=e=>{e.preventDefault();d[k]=$('textarea').value;d[k+1]=$('#back').value;browse(j)}}
function day(i){let d=new Date();d.setDate(d.getDate()-i);return d.toLocaleDateString('en-US',{month:'short',day:'numeric'})}
const historyData=Array.from({length:365},(_,i)=>i<7?[16,44,31,49,18,38,22][i]:i===12||i>12&&i%11===0?0:Math.round(34+15*Math.sin(i*7)+13*Math.cos(i*4)))
function stats(){
const scoped=log.filter(([d])=>scope<0||d===decks[scope]),missRate=scope<0?.09:[.08,.12,.24,.06,.15][scope]||0;
let data=historyData.map(volume).slice(0,period).reverse(),base=data.reduce((a,b)=>a+b,0),a=[missRate,.17,.56].map(v=>Math.round(v*base));a.push(base-a.reduce((x,y)=>x+y))
scoped.forEach(x=>a[x[2]]++);data[data.length-1]+=scoped.length
let total=base+scoped.length,ret=!total?0:Math.round(100*(1-a[0]/(total||1))),mins=Math.round(total/4),colors=['#ff8d9d','#f7c47e','#a28cff','#53daba']
let steps=period===90?15:period,chunk=period/steps,vol=Array.from({length:steps},(_,i)=>data.slice(i*chunk,(i+1)*chunk).reduce((x,y)=>x+y)),max=Math.max(1,...vol)
let chart=vol.map((v,i)=>{let n=period-i*chunk-1;return `<div class=bar title="${day(n)}${chunk>1?' – '+day(n-chunk+1):''} · ${v} reviews">${period===7?v:''}<b style="height:${v/max*88}%"></b>${i%(period===7?1:period===30?5:3)===0?'<small>'+day(n)+'</small>':''}</div>`}).join('')
let last=0,gradient=a.map((v,i)=>{let from=last;last+=v/(total||1)*100;return colors[i]+' '+from+'% '+last+'%'}).join(',')
let tiles=[['layers','Reviews',total.toLocaleString(),'#b19aff'],['target','Retention',ret+'%','#60dabb'],['clock-3','Study time',Math.floor(mins/60)+'h '+mins%60+'m','#8ebffa'],['flame','Current streak','12 days','#ffb172']]
main.innerHTML=`<header><h1>Statistics</h1><p>Study history</p><div class="switcher push">${[7,30,90].map(n=>btn(n+' days','period='+n+';stats()',n===period?'active':'')).join('')}</div></header>
<div class=tiles>${tiles.map(([ico,t,v,c])=>`<div class="panel metric" style="--tone:${c}"><div class=cover>${icon(ico)}</div><div><small>${t}</small><strong>${v}</strong></div></div>`).join('')}</div>
<div class="grid analytics">
${section('Review activity','chart-column',`<div class=title><p>${chunk===1?'Daily reviews':'Reviews per 6 days'}</p><small>${(total/period).toFixed(1)} per day</small></div><div class=chart>${chart}</div>`)}
${section('Answer ratings','target',`<div class=ratingsChart><div class=donut style="background:conic-gradient(${gradient})"><div>${ret}%<small>Recalled</small></div></div><div class=legend>${a.map((v,i)=>`<div class=flex><b style="background:${colors[i]}"></b>${['Again','Hard','Good','Easy'][i]}<strong class=push>${v}</strong></div>`).join('')}</div></div>`)}
${section('Study calendar','calendar-days',`<div class=title><p>Last 365 days</p><small>${historyData.map(volume).filter(Boolean).length} active days</small></div><div class=heat>${historyData.map((v,i)=>{v=volume(v,i);if(!i)v+=scoped.length;return `<b title="${day(i)} · ${v} reviews" style="background:${['#2a3448','#403979','#6355b5','#8870ea','#b39aff'][Math.min(4,Math.ceil(v/16))]}"></b>`}).reverse().join('')}</div><div class="flex scale">Less ${['#2a3448','#403979','#6355b5','#8870ea','#b39aff'].map(c=>'<b style="background:'+c+'"></b>').join('')} More</div>`)}
${section('Hardest cards','brain',`<p>Most missed in the last ${period} days</p>${weakSet().map(([d,k,,m],i)=>`<button class=weak onclick="practice([weakSet()[${i}]])"><span>${esc(d[k])}</span><small>${m} misses</small></button>`).join('')}${btn('Practice these cards '+icon('arrow-right'),'practice(weakSet())','link')}`)}
<section class="panel decks"><div class=title><h2>Deck mastery</h2>${btn('Open decks','go(1)','link')}</div><div id=rows></div></section>${forecast()}</div>`;rows();statsExtra(ret,scoped,total)
}
function hardest(){let items=cards();for(let [d,k,j] of log)if(!j){let item=items.find(v=>v[0]===d&&v[1]===k);item[3]=(item[3]||0)+1}
;[[1,8,8],[0,10,6],[2,6,4]].forEach(([i,k,v])=>{let item=items.find(a=>a[0]===decks[i]&&a[1]===k);item[3]=(item[3]||0)+Math.ceil(v*period/30)})
return items.sort((a,b)=>(b[3]||0)-(a[3]||0)).slice(0,3)}
