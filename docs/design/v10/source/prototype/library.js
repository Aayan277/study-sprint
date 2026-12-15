let workspace=-1,order=0,openDeck=-1,selection='All',metadata={},scope=-1,mode=0
const attr=x=>esc(String(x)).replaceAll('"','&quot;'),A=(label,action,c='outline')=>btn(label,action,c),I=(i,label,action)=>`<button type=button title="${label}" aria-label="${label}" onclick="${action}">${icon(i)}</button>`
const select=(id,values,value,change='')=>`<select id="${id}" onchange="${change}">${values.map((v,i)=>`<option value="${i}" ${i==value?'selected':''}>${esc(v)}</option>`).join('')}</select>`
const names=()=>decks.map(d=>d[0]),mastery=j=>[78,52,64,89,36][j]||0
function notify(msg){$('.toast')?.remove();let t=document.createElement('div');t.className='toast';t.textContent=msg;document.body.append(t);setTimeout(()=>t.remove(),2600)}
function setPath(hash){history.replaceState(null,'',location.pathname+'#'+hash)}
function localDate(n=0){let d=new Date();d.setDate(d.getDate()+n);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')}
function until(j){return decks[j].exam?Math.round((Date.parse(decks[j].exam)-Date.parse(localDate()))/86400000):Infinity}
function examCaption(j){let n=until(j);return !Number.isFinite(n)||n<0?'':`<em> · Exam ${n?'in '+n+'d':'today'}</em>`}
function used(kind){return log.filter(x=>x[3]===kind&&x[2]>0).length}
function heroPanel(d,f,n){
let outstanding=d+f;d=Math.min(d,Math.max(0,prefs.cap-used(3)));f=Math.min(f,Math.max(0,prefs.newMax-used(4)));let title=d?d+' review'+(d===1?'':'s')+' due':f?f+' new cards':'All caught up',desc=d?'About '+Math.ceil(d/4)+' min · '+n+' decks':f?'Reviews complete · About '+Math.ceil(f/4)+' min':'No cards left for today'
let primary=d?'Review now':f?'Learn now':'Practice',act=d?'start()':f?'start(-1,4)':'practice(cards())',secondary=d&&f?A('Learn '+f+' new','start(-1,4)','secondary'):''
if(!d&&!f&&outstanding){title='Daily limits reached';desc=outstanding+' cards remaining · Practice is optional';primary='Practice'}else if(d&&d<count(3))desc=d+' of '+count(3)+' due within today’s limit';if(paused){title='Continue studying';desc=paused.q.length+' left · '+paused.p.filter(x=>!x.j).length+' marked Again';primary='Resume session';act='resumeStudy()';secondary=A('End session','discard()','secondary')}
return `<section class="panel hero"><div class="eyebrow flex">${icon('layers-3')}Study queue</div><h2>${title}</h2><div class=meta>${icon('clock-3')}${desc}</div><div class=bottom>${A(primary+icon('arrow-right'),act,'bright')}${secondary}</div></section>`}
function library(){
main.innerHTML+=`<section class="panel library"><div class="title libtop"><div class=flex>${A(icon('bookmark')+'Saved ('+saved.size+')','savedList()','link')}${A(icon('book-open')+'Browse cards','browse()','link')}</div><label class=flex>Sort by ${select('sort',['Due cards','Mastery','Name','Exam date'],order,'order=+this.value;renderLibrary()')}</label></div><div id=folders></div></section>`;renderLibrary()}
let collapsed=new Set(),expanded=new Set([0]),sorted=[]
function toggleChildren(j,depth){
if(expanded.has(j))expanded.delete(j);else expanded.add(j)
renderLibrary();document.getElementById('branch'+j+'-'+depth)?.focus({preventScroll:true})
}
function renderLibrary(){
let ids=decks.map((_,j)=>j).sort((a,b)=>Number(!!decks[b].pin)-Number(!!decks[a].pin)||[decks[b][3]-decks[a][3],mastery(b)-mastery(a),decks[a][0].localeCompare(decks[b][0]),until(a)-until(b)][order])
sorted=ids;ids=ids.filter(j=>decks[j].parent==null||decks[j].pin)
let groups=[...new Set(ids.map(j=>decks[j].pin?'Pinned':decks[j].folder||'Other decks'))]
$('#folders').innerHTML=groups.map((g,m)=>`<details class=group ${collapsed.has(g)?'':'open'} ontoggle="folderToggle(this)"><summary>${icon('chevron-right')}${icon(g==='Pinned'?'pin':'folder')}<span>${esc(g)}</span><small>${ids.filter(j=>(decks[j].pin?'Pinned':decks[j].folder||'Other decks')===g).length}</small></summary><div class="deckline caption"><span>Deck</span><span>Due</span><span>New</span><span>Mastery</span><span></span></div>${ids.filter(j=>(decks[j].pin?'Pinned':decks[j].folder||'Other decks')===g).map(j=>deckLine(j)).join('')}</details>`).join('')
}
function folderToggle(el){if(!el.isConnected)return;let g=el.querySelector('span').textContent;if(el.open)collapsed.delete(g);else collapsed.add(g)}
function deckLine(j,depth=0){
let d=decks[j],kids=sorted.filter(k=>decks[k].parent===j),opened=expanded.has(j)
let arrow=kids.length?`<button class=branch id="branch${j}-${depth}" aria-expanded="${opened}" aria-label="${opened?'Collapse':'Expand'} subdecks for ${attr(d[0])}" onclick="toggleChildren(${j},${depth})">${icon(opened?'chevron-down':'chevron-right')}</button>`:'<span class=spacer></span>'
return `<div class="deckline row ${depth?'child':''}" style="--depth:${depth}"><div class=flex>${arrow}${A('<span class=cover style="color:'+d[2]+'">'+icon(d[1])+'</span><div>'+esc(d[0])+'<small>'+d[5]+(d[5]===1?' card':' cards')+(kids.length?' · '+kids.length+' subdeck'+(kids.length===1?'':'s'):'')+examCaption(j)+'</small></div>','detail('+j+')','name')}</div>${[3,4].map(k=>d[k]?A(d[k],'start('+j+','+k+',true)','count '+(k===3?'due':'new')):'<span class=muted>–</span>').join('')}<div class="flex master"><div class=track><div style="width:${mastery(j)}%;background:${d[2]}"></div></div>${mastery(j)}%</div><div class="flex actions9">${I(d.pin?'pin-off':'pin',d.pin?'Unpin':'Pin','decks['+j+'].pin=!decks['+j+'].pin;renderLibrary()')}${I('plus','Add card','editor('+j+')')}${I('play','Study deck','start('+j+')')}</div></div>${opened?kids.map(k=>deckLine(k,depth+1)).join(''):''}`}
function detail(j){
go(1);workspace=j;selection='All';setPath('deck-'+j)
let d=decks[j]
main.innerHTML=`<header>${A(icon('arrow-left')+'Decks','go(1)','link')}<h1>${esc(d[0])}</h1><p>${d[5]} cards ${examCaption(j)}</p>${A(icon('settings-2')+'Deck options','edit('+j+')','outline push') }${A(icon('plus')+'Add card','editor('+j+')','primary')}</header>
<div class="grid desk"><div class="panel shelf"><div class="title toolbar9"><h2>Cards</h2><input id=q placeholder="Filter cards or tags" oninput="listCards()"></div><div class=tabs>${['All','Due','New','Saved'].map((s,i)=>A(s,'selectTab('+i+')',i?'':'active')).join('')}</div><div id=cardlist></div></div><div>${decks.some(x=>x.parent===j)?section('Subdecks','folder',decks.map((x,i)=>x.parent===j?A(esc(x[0]),'detail('+i+')','wide outline'):'').join('')):''}
${section('Study this deck','layers',`<div class=totals><strong>${d[3]}<small>Due</small></strong><strong>${d[4]}<small>New</small></strong><strong>${mastery(j)}%<small>Mastery</small></strong></div>${paused?.q.some(x=>x[0]===d)?A('Resume session','resumeStudy()','primary wide'):d[5]?A('Study deck '+icon('arrow-right'),'start('+j+')','primary wide'):A('Add your first card','editor('+j+')','primary wide')}${d[5]?A('Practice all','practice(cards('+j+'))','outline wide'):''}`)}
${section('Exam prep','graduation-cap',`<p>${d.exam?'Exam · '+d.exam:'Set a date to track your exam.'}</p>${A(d.exam?'Start exam prep':'Set exam date',d.exam?'practice(cards('+j+'))':'edit('+j+')','outline wide')}`)}
${section('Organise','folder',`<p>${esc(d.folder||'Other decks')}</p>${A('Add subdeck','newDeck('+j+')','link')} ${A('Import','importer('+j+')','link')} ${A('Export CSV','exportCsv('+j+')','link')}`)}
</div></div>`;listCards()}
function selectTab(i){selection=['All','Due','New','Saved'][i];document.querySelectorAll('.tabs button').forEach((b,j)=>b.classList.toggle('active',j===i));listCards()}
function listCards(){let j=workspace,q=$('#q').value.toLowerCase()
$('#cardlist').innerHTML=cards(j).map(([d,k])=>{let id=keyFor([d,k]),tag=metadata[id]?.tags||'',state=['Studied','','','Due','New'][d.ids.find(x=>x[1]===k)?.[2]||0]
if(selection!=='All'&&(selection==='Saved'?!saved.has(id):state!==selection)||![d[k],d[k+1],tag].join(' ').toLowerCase().includes(q))return ''
return `<div class=item9><button onclick="editor(${j},${k})"><strong>${esc(d[k])}</strong><small>${esc(d[k+1])}</small>${tag?'<em>'+esc(tag)+'</em>':''}</button><small class="${state.toLowerCase()}">${state}</small>${I('play','Practice this card','practice([[decks['+j+'],'+k+',0]])')}</div>`}).join('')||'<p class=empty>No matching cards in this preview.</p>'}
function deckForm(j=-1,parent=-1){
let d=decks[j]||['','book-open','#a592ff']
pop(j<0?'New deck':'Deck options',`<form>Deck name<input required maxlength=45 id=nm value="${attr(d[0])}">Subject folder<input id=folder list=subjects value="${attr(parent<0?d.folder||'':decks[parent][0])}"><datalist id=subjects>${[...new Set(decks.map(x=>x.folder))].map(g=>'<option>'+esc(g||'')+'</option>').join('')}</datalist>Exam date<input type=date id=ex value="${d.exam||''}">Deck colour<input type=color id=co value="${d[2]}"><button class=primary>Save deck</button></form>`)
$('form').onsubmit=e=>{e.preventDefault();d[0]=$('#nm').value;d.folder=$('#folder').value;d.exam=$('#ex').value;d[2]=$('#co').value;if(parent>=0){d.parent=parent;expanded.add(parent)};if(j<0){d.push(0,0,0);d.ids=[];j=decks.push(d)-1}detail(j)}}
function edit(j){deckForm(j)}
function newDeck(parent=-1){deckForm(-1,parent)}
function create(imp=false,j=-1){if(imp)importer(j);else if(j<0)newDeck();else editor(j)}
function editCard(j,k){editor(j,k)}
