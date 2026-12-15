let paused=null,began=0,elapsed=0,drawings={},lastBackup=null
function prepareQueue(){
let caps=[0,0,0,Math.max(0,prefs.cap-used(3)),Math.max(0,prefs.newMax-used(4))]
queue=queue.filter(x=>!x[2]||caps[x[2]]-->0)
if(!queue.length){queue=[];notify('Daily limit reached. Adjust it in Settings.');return}
if(prefs.shuffle)queue.sort(()=>Math.random()-.5)
else if(prefs.order===1)queue.sort((a,b)=>b[2]-a[2])
else if(prefs.order===2)queue.sort((a,b)=>until(decks.indexOf(a[0]))-until(decks.indexOf(b[0])))}
function pauseStudy(){
if(queue.length){elapsed+=Date.now()-began;paused={q:queue,p:past,total,shown,typed,val:$('#attempt')?.value||'',elapsed}}
else paused=null
window.onresize=null}
function discard(){pop('End this session?','<p>Completed reviews stay recorded. The remaining cards return to their decks.</p><br>'+A('End session','paused=null;go()','primary'))}
function resumeStudy(){
let r=paused;paused=null;queue=r.q;past=r.p;total=r.total;shown=r.shown;typed=r.typed;elapsed=r.elapsed;began=Date.now();document.body.classList.add('studying');card();if($('#attempt'))$('#attempt').value=r.val}
function completeSession(top){
let first=new Map()
for(let x of past)if(!first.has(keyFor(x.item)))first.set(keyFor(x.item),x)
let answers=[...first.values()],retry=answers.filter(x=>x.j<2).map(({item:[d,k]})=>[d,k,0]),miss=answers.filter(x=>!x.j).length,t=Math.round((Date.now()-began+elapsed)/1000)
let due=Math.max(0,Math.min(count(3),prefs.cap-used(3))),fresh=Math.max(0,Math.min(count(4),prefs.newMax-used(4)));let next=due?A('Review '+due+' due','start()','primary'):fresh?A('Learn '+fresh+' new','start(-1,4)','primary'):''
main.innerHTML=top+`<div class="card finish win">${icon('circle-check')}<h2>Session complete</h2><p>${total} cards studied · ${Math.floor(t/60)}m ${t%60}s</p><div class=totals>${[total-retry.length,retry.length-miss,miss].map((v,i)=>`<strong>${v}<small>${['Remembered','Difficult','Forgotten'][i]}</small></strong>`).join('')}</div><div class=flex>${next}${retry.length?A('Retry difficult cards','retryMissed()','outline'):''}</div>${A('Back to Today','go()','link')}</div>`
window.retryMissed=()=>practice(retry)}
function demoFinish(){document.body.classList.add('studying');queue=[];past=cards().slice(0,18).map((item,i)=>({item,j:i===0?0:i<3?1:2}));total=past.length;began=Date.now()-272000;elapsed=0;card();$('.undo').disabled=true;$('.finish p').prepend('Example · ');if(count(4)&&$('.finish .primary')){$('.finish .primary').textContent='Learn '+count(4)+' new';$('.finish .primary').onclick=()=>start(-1,4)}}
function diffAnswer(x,y){
let norm=s=>s.toLowerCase().replace(/[^\p{L}\p{N}]/gu,''),words=y.split(/\s+/),typedWords=x.trim().split(/\s+/),missing=words.filter(v=>!typedWords.some(w=>norm(w)===norm(v)))
return '<div class=your>'+typedWords.map((w,i)=>`<span class="${norm(w)===norm(words[i]||'')?'new':'wrong'}">${esc(w)}</span>`).join(' ')+(missing.length?'<br>Missing · '+esc(missing.join(' ')):'')+'</div>'}
function studyTools(id,d,k){
let reader=$('.reader');if(prefs.layout)reader.classList.toggle('long',prefs.layout===2)
if(!shown){$('.tools .push').insertAdjacentHTML('beforebegin',A(icon('lightbulb')+'<span>Hint</span>','hint()','push hint'));$('.tools .push:not(.hint)')?.classList.remove('push')}
else if(innerWidth>=700)for(let pane of document.querySelectorAll('.pane')){
let button=document.createElement('button');button.className='expand';button.title='Expand or restore';button.innerHTML=icon('maximize-2')
button.onclick=e=>{e.stopPropagation();let state=pane.classList.toggle('solo');button.innerHTML=icon(state?'minimize-2':'maximize-2');button.blur();$('.more').hidden=state||$('.solution').scrollHeight<=$('.solution').clientHeight}
pane.append(button)}
}
function hint(){let [d,k]=queue[0],text=notes.get(keyFor(queue[0]))||'Starts with “'+d[k+1].slice(0,1)+'…” · '+d[k+1].trim().split(/\s+/).length+' words'
if($('.clue'))$('.clue').remove();else $('.prompt .copy').insertAdjacentHTML('beforeend','<div class=clue>'+esc(text)+'</div>');document.activeElement.blur()}
function scratchpad(){
let id=keyFor(queue[0]);pop('Scratchpad',`<div class=flex>${I('pencil','Draw','pen(false)')}${I('eraser','Erase','pen(true)')}${A('Clear','clearPad()','link')}</div><canvas width=820 height=340></canvas><textarea id=scratch rows=3 placeholder="Notes for this card">${esc(scratch.get(id)||'')}</textarea>${A('Done','modal.close()','primary')}`)
let el=$('canvas'),ctx=el.getContext('2d');ctx.lineCap='round';ctx.strokeStyle='#b7adff';window.pen=v=>{ctx.lineWidth=v?30:4;ctx.globalCompositeOperation=v?'destination-out':'source-over'};pen(false)
window.clearPad=()=>{ctx.clearRect(0,0,820,340);delete drawings[id]}
if(drawings[id]){let img=new Image;img.onload=()=>ctx.drawImage(img,0,0);img.src=drawings[id]}
let pos=e=>[e.offsetX*820/el.clientWidth,e.offsetY*340/el.clientHeight]
el.onpointerdown=e=>{el.setPointerCapture(e.pointerId);ctx.beginPath();ctx.moveTo(...pos(e))}
el.onpointermove=e=>{if(el.hasPointerCapture(e.pointerId)){ctx.lineTo(...pos(e));ctx.stroke()}}
el.onlostpointercapture=()=>drawings[id]=el.toDataURL()
$('#scratch').oninput=e=>scratch.set(id,e.target.value)}
function snapshot(){
let pack=([d,...rest])=>[decks.indexOf(d),...rest],q=paused
return JSON.stringify({decks:decks.map(d=>({a:[...d],exam:d.exam,parent:d.parent,folder:d.folder,pin:d.pin,ids:d.ids.map(pack)})),done,log:log.map(pack),metadata,notes:[...notes],saved:[...saved.values()].map(pack),scratch:[...scratch],drawings,prefs,paused:q&&{...q,q:q.q.map(pack),p:q.p.map(x=>({...x,item:pack(x.item)}))}})}
function restore(raw){
let s=JSON.parse(raw);if(!s.decks?.length||!s.decks.every(d=>Array.isArray(d.a)&&Array.isArray(d.ids)&&/^#[a-f0-9]{6}$/i.test(d.a[2])&&(!d.exam||/^\d{4}-\d\d-\d\d$/.test(d.exam))))throw Error('Invalid preview')
decks=s.decks.map(({a,exam,parent,folder,pin})=>Object.assign(a,{exam,parent,folder,pin}))
let unpack=([i,...rest])=>[decks[i],...rest]
decks.forEach((d,i)=>d.ids=s.decks[i].ids.map(unpack));metadata=s.metadata;notes=new Map(s.notes);scratch=new Map(s.scratch);drawings=s.drawings;done=s.done;log=s.log.map(unpack);saved=new Map(s.saved.map(unpack).map(x=>[keyFor(x),x]));prefs=s.prefs;paused=s.paused
if(paused){paused.q=paused.q.map(x=>decks[x[0]].ids.find(a=>a[1]===x[1]&&a[2]===x[2])||unpack(x));paused.p=paused.p.map(x=>({...x,item:paused.q.find(a=>keyFor(a)===keyFor(unpack(x.item)))||unpack(x.item)}))}
applyLook()}
function backup(){lastBackup=snapshot();try{localStorage.setItem('sprint10backup',lastBackup)}catch{}let a=document.createElement('a');a.href=URL.createObjectURL(new Blob([lastBackup],{type:'application/json'}));a.download='sprint-preview.json';a.click();URL.revokeObjectURL(a.href);settings()}
function recover(){pop('Restore local backup?',`<p>Replace the current preview with the last snapshot made in this browser.</p><br>${A('Restore backup','restore(lastBackup);go()','primary')}`)}
decks.push(Object.assign(['Cell division','dna','#9adbb5',1,1,2,'What separates in mitosis during anaphase?','Sister chromatids','When is DNA replicated?','S phase'],{parent:0}),Object.assign(['Membrane transport','layers','#9adbb5',1,0,1,'What powers the sodium–potassium pump?','ATP hydrolysis'],{parent:0}))
decks.forEach((d,j)=>{d.ids=Array.from({length:d[3]+d[4]},(_,k)=>[d,k*2+6,k<d[3]?3:4]);d.folder=['Life sciences','Languages','Life sciences','Humanities','Life sciences'][j]})
decks[0].pin=true;decks[0].exam=localDate(5);decks[2].exam=localDate(12)
lastBackup=localStorage.getItem('sprint10backup')
try{if(sessionStorage.v10)restore(sessionStorage.v10)}catch{}
window.addEventListener('pagehide',()=>{if(document.body.classList.contains('studying'))pauseStudy();try{sessionStorage.v10=snapshot()}catch{}})
play.time=prefs.timer;play.type=prefs.playType;play.difficulty=prefs.hardPlay
applyLook();window.onhashchange=route;route()
function exitStudy(){
if(document.body.classList.contains('studying')&&workspace>=0){detail(workspace);return}
go(page)}
