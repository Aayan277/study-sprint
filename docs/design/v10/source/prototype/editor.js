function rich(s){return esc(s).replace(/\*\*(.+?)\*\*/g,'<strong>$1</strong>').replace(/\*(.+?)\*/g,'<i class=italic>$1</i>').replace(/\$([^$\n]+)\$/g,(_,f)=>katex.renderToString(f.replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&amp;','&'),{throwOnError:false,trust:false,maxExpand:100}))}
function frame(data,hidden){return data?.img?`<div class=pic><img src="${attr(data.img)}">${hidden&&data.rect?'<span style="'+rectStyle(data.rect)+'"></span>':''}</div>`:''}
function picture(id,answer){return frame(metadata[id],!answer)}
function rectStyle(r){return ['left','top','width','height'].map((s,i)=>s+':'+100*r[i]+'%').join(';')}
let draft,focusSide
function editor(j,k=0,study=false){
let d=decks[j],id=keyFor([d,k]);draft={...(metadata[id]||{})};focusSide='front'
pop(k?'Edit card':'Add card',`<form class=editor><div class=title><strong>${esc(d[0])}</strong>${select('format',['Basic','Basic + reverse','Cloze','Image occlusion'],draft.type||0,'paint()')}</div>
<div class=columns><div><div class=flex>${['bold','italic','list','sigma','image'].map((v,i)=>I(v,['Bold','Italic','Bullet','Math','Attach image'][i],'formatText('+i+')')).join('')}<input hidden id=filePic type=file accept="image/*"></div>
<label>Question<textarea id=front rows=4 onfocus="focusSide=this.id" placeholder="What do you want to remember?">${esc(k?d[k]:'')}</textarea></label><p id=tip></p>
<label>Answer<textarea id=back rows=4 onfocus="focusSide=this.id">${esc(k?d[k+1]:'')}</textarea></label>
<label>Memory hook<input id=hook value="${attr(notes.get(id)||'')}" placeholder="Optional reminder"></label>
<label>Tags<input id=tags value="${attr(draft.tags||'')}" placeholder="e.g. biology, chapter 2"></label></div>
<div class=live><div class=eyebrow>Live preview</div><div id=live></div></div></div>
<div id=error></div><div class=flex>${k?'':'<button type=submit value=again class="outline push">Save & add another</button>'}<button class="primary ${k?'push':''}">Save card</button></div></form>`)
let form=$('.editor')
form.oninput=paint;$('#filePic').onchange=e=>readPic(e.target.files[0])
form.ondragover=e=>e.preventDefault();form.ondrop=e=>{e.preventDefault();readPic(e.dataTransfer.files[0])}
form.onpaste=e=>{if(e.clipboardData.files.length){e.preventDefault();readPic(e.clipboardData.files[0])}}
form.onsubmit=e=>{e.preventDefault();let [q,a]=pair()
if(!q||!a||draft.type===3&&(!draft.img||!draft.rect)||draft.type===2&&!$('#front').value.includes('{{'))return $('#error').textContent='Complete both sides and follow the card type instructions.'
if(cards(j).some(([,x])=>x!==k&&d[x].toLowerCase()===q.toLowerCase()))return $('#error').textContent='This question is already in the deck.'
let key=k||addPair(d,q,a);d[key]=q;d[key+1]=a;let ref=keyFor([d,key]);metadata[ref]={...draft,raw:$('#front').value,extra:$('#back').value,tags:$('#tags').value};notes.set(ref,$('#hook').value)
if(!k&&draft.type===1)addPair(d,a,q)
modal.close();if(study){card();return}detail(j);if(e.submitter?.value==='again')editor(j)}
if(k&&draft.type===2){$('#front').value=draft.raw;$('#back').value=draft.extra}
paint();$('#front').focus()}
function addPair(d,q,a){let k=d.length;d.push(q,a);d.ids.push([d,k,4]);d[4]++;d[5]++;return k}
function pair(){let q=$('#front').value.trim(),a=$('#back').value.trim();draft.type=+$('#format').value
if(draft.type===2){let ans=[];q=q.replace(/\{\{(?:c\d+::)?([^}]+)\}\}/g,(_,v)=>{ans.push(v);return '[ … ]'});a=[ans.join(' · '),a].filter(Boolean).join('\n')}
return [q|| (draft.type===3?'Identify the hidden area.':''),a]}
function formatText(i){if(i===4)return $('#filePic').click()
let el=$('#'+focusSide),v=el.value.slice(el.selectionStart,el.selectionEnd)||'text',s=['**','*','• ','$','','{{'][i]
el.setRangeText(s+v+(i===5?'}}':i===2?'':s),el.selectionStart,el.selectionEnd,'end');el.focus();paint()}
function readPic(file){if(!file?.type.startsWith('image/'))return
let r=new FileReader();r.onload=()=>{draft.img=r.result;draft.rect=null;paint()};r.readAsDataURL(file)}
function paint(){
let [q,a]=pair()
$('#tip').innerHTML=draft.type===2?'Select text in the question. '+I('scissors','Hide selection','focusSide=\'front\';formatText(5)').replace('</button>','Hide selection</button>'):draft.type===3?'Paste or drop an image, then drag over the part to hide.':draft.type===1?'Saving creates a second card in reverse.':''
$('#live').innerHTML=`<div>${rich(q||'Question')}</div>${frame(draft,draft.type===3)}${draft.img?I('x','Remove image','draft.img=null;draft.rect=null;paint()'):''}<hr><div class=new>${rich(a||'Answer')}</div><p>${esc($('#hook').value)}</p>`
let pic=$('#live .pic');if(!pic||draft.type!==3)return
pic.onpointerdown=e=>{e.preventDefault();pic.setPointerCapture(e.pointerId);let b=pic.getBoundingClientRect(),x=(e.clientX-b.left)/b.width,y=(e.clientY-b.top)/b.height
pic.onpointermove=v=>{let u=Math.min(1,Math.max(0,(v.clientX-b.left)/b.width)),w=Math.min(1,Math.max(0,(v.clientY-b.top)/b.height));draft.rect=[Math.min(x,u),Math.min(y,w),Math.abs(u-x),Math.abs(w-y)];if(!pic.querySelector('span'))pic.append(document.createElement('span'));pic.querySelector('span').style.cssText=rectStyle(draft.rect)}
pic.onlostpointercapture=()=>pic.onpointermove=null}}
function importer(j=-1){
pop('Import cards',`<form class=importer><div class=columns><div>Destination${select('destination',['New deck',...names()],j+1,"document.querySelector('#deckname').hidden=this.value!=0")}<input id=deckname placeholder="New deck name" value="Imported cards" ${j>=0?'hidden':''}>
<input type=file id=upload accept=".csv,.tsv,.txt,.xlsx,.xls,.pdf,.pptx,.apkg"><p>Paste pairs separated by tabs, commas or a dash. For slides and PDFs, check the extracted text before saving.</p><textarea rows=8 id=raw placeholder="Term — definition"></textarea><button type=button class=outline onclick="example()">Try example</button></div><div><h2 id=summary>Preview</h2><div id=pairs></div></div></div><p id=error></p><button class=primary>Import cards</button></form>`)
$('#raw').oninput=previewPairs;$('#destination').addEventListener('change',previewPairs)
$('#upload').onchange=async e=>{let f=e.target.files[0];if(!f)return;$('#error').textContent='Reading file…';try{let text=await extract(f);$('#raw').value=text;$('#deckname').value=f.name.split('.')[0];$('#error').textContent=text?'':'No readable text found.';previewPairs()}catch{$('#error').textContent='Could not read this file. Try pasting text instead.'}}
$('.importer').onsubmit=e=>{e.preventDefault();let j=+$('#destination').value-1,pairs=validPairs();if(!pairs.length)return $('#error').textContent='Add at least one complete, unique pair.'
if(j<0){let d=[$('#deckname').value||'Imported cards','book-open','#a893ff',0,0,0];d.ids=[];j=decks.push(d)-1}pairs.forEach(([q,a])=>addPair(decks[j],q,a));detail(j);notify(pairs.length+' cards imported')}}
function example(){$('#raw').value='Diffusion — Movement down a concentration gradient\nOsmosis — Net movement of water through a selectively permeable membrane\nDiffusion — Duplicate';previewPairs()}
function previewPairs(){
let text=$('#raw').value.trim(),lines=Papa.parse(text,{delimiter:text.includes('\t')?'\t':text.includes(';')&&!text.includes(',')?';':',',skipEmptyLines:true}).data
let idx=/^deck$/i.test(lines[0]?.[0])?1:0
if(/^(term|question|front)$/i.test(lines[0]?.[idx]))lines.shift()
$('#pairs').innerHTML=lines.map(l=>{let [q,...rest]=l.length===1?l[0].split(/\s+[–—-]\s+|:\s+/):l.slice(idx);return `<div><input value="${attr(q||'')}"><input value="${attr(rest.join(', '))}"><small></small></div>`}).join('')
$('#pairs').oninput=validPairs;validPairs()}
function validPairs(){let seen=new Set(),j=+$('#destination').value-1,ok=[]
if(j>=0)cards(j).forEach(([d,k])=>seen.add(d[k].toLowerCase()))
for(let el of document.querySelectorAll('#pairs>div')){let [q,a]=[...el.querySelectorAll('input')].map(e=>e.value.trim()),tag=el.querySelector('small');tag.textContent=!q||!a?'Incomplete · skipped':seen.has(q.toLowerCase())?'Duplicate · skipped':'';if(!tag.textContent){ok.push([q,a]);seen.add(q.toLowerCase())}}
$('#summary').textContent=ok.length+' ready to import';return ok}
const loadJS=src=>new Promise((res,rej)=>{let s=document.createElement('script');s.src='lib/'+src+'.js';s.onload=res;s.onerror=rej;document.head.append(s)})
async function extract(f){
let ext=f.name.split('.').pop().toLowerCase(),buf=new Uint8Array(await f.arrayBuffer())
if(['xls','xlsx'].includes(ext)){await loadJS('xlsx.full.min');let book=XLSX.read(buf);return XLSX.utils.sheet_to_csv(book.Sheets[book.SheetNames[0]],{FS:'\t'})}
if(ext==='pdf'){let pdf=await import('./lib/pdf.min.mjs');pdf.GlobalWorkerOptions.workerSrc='./lib/pdf.worker.min.mjs';let doc=await pdf.getDocument({data:buf,isEvalSupported:false}).promise,lines=[];for(let n=1;n<=doc.numPages;n++){let p=await doc.getPage(n);lines.push((await p.getTextContent()).items.map(x=>x.str+(x.hasEOL?'\n':' ')).join('').trim())}return lines.join('\n')}
if(ext==='pptx'||ext==='apkg'){
await loadJS('zip');let files=fflate.unzipSync(buf,{filter:x=>/^ppt\/slides\/slide\d+.xml$|^collection\.anki/.test(x.name)})
if(ext==='pptx')return Object.keys(files).sort((a,b)=>a.localeCompare(b,'en',{numeric:true})).map(k=>{let [title,...body]=[...new DOMParser().parseFromString(fflate.strFromU8(files[k]),'text/xml').getElementsByTagName('a:t')].map(x=>x.textContent);return title+'\t'+body.join(' ')}).join('\n')
await loadJS('sql-wasm');let sql=await initSqlJs({locateFile:s=>'lib/'+s}),data=files['collection.anki21']||files['collection.anki2']
if(files['collection.anki21b']){await loadJS('index');data=fzstd.decompress(files['collection.anki21b'])}
let db=new sql.Database(data),pairs=db.exec('SELECT flds FROM notes')[0].values.map(([s])=>s.split('\x1f').slice(0,2).map(v=>v.replace(/<[^>]*>/g,' ').trim()));db.close();return Papa.unparse(pairs,{delimiter:'\t'})}
return f.text()}
