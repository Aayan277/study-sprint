let saved=new Map(),past=[],scratch=new Map(),notes=new Map()
const keyFor=([d,k])=>decks.indexOf(d)+'-'+k
decks[0][8]='A red blood cell is placed in a solution with a lower concentration of dissolved solutes than its cytoplasm. The membrane allows water to cross, but the solutes cannot pass through.\n\nPredict what happens to the cell. Explain the direction of water movement, the role of the membrane, and how the outcome would differ in a plant cell.'
decks[0][9]=`Water enters the cell by osmosis, causing it to swell and possibly burst.

1. Concentration gradient
The solution outside is hypotonic relative to the cytoplasm. Water moves from higher water potential outside the cell to lower water potential inside it.

2. Selective permeability
The membrane allows water to move across it. Solutes cannot cross to equalize their concentrations, so there is a net movement of water into the cell.

3. Red blood cell
The cell has a flexible plasma membrane and no rigid cell wall. As water enters, its volume increases. If the membrane stretches beyond its limit, the cell ruptures. This is called haemolysis.

4. Plant cell
Water enters the central vacuole. The cell wall resists expansion and pressure builds up inside the cell. This turgor pressure balances the difference in water potential, so the cell becomes firm instead of bursting.`
notes.set('0-8','Hypotonic outside → water moves in. A plant cell wall pushes back.')
function route(){
let hash=location.hash.slice(1)
go(({stats:3,settings:4,play:2,decks:1})[hash]||0)
if(hash.startsWith('deck-')&&decks[+hash.slice(5)])detail(+hash.slice(5));if(hash==='deck')detail(0);if(hash==='editor')editor(0);if(hash==='import')importer();if(hash==='finish')demoFinish();if(['review','answer','long'].includes(hash)){
if(hash==='review'&&paused){resumeStudy();return}if(hash==='long'){practice(cards(0))}else start()
if(hash==='answer'&&queue.length)reveal();if(hash==='long'&&queue.length){let i=queue.findIndex(([d,k])=>d===decks[0]&&k===8);if(i>=0)queue.unshift(queue.splice(i,1)[0]);card();reveal()}
history.replaceState(null,'','#'+hash)
}}
function initSession(){paused=null;elapsed=0;began=Date.now();past=[];total=queue.length;typed='';shown=false;document.body.classList.add('studying');window.scrollTo(0,0);card()}
function undo(){
if(!past.length)return
let {item,j,typed:answer}=past.pop(),[d,k,kind]=item
if(!j)queue.pop()
else if(kind){d.ids.unshift(item);d[kind]++;done--}
queue.unshift(item);reviewed--;log.pop();shown=true;typed=answer;card()
}
function toggleMark(){document.activeElement.blur();
let [d,k]=queue[0],id=keyFor(queue[0])
if(saved.has(id))saved.delete(id);else saved.set(id,[d,k,0])
$('#mark').classList.toggle('marked',saved.has(id));$('#mark').setAttribute('aria-pressed',saved.has(id));$('#mark span').textContent=saved.has(id)?'Saved':'Save'
}
function savedList(){
pop('Saved cards',saved.size?btn('Practice saved cards','practice([...saved.values()])','primary')+'<br><br><div id=results>'+[...saved.values()].map(([d,k],i)=>btn(esc(d[k]),'practice([[...saved.values()]['+i+']])')).join('')+'</div>':'<p>Use Save during review to collect cards for another round.</p>')
}
function revise(){
let [d,k]=queue[0],id=keyFor(queue[0])
pop('Edit card',`<form>Question<textarea required rows=3>${esc(d[k])}</textarea>Answer<textarea required id=back rows=5>${esc(d[k+1])}</textarea>Memory hook<textarea id=hook rows=2 placeholder="Add a reminder for the answer side">${esc(notes.get(id)||'')}</textarea><button class=primary>Save changes</button></form>`)
$('form').onsubmit=e=>{e.preventDefault();d[k]=$('textarea').value;d[k+1]=$('#back').value;notes.set(id,$('#hook').value);modal.close();let val=$('#attempt')?.value;card();if($('#attempt'))$('#attempt').value=val||''}
}
function oldScratch(){
let id=keyFor(queue[0])
pop('Scratchpad',`<p>Notes for this card stay here until you reload.</p><textarea id=scratch rows=9 placeholder="Work through your answer…" autofocus>${esc(scratch.get(id)||'')}</textarea>${btn('Done','modal.close()','primary')}`)
$('#scratch').oninput=e=>scratch.set(id,e.target.value)
}
function sessionMeter(completed){
let retry=new Set(past.filter(p=>!p.j).map(p=>p.item))
let again=queue.filter(x=>retry.has(x)).length,remaining=queue.length-again
return `<div class=meter><div class=counts><span>${completed} complete</span><span>${again} to retry</span><span>${remaining} left</span></div><div class=steps>${[completed,again,remaining].map((n,i)=>n?'<b class="seg'+i+'" style="flex:'+n+'"></b>':'').join('')}</div></div>`
}
function gradeButtons(){
return ['Again','Hard','Good','Easy'].map((s,j)=>`<button class="grade g${j}" onclick="rate(${j})"><div class=gradeIcon>${icon(['rotate-ccw','gauge','check','check-check'][j])}</div><div class=gradeText><span>${s}</span>${prefs.times?'<small>'+['1 min',prefs.steps+' min','1 day','4 days'][j]+'</small>':''}</div><kbd>${j+1}</kbd></button>`).join('')
}
function card(){
window.scrollTo(0,0);
window.onresize=null;let completed=total-queue.length,id=queue.length?keyFor(queue[0]):'',mark=saved.has(id)
let top=`<div class=reviewNav>${btn(icon('arrow-left')+'Exit','exitStudy()','leave')}${sessionMeter(completed)}<button class=undo onclick="undo()" ${past.length?'':'disabled'}>${icon('undo-2')}Undo</button></div>`
if(!queue.length){
completeSession(top);return}
let [d,k,kind]=queue[0],long=d[k].length>130||d[k+1].length>210||d[k].includes('\n')||d[k+1].split('\n').length>3
let text=rich(d[k+1]).replace(/^(\d+\. [^\n]+)/gm,'<strong>$1</strong>')
main.innerHTML=top+`<section class="reader panel ${long?'long':''} ${shown?'flipped':'front'}">
<div class=tools><div class=deckLabel style="color:${d[2]}">${icon(d[1])}<strong>${esc(d[0])}</strong></div><small>${['Practice','','','Review','New'][kind]}</small>
<button class=push onclick="scratchpad()" aria-label="Scratchpad">${icon('notebook-pen')}<span>Scratchpad</span></button><button onclick="editor(decks.indexOf(queue[0][0]),queue[0][1],true)" aria-label="Edit card">${icon('pen-line')}<span>Edit</span></button><button id=mark class="${mark?'marked':''}" aria-pressed="${mark}" aria-label="Save card" onclick="toggleMark()">${icon('bookmark')}<span>${mark?'Saved':'Save'}</span></button></div>
<div class=reading>
<div tabindex=0 class="pane prompt" aria-label=Question><div class=copy><div class=tag>Question</div><h1>${rich(d[k])}</h1>${picture(id,false)}${shown&&typed?diffAnswer(typed,d[k+1]):''}</div></div>
${shown?`<div tabindex=0 class="pane solution" aria-label=Answer><div class=copy><div class=tag>Answer</div><div class=response>${text}</div>${picture(id,true)}${id==='0-6'&&d[k+1]==='Mitochondria'?'<p class=explain>Most ATP is made by ATP synthase in the inner mitochondrial membrane.</p>':''}${notes.get(id)?'<div class=hook>'+icon('lightbulb')+esc(notes.get(id))+'</div>':''}</div></div>`:''}
</div>
${!shown&&prefs.typed?'<input id=attempt autocomplete=off placeholder="Type your answer here…">':''}
</section><footer class=controls>${shown?gradeButtons():`<button class="primary flip" onclick="reveal()"><span>Show answer</span> <kbd>Space</kbd></button>`}</footer>`
if(shown){const buttons=[...document.querySelectorAll(".grade")];buttons.forEach(b=>b.classList.add("waiting"));$(".controls").addEventListener("pointermove",()=>buttons.forEach(b=>b.classList.remove("waiting")),{once:true})}
if(!shown&&!prefs.typed)$('.prompt').onclick=e=>{if(e.target.closest('button'))return;if(!getSelection().toString())reveal()}
if(shown&&long&&innerWidth<700)$('.reading').scrollTop=$('.solution').offsetTop
$('#attempt')?.focus()
studyTools(id,d,k);let read=$('.reading'),end=$('.solution')||$('.prompt')
let more=document.createElement('button')
more.className='more';more.innerHTML='More below '+icon('arrow-down')
$('.reader').append(more)
let scroller=()=>innerWidth<700?read:end
function update(){
if(prefs.layout===0&&!long&&shown&&innerWidth>=700){
let reader=$('.reader')
reader.classList.remove('long')
if([...read.children].some(x=>x.scrollHeight>x.clientHeight+3))reader.classList.add('long')
}
let el=scroller();more.hidden=el.scrollHeight-el.scrollTop-el.clientHeight<4}
more.onclick=()=>{let el=scroller();el.scrollBy(0,Math.round(el.clientHeight*.78));more.blur()}
read.onscroll=end.onscroll=()=>{let el=scroller();more.hidden=el.scrollHeight-el.scrollTop-el.clientHeight<4};window.onresize=update;update();document.fonts.ready.then(()=>{if(read.isConnected)update()});read.querySelectorAll('img').forEach(img=>img.onload=update)

}
document.onkeydown=e=>{
if(modal.open||e.repeat||e.altKey)return
if(e.key==='Escape'){exitStudy();return}
if(e.target.matches('input,textarea')&&e.key!=='Enter')return
if(e.ctrlKey||e.metaKey){if(e.key==='z'&&!$('.finish .undo:disabled')&&!$('.reviewNav .undo:disabled')&&past.length&&document.body.classList.contains('studying')){e.preventDefault();undo()}return}
if(queue.length){
if(!shown&&(e.key==='Enter'||e.code==='Space')&&!e.target.matches('button')){e.preventDefault();reveal()}
else if(shown&&/^[1-4]$/.test(e.key))rate(+e.key-1)
else if(shown&&e.code==='Space'&&!e.target.matches('button')){e.preventDefault();let el=innerWidth<700?$('.reading'):$('.solution');if(el.scrollHeight-el.scrollTop-el.clientHeight>3)el.scrollBy(0,el.clientHeight*.8);else rate(2)}
}else if(e.key==='Enter'&&!page&&document.activeElement===document.body&&!document.body.classList.contains('studying'))start()
}

