const {getQuickJS} = require('quickjs-emscripten');
const fs = require('fs');
(async()=>{
  const q=await getQuickJS(), ctx=q.newContext(), runtime=ctx.runtime;
  let pending=0, seen=[],logs=[],finished=false;
  function pump(){ const r=runtime.executePendingJobs(); if(r.error){logs.push('JS error: '+ctx.dump(r.error));r.error.dispose()} }
  function def(name,fn){let h=ctx.newFunction(name,fn);ctx.setProp(ctx.global,name,h);h.dispose()}
  def('randomHex',(n)=>ctx.newString(require('crypto').randomBytes(ctx.dump(n)).toString('hex')));
  def('nativeLog',(...args)=>{logs.push(args.map(x=>String(ctx.dump(x))).join(' '));return ctx.undefined});
  def('nativeFetch',(urlH,optH)=>{
    let url=ctx.dump(urlH),options=JSON.parse(ctx.dump(optH)), p=ctx.newPromise();pending++;
    (async()=>{try{let r=await fetch(url,{...options,signal:AbortSignal.timeout(12000)});let body=await r.text();seen.push(new URL(url).hostname+':'+r.status);return JSON.stringify({ok:r.ok,status:r.status,body,headers:{}})}catch(e){seen.push('red:'+e.name);return JSON.stringify({ok:false,status:0,body:'',headers:{}})}})().then(v=>{let h=ctx.newString(v);p.resolve(h);h.dispose();p.dispose();pending--;pump()});
    return p.handle;
  });
  def('nativeTimer',(msH)=>{const p=ctx.newPromise();pending++;setTimeout(()=>{p.resolve(ctx.undefined);p.dispose();pending--;pump()},ctx.dump(msH));return p.handle});
  const shim=`var module={exports:{}};var console={log:nativeLog,error:nativeLog};var chars='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=';
  function atob(input){var str=String(input).replace(/=+$/,'');if(str.length%4===1)throw Error('InvalidCharacterError');var output='',bc=0,bs,buffer,idx=0;while((buffer=str.charAt(idx++))){buffer=chars.indexOf(buffer);if(buffer===-1)continue;bs=bc%4?bs*64+buffer:buffer;if(bc++%4)output+=String.fromCharCode(255&(bs>>((-2*bc)&6)))}return output}
  function btoa(input){var str=String(input),output='';for(var block,charCode,idx=0,map=chars;str.charAt(idx|0)||(map='=',idx%1);output+=map.charAt(63&(block>>(8-(idx%1)*8)))){charCode=str.charCodeAt(idx+=3/4);if(charCode>255)throw Error('InvalidCharacterError');block=(block<<8)|charCode}return output}
  var TextEncoder=function(){};TextEncoder.prototype.encode=function(s){var e=unescape(encodeURIComponent(s)),b=new Uint8Array(e.length);for(var i=0;i<e.length;i++)b[i]=e.charCodeAt(i);return b};var TextDecoder=function(){};TextDecoder.prototype.decode=function(a){var s='';for(var i=0;i<a.length;i++)s+='%'+a[i].toString(16).padStart(2,'0');return decodeURIComponent(s)};var crypto={getRandomValues:function(a){var h=randomHex(a.length);for(var i=0;i<a.length;i++)a[i]=parseInt(h.slice(i*2,i*2+2),16);return a}};
  var fetch=async function(url,options){var r=JSON.parse(await nativeFetch(url,JSON.stringify(options||{})));return {ok:r.ok,status:r.status,text:async()=>r.body,headers:{get:()=>null}}};var timers={},tid=0;function setTimeout(f,ms){var id=++tid;timers[id]=true;nativeTimer(ms).then(()=>{if(timers[id])f()});return id}function clearTimeout(id){delete timers[id]};`;
  let result=ctx.evalCode(shim+fs.readFileSync('providers/gnulahd.js','utf8').replace('decoded = decodeBysePlayback(raw && raw.playback);\n      } catch (_) {\n      }','decoded = decodeBysePlayback(raw && raw.playback);\n      } catch (_) { console.log("FAST: " + (_.stack || _.message)); }')+`;module.exports.getStreams('1280115','movie').then(x=>{globalThis.done=true;globalThis.output=JSON.stringify(x.map(s=>s.name))}).catch(e=>{globalThis.done=true;globalThis.output='ERROR '+e.message});`);
  if(result.error){logs.push('eval error '+ctx.dump(result.error));result.error.dispose()}else result.value.dispose();pump();
  let end=Date.now()+55000;while(Date.now()<end){await new Promise(r=>setTimeout(r,100));let h=ctx.evalCode('typeof done!=="undefined"');let done=h.value?ctx.dump(h.value):false;if(h.value)h.value.dispose();if(done){finished=true;break}}
  const o=ctx.evalCode('globalThis.output||"sin resultado"'),out=o.value?ctx.dump(o.value):'error'; if(o.value)o.value.dispose();
  console.log('::notice title=QuickJS::'+JSON.stringify({finished,out,logs,seen,pending}).replace(/%/g,'%25').replace(/\n/g,'%0A'));
  process.exit(0);
})().catch(e=>{console.log('::error::'+e.message);process.exit(1)});
