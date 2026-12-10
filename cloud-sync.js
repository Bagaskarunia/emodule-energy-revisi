'use strict';
// Endpoint hanya menerima cadangan; spreadsheet guru tetap privat.
window.CKCM_CLOUD_URL = window.CKCM_CLOUD_URL ?? 'https://script.google.com/macros/s/AKfycbwuvKwtCoH6k0CaGCIGXXDyzQSprlI8cZaM0gcrBxIQHX06SV4jU2iB7bx_TJIFldsdlA/exec';
(() => {
  const key = 'ckcm-cloud-v1';
  let meta, timer, flight, bridge, bridgeOrigin, frame, pending, serial=0;
  const channel=crypto.randomUUID();
  try { meta=JSON.parse(localStorage.getItem(key)||'null'); } catch {}
  if(!meta || meta.version!==1)meta={version:1,records:{}};
  function persist(){try{localStorage.setItem(key,JSON.stringify(meta));return true;}catch{return false;}}
  function status(text){
    ['global-status','status'].forEach(id=>{
      const local=document.getElementById(id); if(!local)return;
      let el=document.getElementById(id+'-cloud');
      if(!el){el=document.createElement('p');el.id=id+'-cloud';el.setAttribute('role','status');local.insertAdjacentElement('afterend',el);}
      el.textContent=text;
    });
  }
  function identity(s){return [s.name,s.className,s.school].map(v=>String(v||'').trim()).join('\u0000');}
  function fingerprint(text){
    let a=2166136261,b=5381;
    for(let i=0;i<text.length;i++){a=Math.imul(a^text.charCodeAt(i),16777619);b=Math.imul(b,33)^text.charCodeAt(i);}
    return text.length+':'+(a>>>0).toString(16)+':'+(b>>>0).toString(16);
  }
  function queue(state){
    const s=state.student;
    if(!s||![s.name,s.className,s.school].every(v=>String(v||'').trim())){status('Lengkapi nama, kelas, dan sekolah untuk cadangan online.');return;}
    const snapshot=JSON.parse(JSON.stringify(state));
    delete snapshot.updatedAt;
    const encoded=JSON.stringify(snapshot),signature=fingerprint(encoded),who=identity(s);
    if(encoded.length>2000000){status('Cadangan online melebihi batas ukuran. Unduh cadangan progres untuk menyimpan seluruh data.');return;}
    let record=meta.records[who];
    if(!record)record=meta.records[who]={id:crypto.randomUUID(),token:crypto.randomUUID()+crypto.randomUUID(),revision:0};
    if(record.ack===signature&&!flight){pending=null;clearTimeout(timer);status('Cadangan online tersimpan.');return;}
    if(!pending||pending.signature!==signature||pending.record!==record){
      record.revision++;
      pending={record,signature,payload:{id:record.id,token:record.token,revision:record.revision,state:snapshot}};
      if(!persist()){pending=null;status('Cadangan online tertunda karena penyimpanan perangkat penuh. Unduh cadangan.');return;}
    }
    status(window.CKCM_CLOUD_URL?'Perubahan menunggu cadangan online.':'Cadangan online belum diaktifkan. Jawaban tetap tersimpan di perangkat.');
    clearTimeout(timer);timer=setTimeout(send,10000);
  }
  function connect(){
    if(frame||!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(window.CKCM_CLOUD_URL))return;
    frame=document.createElement('iframe');frame.hidden=true;frame.title='Penyimpanan cadangan CKCM';
    frame.src=window.CKCM_CLOUD_URL+'?channel='+encodeURIComponent(channel);
    document.body.append(frame);
  }
  function send(){
    if(!pending||flight||!window.CKCM_CLOUD_URL)return;
    if(!navigator.onLine){status('Sedang offline. Cadangan online akan dicoba saat terhubung.');return;}
    connect();
    if(!bridge){status('Menghubungkan cadangan online…');clearTimeout(timer);timer=setTimeout(()=>{status('Cadangan online belum terhubung. Jawaban tetap di perangkat.');send();},30000);return;}
    flight={...pending,requestId:String(++serial)};
    bridge.postMessage({action:'save',channel,requestId:flight.requestId,payload:flight.payload},bridgeOrigin);
    status('Mengirim cadangan online…');
    clearTimeout(timer);timer=setTimeout(()=>{flight=null;status('Konfirmasi cadangan belum diterima. Akan dicoba kembali.');timer=setTimeout(send,30000);},45000);
  }
  window.addEventListener('message',event=>{
    const d=event.data;
    if(!d||d.ckcmCloud!==1||d.channel!==channel||!/^https:\/\/[a-z0-9-]+\.googleusercontent\.com$/.test(event.origin))return;
    if(d.action==='ready'){
      if(bridge&&event.source!==bridge)return;
      bridge=event.source;bridgeOrigin=event.origin;clearTimeout(timer);send();return;
    }
    if(event.source!==bridge||!flight||d.requestId!==flight.requestId)return;
    clearTimeout(timer);
    if(d.action==='saved'&&d.result?.ok===true&&d.result.revision===flight.payload.revision){
      flight.record.ack=flight.signature;persist();
      if(pending?.signature===flight.signature&&pending.record===flight.record)pending=null;
      flight=null;status('Cadangan online tersimpan pada '+new Date(d.result.savedAt).toLocaleString('id-ID'));
      if(pending)timer=setTimeout(send,10000);
    }else{flight=null;status('Cadangan online belum berhasil. Akan dicoba kembali; jawaban tetap di perangkat.');timer=setTimeout(send,30000);}
  });
  window.addEventListener('online',()=>{clearTimeout(timer);send();});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)send();});
  window.CKCMCloud={queue,retry:send};
})();
