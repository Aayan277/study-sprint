function wireForecast(){document.querySelectorAll('.forecast .bar').forEach((bar,i)=>{
bar.tabIndex=0;bar.role='button';bar.title='View forecast by deck'
bar.onkeydown=e=>{if(e.key==='Enter'){e.stopPropagation();bar.click()}}
bar.onclick=()=>{let n=parseInt(bar.innerText),left=n;pop(day(-i-1)+' · '+n+' reviews',decks.slice(0,5).map((d,j)=>{let v=j===4?left:Math.min(left,Math.floor(n*[.34,.24,.2,.16][j]));left-=v;return A(icon(d[1])+esc(d[0])+'<strong class=push>'+v+'</strong>','detail('+j+')','')}).join(''))}})}
function volume(v,i){if(scope<0)return v;return Math.round(v*([.29,.31,.18,.14,.08][scope]||0))}
function weakSet(j=scope){
let m=cards(j).map(([d,k])=>[d,k,0,0])
for(let [d,k,r] of log){let a=m.find(x=>x[0]===d&&x[1]===k);if(a&&!r)a[3]++}
m.forEach(x=>{if(decks.indexOf(x[0])<5)x[3]+=Math.ceil(period/30*([6,8,5,4,3][decks.indexOf(x[0])]-Math.abs(x[1]-8)*2))})
return m.filter(x=>x[3]>0).sort((a,b)=>b[3]-a[3]).slice(0,3)}
function statsExtra(ret,scoped,total){
$('header p').outerHTML=select('scope',['All decks',...names()],scope+1,'scope=+this.value-1;stats()')
let focus=scope<0?2:scope,d=decks[focus],change=[3,-2,-13,5,2][focus]||0,delta=scope<0?2:change,prev=Math.max(0,Math.min(100,ret-delta))
let weak=weakSet(focus),weakText=weak.length?weak.length+' cards need attention · '+weak.filter(x=>x[3]>=prefs.leech).length+' frequently missed':'No misses recorded yet.'
$('.tiles').insertAdjacentHTML('afterend',`<div class="panel insight"><div class=cover>${icon('target')}</div><div><h2>${esc(d[0])}</h2><p>${scope<0?'Retention fell from 89% to 76%. ':''}${weakText}</p></div>${weak.length?A('Practice weak cards '+icon('arrow-right'),'practice(weakSet('+focus+'))','primary push'):''}</div>`)
let newN=scope<0?count(4):d[4],all=scope<0?count(5):d[5],mature=Math.round((all-newN)*(scope<0?.63:mastery(focus)/100)),learning=Math.round((all-newN-mature)*.28)
let trend=Array.from({length:7},(_,i)=>Math.max(0,Math.min(100,Math.round(prev+delta*i/6+[0,-2,1,-1,2,-1,0][i]))))
let pts=trend.map((x,i)=>[8+i*67,95-(x-60)*2.1]).map(([x,y])=>x+','+Math.max(6,Math.min(y,93))).join(' ')
$('.analytics').insertAdjacentHTML('afterbegin',section('Retention trend','trending-up',total?`<div class=title><p>Previous period · ${prev}%</p><strong class="${delta>=0?'new':'wrong'}">${delta>0?'+':''}${delta} percentage points</strong></div><svg viewBox="0 0 418 100" class=trend><defs><linearGradient id=g x2="0" y2="1"><stop stop-color="#9c82ff" stop-opacity=".4"/><stop offset="1" stop-color="#9c82ff" stop-opacity="0"/></linearGradient></defs><polygon points="8,100 ${pts} 410,100" fill="url(#g)"/><polyline points="${pts}" fill="none" stroke="#ac96ff" stroke-width="2.5" stroke-linejoin="round"/></svg><div class=title><small>${day(period-1)}</small><small>Today · ${ret}%</small></div>`:'<p>No review history yet.</p>')+section('Learning stages','layers',`<div class=stages>${[newN,learning,all-newN-mature-learning,mature].map((v,i)=>`<div class=flex><b style="background:${['#61dabc','#f8bb88','#ad97ff','#87baff'][i]}"></b>${['New','Learning','Young','Mature'][i]}<strong class=push>${v}</strong></div>`).join('')}</div>`))
let exams=decks.map((d,j)=>d.exam&&(scope<0||scope===j)?A(esc(d[0])+examCaption(j)+'<span class=push>'+mastery(j)+'% ready</span>','detail('+j+')','wide outline'):'').join('')
let mix=cards(scope<0?1:scope)
$('.analytics').insertAdjacentHTML('beforeend',section('Exam readiness','graduation-cap','<p>Sample estimates based on current mastery.</p>'+(exams||A('Set an exam date','edit('+focus+')','link')))+section('Frequently confused','shuffle',mix.length>=2&&focus<5?A(esc(mix[0][0][6])+' ↔ '+esc(mix[1][0][8]),'practice(cards('+(scope<0?1:scope)+').slice(0,2))','link')+'<p>Practice this pair</p>':'<p>No pairs recorded yet.</p>'))
document.querySelectorAll('.heat b').forEach(el=>{el.onclick=()=>pop('Daily activity','<p>'+el.title+'</p>');el.style.cursor='pointer'})
if(scope>=0){document.querySelectorAll('#rows .row:not(.head)').forEach((el,i)=>el.hidden=i!==scope);$('.forecast').remove()}
if(!weakSet().length)$('.analytics .box .link')?.remove()
wireForecast()}
let play={deck:0,type:prefs.playType,set:0,length:10,time:prefs.timer,difficulty:prefs.hardPlay},pool,turn,locked=false,answers=[],right,best=JSON.parse(localStorage.sprintBest9||'{}'),wrongSet=[]
const titles=['Classic','Survival','Lightning']
function playMenu(){
main.innerHTML=`<header><h1>Play</h1><p>${prefs.grade&&!paused?'Correct answers clear due cards':'Practice only · Your schedule stays unchanged'}</p></header>
<div class=modes>${titles.map((t,i)=>`<button class="panel box mode${i} ${mode===i?'chosen':''}" onclick="mode=${i};playMenu()"><div class=illustration>${icon(['layers','heart','zap'][i])}</div><h2>${t}</h2><p>${['A set number of questions at your pace.','Keep going until your first miss.','Race the clock for a high score.'][i]}</p><div class=title><small>Best <strong>${best[i]?.high??'–'}</strong></small><small>Last <strong>${best[i]?.last??'–'}</strong></small></div></button>`).join('')}</div>
<div class="panel box setup"><h2>Round settings</h2><div class=playFields>${[['deck','Deck',['All decks',...names()]],['type','Answer format',['Multiple choice','Typed answers']],['set','Card selection',['All cards','Difficult cards','Previous mistakes','Saved cards']],['difficulty','Difficulty',['Standard','Hard · no hints']]].map(([k,l,a])=>`<label>${l}${select(k,a,play[k],"play."+k+"=+this.value")}</label>`).join('')}
${mode===1?'':`<label>${mode?'Seconds':'Questions'}<input type=number min=1 max=300 value=${mode?play.time:play.length} onchange="this.value=play.${mode?'time':'length'}=Math.min(300,Math.max(1,Math.round(+this.value)))"></label>`}</div><div class=title><p id=msg>${titles[mode]} · ${prefs.grade&&!paused?'Reviews enabled':'Practice only'}</p>${A('Start round '+icon('play'),'begin()','primary')}</div></div>`}
function begin(){
let j=play.deck-1
pool=[cards(j),weakSet(j),wrongSet,[...saved.values()]][play.set].filter(([d])=>j<0||d===decks[j]).sort(()=>Math.random()-.5)
if(!pool.length){playMenu();$('#msg').textContent='No matching cards. Try a different deck or selection.';return}
turn=score=0;answers=[];seconds=play.time;game=true;round();if(mode===2)interval=setInterval(()=>{if(--seconds<=0)finish();else if($('#time'))$('#time').textContent=seconds},1000)}
function round(){
locked=false;let [d,k]=pool[turn%pool.length];right=d[k+1];let options=[right,...new Set([...cards(decks.indexOf(d)),...cards()].map(([v,x])=>v[x+1]).filter(x=>x!==right))].slice(0,play.difficulty?6:4).sort(()=>Math.random()-.5)
main.innerHTML=topbar(titles[mode]+' · '+score+' correct · '+(mode===2?'<span id=time>'+seconds+'</span>s':'Question '+(turn+1)))+`<div class=card><small>${esc(d[0])}</small><h2>${rich(d[k])}</h2>${picture(keyFor([d,k]),false)}${play.type?'<form><input required id=guess autocomplete=off placeholder="Your answer"><button class=primary>Check answer</button></form>':'<div class=choices>'+options.map(s=>A(esc(s),'pickAnswer(this.textContent)','outline')).join('')+'</div>'}${play.difficulty?'':A('Hint','hintPlay()','link')}<p id=feedback></p></div>`
if(play.type){$('#guess').focus();$('form').onsubmit=e=>{e.preventDefault();pickAnswer($('#guess').value)}}}
function hintPlay(){if(!locked)$('#feedback').textContent='Starts with '+right[0]}
function pickAnswer(val){
if(locked)return;locked=true;let ok=val.trim().toLowerCase()===right.trim().toLowerCase(),[d,k]=pool[turn++%pool.length]
answers.push({d,k,val,ok})
if(ok){score++;if(prefs.grade&&!paused&&used(3)<prefs.cap){let item=d.ids.find(x=>x[1]===k&&x[2]===3);if(item){d.ids=d.ids.filter(x=>x!==item);d[3]--;done++;log.push([d,k,2,3])}}}
$('#feedback').textContent=ok?'Correct':'Answer · '+right;let current=$('#feedback')
setTimeout(()=>{if(game&&current.isConnected)((mode===1&&!ok)||(mode===0&&turn>=play.length))?finish():round()},ok?340:1100)}
function finish(){
clearInterval(interval);game=false;best[mode]={last:score,high:Math.max(score,best[mode]?.high||0)};localStorage.sprintBest9=JSON.stringify(best)
let wrong=answers.filter(x=>!x.ok);if(wrong.length)wrongSet=wrong.map(({d,k})=>[d,k,0])
main.innerHTML=topbar('')+`<div class=card><h2>${score} of ${turn} correct</h2>${wrong.map(({d,k,val})=>`<div class=mistake>${esc(d[k])}<br><del>${esc(val)}</del> → <span class=new>${esc(d[k+1])}</span></div>`).join('')}<div class=flex>${A('Play again','begin()','primary')}${wrong.length?A('Review mistakes','practice(wrongSet)','outline'):''}</div></div>`}
function applyLook(){document.body.classList.toggle('large',prefs.large);document.body.classList.toggle('still',!prefs.motion);document.body.classList.toggle('black',!!prefs.theme)}
function settingsPlus(){
let num=(key,l,min,max)=>`<label class=option>${l}<input type=number min=${min} max=${max} value=${prefs[key]} onchange="this.value=Math.max(this.min,Math.min(this.max,Math.round(+this.value)));save('${key}',+this.value)"></label>`
let choice=(key,l,opts)=>`<label class=option>${l}${select(key,opts,prefs[key],"save('"+key+"',+this.value)")}</label>`
let boxes=document.querySelectorAll('.columns .box')
boxes[0].insertAdjacentHTML('beforeend',num('cap','Daily review limit',1,500)+num('newMax','New cards per day',1,100)+choice('order','Review order',['Due first','New first','Exam first'])+'<details><summary>Advanced scheduling</summary><p>Sample intervals only. FSRS scheduling is simulated.</p>'+num('retention','Target retention (%)',70,99)+num('steps','Learning step (min)',1,60)+num('leech','Flag after this many misses',2,20)+'</details>')
boxes[1].insertAdjacentHTML('beforeend',choice('playType','Default answers',['Multiple choice','Typed'])+choice('hardPlay','Default difficulty',['Standard','Hard'])+num('timer','Round timer (sec)',5,300))
boxes[2].insertAdjacentHTML('beforeend',choice('theme','Theme',['Midnight','OLED black'])+choice('layout','Card layout',['Automatic','Stacked','Split'])+`<label class=option>Animations<input type=checkbox role=switch ${prefs.motion?'checked':''} onchange="save('motion',this.checked)"></label>`)
boxes[3].outerHTML=section('Account & sync','refresh-cw',accountPanel())+section('Data & backups','database',`<p>Sample data stays in this tab. Create a snapshot to restore it in this browser.</p><div class=bottom>${A('Import','importer()')}${A('Export CSV','exportCsv()')}</div><div class=bottom>${A('Create backup','backup()') }${lastBackup?A('Restore backup','recover()'):''}</div>`)}
let demoAccount=false
function accountPanel(){return demoAccount?`<p>Demo student · Simulated sync</p><p>Connected devices · This browser</p>${A('Sign out of demo','demoAccount=false;settings()','link')}`:`<p>Local preview · Sync off</p><p>Try the account layout with sample data. No sign-in details or network sync.</p>${A('Preview signed-in view','demoAccount=true;settings()','link')}`}
