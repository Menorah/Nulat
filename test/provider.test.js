const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { getStreams } = require('../src/gnulahd/index.js');
const originalFetch = global.fetch;
afterEach(() => { global.fetch = originalFetch; });
function response(text, ok = true) { return { ok, status: ok ? 200 : 404, text: async () => text }; }
function encoded(obj) { const key = [103,78,55,100]; return Buffer.from(Buffer.from(JSON.stringify(obj)).map((b,i) => b ^ key[i%4])).toString('base64'); }
function mock(type) {
  const requests = [];
  global.fetch = async (url, options = {}) => {
    requests.push([url, options]);
    if (url.includes('api.themoviedb.org')) return response(JSON.stringify({ id: 42, title: type === 'movie' ? 'La película' : undefined, name: type === 'tv' ? 'La serie' : undefined, release_date:'2020-01-01', first_air_date:'2020-01-01' }));
    if (url.includes('/?s=')) return response(`<a class="gnrd-card" href="/ver/test/"><span class="gnrd-card-title">La ${type === 'movie' ? 'película' : 'serie'}</span><span>2020</span></a>`);
    if (url.endsWith('/ver/test/')) return response(type === 'movie' ? '<div class="gnrd-eyebrow">2020</div><script>var _gnrdPid = 123; var _gnrdTok = "abcdef";</script>' : '<a href="/test-1x02/">1x02</a>');
    if (url.endsWith('/test-1x02/')) return response('var _gnrdPid = 123; var _gnrdTok = "abcdef";');
    if (url.includes('/wp-json/gnrd/v1/player?')) return response(JSON.stringify({p: encoded({langs:[{label:'Latino',servers:[{src:'https://savefiles.com/e/abc',name:'Servidor 1'},{src:'https://unsupported.example/embed/abc'}]}]})}));
    if (url === 'https://savefiles.com/e/abc') return response('embed');
    if (url === 'https://savefiles.com/dl') return response('sources: [{file:"https://cdn.example/video.m3u8?token=abc"}]');
    return response('', false);
  };
  return requests;
}
for (const type of ['movie','tv']) test('mock completo ' + type, async () => {
  const requests = mock(type); const streams = await getStreams('42',type,1,2);
  assert.equal(streams.length, 1); assert.equal(streams[0].url,'https://cdn.example/video.m3u8?token=abc');
  assert.equal(streams[0].headers.Referer,'https://savefiles.com/');
  assert.equal(requests.some(([url]) => url.endsWith('/test-1x02/')), type === 'tv');
});
test('entradas inválidas no generan peticiones', async () => { let called = false; global.fetch = () => { called = true; }; assert.deepEqual(await getStreams('12','tv',null,1), []); assert.deepEqual(await getStreams('12','other'), []); assert.equal(called, false); });
test('errores de red devuelven lista vacía', async () => { global.fetch = async () => { throw new Error('red'); }; assert.deepEqual(await getStreams('42','movie'), []); });
test('encuentra serie por título original aunque el año de la tarjeta difiera', async () => {
  global.fetch = async url => {
    if (url.includes('api.themoviedb.org')) return response(JSON.stringify({ id: 99, name: 'Tulsa King', first_air_date: '2022-11-13' }));
    if (url.includes('/?s=')) return response('<a class="gnrd-card" href="/ver/tulsa-king/"><span class="gnrd-card-title">Rey de Tulsa</span>2024</a>');
    if (url.endsWith('/ver/tulsa-king/')) return response('<div class="gnrd-fi-orig">Tulsa King</div><a href="/tulsa-king-1x09/">1x09</a>');
    if (url.endsWith('/tulsa-king-1x09/')) return response('var _gnrdPid=123; var _gnrdTok="abcdef";');
    if (url.includes('/wp-json/')) return response(JSON.stringify({p: encoded({langs:[{label:'Latino',servers:[{src:'https://cdn.example/video.m3u8'}]}]})}));
    return response('', false);
  };
  const result = await getStreams('99', 'tv', 1, 9);
  assert.equal(result.length, 1);
});
test('resuelve Voe y conserva idiomas con el mismo enlace', async () => {
  const source = 'https://cdn.example/video.m3u8';
  const raw = Buffer.from(JSON.stringify({source})).toString('base64').split('').reverse().map(c => String.fromCharCode(c.charCodeAt(0)+3)).join('');
  const payload = Buffer.from(raw, 'binary').toString('base64').replace(/[a-zA-Z]/g, c => String.fromCharCode((c.charCodeAt(0)-(c <= 'Z' ? 65 : 97)+13)%26+(c <= 'Z' ? 65 : 97)));
  global.fetch = async url => {
    if (url.includes('api.themoviedb.org')) return response(JSON.stringify({id: 42, title:'Movie', release_date:'2020-01-01'}));
    if (url.includes('/?s=')) return response('<a class="gnrd-card" href="/ver/movie/"><span class="gnrd-card-title">Movie</span>2020</a>');
    if (url.endsWith('/ver/movie/')) return response('var _gnrdPid=1; var _gnrdTok="abcdef";');
    if (url.includes('/wp-json/')) return response(JSON.stringify({p: encoded({langs:['Latino','Subtitulado'].map(label => ({label,servers:[{src:'https://voe.sx/e/abc'}]}))})}));
    if (url === 'https://voe.sx/e/abc') return response('<script type="application/json">'+JSON.stringify([payload])+'</script>');
    return response('',false);
  };
  const result = await getStreams('42','movie');
  assert.equal(result.length, 2); assert.equal(result[0].url,source); assert.match(result[1].title,/Subtitulado/);
});
test('usa id y token de la tarjeta del episodio, sin depender de la página del episodio', async () => {
  const calls=[];
  global.fetch = async url => {
    calls.push(url);
    if (url.includes('api.themoviedb.org')) return response(JSON.stringify({id:42,name:'The Crown',first_air_date:'2016-01-01'}));
    if (url.includes('/?s=')) return response('<a class="gnrd-card" href="/ver/the-crown/"><span class="gnrd-card-title">The Crown</span>2016</a>');
    if (url.endsWith('/ver/the-crown/')) return response('<a class="gnrd-epc" href="/the-crown-6x09/" data-id="526797" data-t="abcdef" data-s="6" data-e="9">Episodio 9</a>');
    if (url.includes('/wp-json/')) return response(JSON.stringify({p:encoded({langs:[{label:'Latino',servers:[{src:'https://cdn.example/test.m3u8'}]}]})}));
    return response('',false);
  };
  const result=await getStreams('42','tv',6,9);
  assert.equal(result.length,1); assert.ok(calls.some(x => x.includes('player?id=526797&t=abcdef'))); assert.equal(calls.some(x=>x.endsWith('/the-crown-6x09/')),false);
});
test('usa el resolvedor SaveFiles de Gnula con el token de la ficha', async () => {
  global.fetch=async url => {
    if (url.includes('api.themoviedb.org')) return response(JSON.stringify({id:42,title:'Movie',release_date:'2020-01-01'}));
    if (url.includes('/?s=')) return response('<a class="gnrd-card" href="/ver/movie/"><span class="gnrd-card-title">Movie</span>2020</a>');
    if (url.endsWith('/ver/movie/')) return response('var _gnrdPid=1; var _gnrdTok="abcdef"; var SF_RESOLVE=\'/panel/savefiles-resolve.php\', SF_AUTH=\'&t=abcdef\';');
    if (url.includes('/wp-json/')) return response(JSON.stringify({p:encoded({langs:[{label:'Latino',servers:[{src:'https://savefiles.com/e/abc'}]}]})}));
    if (url.includes('/panel/savefiles-resolve.php?code=abc&t=abcdef')) return response(JSON.stringify({master:'https://cdn.example/test.m3u8'}));
    return response('',false);
  };
  assert.equal((await getStreams('42','movie'))[0].url,'https://cdn.example/test.m3u8');
});
test('usa el reproductor Vidara de Gnula y devuelve solo playlists válidas', async () => {
  global.fetch=async url => {
    if (url.includes('api.themoviedb.org')) return response(JSON.stringify({id:42,name:'Tulsa King',first_air_date:'2022-01-01'}));
    if (url.includes('/?s=')) return response('<a class="gnrd-card" href="/ver/tulsa-king/"><span class="gnrd-card-title">Tulsa King</span></a>');
    if (url.endsWith('/ver/tulsa-king/')) return response('<a class="gnrd-epc" href="/tulsa-king-1x09/" data-id="1" data-t="abcdef" data-s="1" data-e="9">1x09</a><script>var VD_RESOLVE=\'/panel/vidara-resolve.php\', VD_AUTH=\'&t=abcdef\';</script>');
    if (url.includes('/wp-json/')) return response(JSON.stringify({p:encoded({langs:[{label:'Latino',servers:[{src:'https://vidara.to/e/abc'}]}]})}));
    if (url.includes('/panel/vidara-resolve.php?pl=1&code=abc&host=vidara.to&t=abcdef')) return response('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=800000\nvideo.m3u8');
    return response('',false);
  };
  const streams = await getStreams('42','tv',1,9);
  assert.equal(streams.length,1); assert.match(streams[0].url,/vidara-resolve/);
});
test('resuelve Byse con API de reproducción AES-GCM', async () => {
  const crypto = require('node:crypto'); const key=Buffer.alloc(32,7), iv=Buffer.alloc(12,3);
  const cipher=crypto.createCipheriv('aes-256-gcm',key,iv);
  const encrypted=Buffer.concat([cipher.update(JSON.stringify({sources:[{url:'https://cdn.example/master.m3u8'}]})),cipher.final(),cipher.getAuthTag()]);
  global.fetch=async url=>{
    if(url.includes('api.themoviedb.org'))return response(JSON.stringify({id:42,name:'Tulsa King',first_air_date:'2022-01-01'}));
    if(url.includes('/?s='))return response('<a class="gnrd-card" href="/ver/tulsa/"><span class="gnrd-card-title">Tulsa King</span></a>');
    if(url.endsWith('/ver/tulsa/'))return response('<a class="gnrd-epc" href="/tulsa-1x09/" data-id="1" data-t="abcdef" data-s="1" data-e="9">1x09</a>');
    if(url.includes('/wp-json/'))return response(JSON.stringify({p:encoded({langs:[{label:'Latino',servers:[{src:'https://byse.sx/e/abc'}]}]})}));
    if(url==='https://byse.sx/api/videos/abc/embed/details')return response(JSON.stringify({embed_frame_url:'https://embed.example/2cm/abc'}));
    if(url==='https://cdn.example/master.m3u8')return response('#EXTM3U');
    if(url==='https://embed.example/api/videos/abc/embed/playback')return response(JSON.stringify({playback:{key_parts:[key.subarray(0,16).toString('base64url'),key.subarray(16).toString('base64url')],iv:iv.toString('base64url'),payload:encrypted.toString('base64url')}}));
    return response('',false);
  };
  const streams=await getStreams('42','tv',1,9);
  assert.equal(streams.length,1); assert.equal(streams[0].url,'https://cdn.example/master.m3u8');
});
test('Vidara directo usa api/stream y elimina #gnraw y parámetros', async () => {
  const calls = [];
  global.fetch = async (url, options = {}) => {
    calls.push([url, options]);
    if (url.includes('api.themoviedb.org')) return response(JSON.stringify({id:42,name:'Tulsa King',first_air_date:'2022-01-01'}));
    if (url.includes('/?s=')) return response('<a class="gnrd-card" href="/ver/tulsa/"><span class="gnrd-card-title">Tulsa King</span></a>');
    if (url.endsWith('/ver/tulsa/')) return response('<a class="gnrd-epc" href="/tulsa-1x09/" data-id="1" data-t="abcdef" data-s="1" data-e="9">1x09</a>');
    if (url.includes('/wp-json/')) return response(JSON.stringify({p:encoded({langs:[{label:'Latino',servers:[{src:'https://vidara.to/e/abc?foo=1#gnraw'}]}]})}));
    if (url === 'https://vidara.to/api/stream') return response(JSON.stringify({streaming_url:'https://cdn.example/master.m3u8'}));
    if (url === 'https://cdn.example/master.m3u8') return response('#EXTM3U');
    return response('',false);
  };
  const streams = await getStreams('42','tv',1,9);
  assert.equal(streams[0].url,'https://cdn.example/master.m3u8');
  const request = calls.find(([url]) => url === 'https://vidara.to/api/stream');
  assert.deepEqual(JSON.parse(request[1].body), {filecode:'abc',device:'web'}); assert.equal(request[1].headers.Origin,'https://vidara.to');
});
test('SaveFiles acepta fuentes empaquetadas y archivos mp4 sin carga previa del embed', async () => {
  const calls=[];
  global.fetch=async (url, options={})=>{
    calls.push(url);
    if(url.includes('api.themoviedb.org'))return response(JSON.stringify({id:42,title:'Movie',release_date:'2020-01-01'}));
    if(url.includes('/?s='))return response('<a class="gnrd-card" href="/ver/movie/"><span class="gnrd-card-title">Movie</span>2020</a>');
    if(url.endsWith('/ver/movie/'))return response('var _gnrdPid=1; var _gnrdTok="abcdef";');
    if(url.includes('/wp-json/'))return response(JSON.stringify({p:encoded({langs:[{label:'Latino',servers:[{src:'https://savefiles.top/e/abc#gnraw'}]}]})}));
    if(url==='https://savefiles.top/dl')return response("eval(function(p,a,c,k,e,d){return p}('0:[{1:\"2://3.4/5.6\"}]',7,7,'sources|file|https|cdn|example|movie|mp4'.split('|'),0,{}))");
    return response('',false);
  };
  const streams=await getStreams('42','movie');
  assert.equal(streams.length,1); assert.equal(streams[0].url,'https://cdn.example/movie.mp4'); assert.equal(streams[0].type,'mp4');
  assert.equal(calls.some(u=>u.includes('/e/abc')),false);
});
test('etiqueta de episodio incluye serie, capítulo, idioma y servidor sin calidad inventada', async () => {
  global.fetch=async url=>{
    if(url.includes('api.themoviedb.org'))return response(JSON.stringify({id:153312,name:'Tulsa King',first_air_date:'2022-01-01'}));
    if(url.includes('/?s='))return response('<a class="gnrd-card" href="/ver/tulsa/"><span class="gnrd-card-title">Tulsa King</span></a>');
    if(url.endsWith('/ver/tulsa/'))return response('<a class="gnrd-epc" href="/tulsa-1x09/" data-id="1" data-t="abcdef" data-s="1" data-e="9"><span class="gnrd-epc-title">Buen viaje</span></a>');
    if(url.includes('/wp-json/'))return response(JSON.stringify({p:encoded({langs:[{label:'Latino',servers:[{src:'https://savefiles.com/e/abc'}]},{label:'Subtitulado',servers:[{src:'https://savefiles.com/e/abc'}]}]})}));
    if(url==='https://savefiles.com/dl')return response('sources: [{file:"https://cdn.example/video.m3u8"}]');
    return response('',false);
  };
  const streams=await getStreams('153312','tv',1,9);
  assert.equal(streams.length,2);
  assert.equal(streams[0].name,'Tulsa King · T1 E9 · Buen viaje · SaveFiles · Latino');
  assert.equal(streams[1].language,'Subtitulado');
  assert.equal(streams[0].title,streams[0].name); assert.equal(streams[0].quality,undefined);
});
test('etiqueta de película incluye nombre y audio sin inventar capítulo', async () => {
  mock('movie'); const stream=(await getStreams('42','movie'))[0];
  assert.equal(stream.name,'La película · SaveFiles · Latino'); assert.equal(stream.language,'Latino'); assert.equal(stream.quality,undefined);
});
test('Byse usa las claves indicadas por la versión y alterna ruta de detalles', async () => {
  const crypto=require('node:crypto'),key=Buffer.alloc(32,11),iv=Buffer.alloc(12,9);
  const cipher=crypto.createCipheriv('aes-256-gcm',key,iv);
  const encrypted=Buffer.concat([cipher.update(JSON.stringify({sources:[{url:'https://cdn.example/stream.m3u8'}]})),cipher.final(),cipher.getAuthTag()]);
  let keys=Array(30).fill('AA');keys[1]=key.subarray(0,16).toString('base64url');keys[28]=key.subarray(16).toString('base64url');
  global.fetch=async url=>{
    if(url.includes('api.themoviedb.org'))return response(JSON.stringify({id:42,title:'Movie',release_date:'2020-01-01'}));
    if(url.includes('/?s='))return response('<a class="gnrd-card" href="/ver/movie/"><span class="gnrd-card-title">Movie</span></a>');
    if(url.endsWith('/ver/movie/'))return response('var _gnrdPid=1; var _gnrdTok="abcdef";');
    if(url.includes('/wp-json/'))return response(JSON.stringify({p:encoded({langs:[{label:'Latino',servers:[{src:'https://byse.sx/e/abc'}]}]})}));
    if(url==='https://byse.sx/api/videos/abc/details')return response(JSON.stringify({embed_frame_url:'https://embed.example/2cm/abc'}));
    if(url==='https://cdn.example/stream.m3u8')return response('#EXTM3U');
    if(url==='https://embed.example/api/videos/abc/embed/playback')return response(JSON.stringify({playback:{version:'2',key_parts:keys,iv:iv.toString('base64url'),payload:encrypted.toString('base64url')}}));
    return response('',false);
  };
  const streams=await getStreams('42','movie');assert.equal(streams.length,1);assert.equal(streams[0].url,'https://cdn.example/stream.m3u8');
});
test('Byse autenticado integrado devuelve vídeo, calidad y subtítulos', async () => {
  const crypto=require('node:crypto'); const descriptor=Object.getOwnPropertyDescriptor(global,'crypto');
  Object.defineProperty(global,'crypto',{value:crypto.webcrypto,configurable:true});
  const key=Buffer.alloc(32,31),iv=Buffer.alloc(12,21),cipher=crypto.createCipheriv('aes-256-gcm',key,iv);
  const plain=JSON.stringify({sources:[{url:'https://cdn.example/s.m3u8',height:720}],tracks:[{url:'https://cdn.example/es.vtt',label:'Español'}]});
  const payload=Buffer.concat([cipher.update(plain),cipher.final(),cipher.getAuthTag()]).toString('base64url');
  const ok=data=>({ok:true,status:200,text:async()=>JSON.stringify(data),headers:{get:()=>null}});
  const fail={ok:false,status:403,text:async()=>'{}',headers:{get:()=>null}};
  global.fetch=async (url,opts={})=>{
    if(url.includes('api.themoviedb.org')) return ok({id:42,title:'Movie',release_date:'2020-01-01'});
    if(url.includes('/?s='))return response('<a class="gnrd-card" href="/ver/movie/"><span class="gnrd-card-title">Movie</span></a>');
    if(url.endsWith('/ver/movie/'))return response('var _gnrdPid=1; var _gnrdTok="abcdef";');
    if(url.includes('/wp-json/'))return ok({p:encoded({langs:[{label:'Latino',servers:[{src:'https://byse.sx/e/xyz'}]}]})});
    if(url.endsWith('/embed/details'))return ok({embed_frame_url:'https://byse-auth-fixture.example/2cm/xyz'});
    if(url.endsWith('/embed/playback'))return fail;
    if(url.endsWith('/access/challenge'))return ok({challenge_id:'abc',nonce:'challenge'});
    if(url.endsWith('/access/attest'))return ok({viewer_id:'viewer',token:'token'});
    if(url==='https://cdn.example/s.m3u8')return response('#EXTM3U');
    if(url.endsWith('/xyz/playback'))return ok({playback:{iv:iv.toString('base64url'),payload,key_parts:[key.subarray(0,16).toString('base64url'),key.subarray(16).toString('base64url')]}});
    return fail;
  };
  try { const result=await getStreams('42','movie'); assert.equal(result.length,1);assert.equal(result[0].quality,'720p');assert.equal(result[0].subtitles[0].url,'https://cdn.example/es.vtt'); }
  finally { if(descriptor) Object.defineProperty(global,'crypto',descriptor); else delete global.crypto; }
});
test('Byse omite listas inexistentes pero conserva candidatas accesibles', async () => {
  const crypto=require('node:crypto'),key=Buffer.alloc(32,19),iv=Buffer.alloc(12,20),cipher=crypto.createCipheriv('aes-256-gcm',key,iv);
  const payload=Buffer.concat([cipher.update(JSON.stringify({sources:[{url:'https://cdn.example/dead.m3u8',height:1080},{url:'https://cdn.example/alive.m3u8',height:720}]})),cipher.final(),cipher.getAuthTag()]).toString('base64url');
  global.fetch=async url=>{
    if(url.includes('api.themoviedb.org'))return response(JSON.stringify({id:42,title:'Movie',release_date:'2020-01-01'}));
    if(url.includes('/?s='))return response('<a class="gnrd-card" href="/ver/movie/"><span class="gnrd-card-title">Movie</span></a>');
    if(url.endsWith('/ver/movie/'))return response('var _gnrdPid=1; var _gnrdTok="abcdef";');
    if(url.includes('/wp-json/'))return response(JSON.stringify({p:encoded({langs:[{label:'Latino',servers:[{src:'https://byse.sx/e/abc'}]}]})}));
    if(url.endsWith('/embed/details'))return response(JSON.stringify({embed_frame_url:'https://embed.example/2cm/abc'}));
    if(url.endsWith('/embed/playback'))return response(JSON.stringify({playback:{iv:iv.toString('base64url'),payload,key_parts:[key.subarray(0,16).toString('base64url'),key.subarray(16).toString('base64url')]}}));
    if(url==='https://cdn.example/alive.m3u8')return response('#EXTM3U');
    return response('',false);
  };
  const streams=await getStreams('42','movie'); assert.equal(streams.length,1); assert.equal(streams[0].url,'https://cdn.example/alive.m3u8');assert.equal(streams[0].quality,'720p');
});
test('Byse usa agente móvil para extracción, comprobación y reproducción', async () => {
  const crypto=require('node:crypto'),key=Buffer.alloc(32,3),iv=Buffer.alloc(12,8),cipher=crypto.createCipheriv('aes-256-gcm',key,iv);
  const payload=Buffer.concat([cipher.update(JSON.stringify({sources:[{url:'https://cdn.example/stream.m3u8',height:720}]})),cipher.final(),cipher.getAuthTag()]).toString('base64url');
  const userAgents=[];
  global.fetch=async (url,opts={})=>{
    if(url.includes('api.themoviedb.org'))return response(JSON.stringify({id:42,title:'Movie',release_date:'2020-01-01'}));
    if(url.includes('/?s='))return response('<a class="gnrd-card" href="/ver/movie/"><span class="gnrd-card-title">Movie</span></a>');
    if(url.endsWith('/ver/movie/'))return response('var _gnrdPid=1; var _gnrdTok="abcdef";');
    if(url.includes('/wp-json/'))return response(JSON.stringify({p:encoded({langs:[{label:'Latino',servers:[{src:'https://bysevepoin.com/e/abc'}]}]})}));
    if(url.includes('/embed/details')) {userAgents.push(opts.headers['User-Agent']);return response(JSON.stringify({embed_frame_url:'https://embed.example/2cm/abc'}));}
    if(url.includes('/embed/playback')) {userAgents.push(opts.headers['User-Agent']);return response(JSON.stringify({playback:{iv:iv.toString('base64url'),payload,key_parts:[key.subarray(0,16).toString('base64url'),key.subarray(16).toString('base64url')]}}));}
    if(url==='https://cdn.example/stream.m3u8') {userAgents.push(opts.headers['User-Agent']);return response('#EXTM3U');}
    return response('',false);
  };
  const streams=await getStreams('42','movie');assert.equal(streams.length,1);assert.equal(userAgents.length,3);userAgents.forEach(a=>assert.match(a,/Android 13.*Chrome\/126.*Mobile/));assert.match(streams[0].headers['User-Agent'],/Android 13/);
});
test('un servidor que no responde no impide devolver otras fuentes', async () => {
  const realTimer = global.setTimeout;
  global.setTimeout = (fn, ms) => realTimer(fn, Math.min(ms, 30));
  global.fetch = async url => {
    if (url.includes('api.themoviedb.org')) return response(JSON.stringify({id:42,title:'Movie',release_date:'2020-01-01'}));
    if (url.includes('/?s=')) return response('<a class="gnrd-card" href="/ver/movie/"><span class="gnrd-card-title">Movie</span></a>');
    if (url.endsWith('/ver/movie/')) return response('var _gnrdPid=1; var _gnrdTok="abcdef";');
    if (url.includes('/wp-json/')) return response(JSON.stringify({p:encoded({langs:[{label:'Latino',servers:[{src:'https://savefiles.com/e/hang'},{src:'https://cdn.example/movie.m3u8'}]}]})}));
    if (url.includes('savefiles.com')) return new Promise(() => {});
    return response('',false);
  };
  try {
    const streams = await getStreams('42','movie');
    assert.equal(streams.length,1);
    assert.equal(streams[0].url,'https://cdn.example/movie.m3u8');
  } finally { global.setTimeout = realTimer; }
});
test('los scrapers publicados separan Byse y entregan las demás fuentes sin esperarlo', async () => {
  const fast = require('../providers/gnulahd.js').getStreams;
  const byse = require('../providers/gnulahd-byse.js').getStreams;
  const crypto=require('node:crypto'),key=Buffer.alloc(32,5),iv=Buffer.alloc(12,9),cipher=crypto.createCipheriv('aes-256-gcm',key,iv);
  const payload=Buffer.concat([cipher.update(JSON.stringify({sources:[{url:'https://cdn.example/byse.m3u8'}]})),cipher.final(),cipher.getAuthTag()]).toString('base64url');
  let release; const gate = new Promise(resolve => { release = resolve; }); let dlCalls=0;
  global.fetch=async (url)=>{
    if(url.includes('api.themoviedb.org'))return response(JSON.stringify({id:42,title:'Movie',release_date:'2020-01-01'}));
    if(url.includes('/?s='))return response('<a class="gnrd-card" href="/ver/movie/"><span class="gnrd-card-title">Movie</span></a>');
    if(url.endsWith('/ver/movie/'))return response('var _gnrdPid=1; var _gnrdTok="abcdef";');
    if(url.includes('/wp-json/'))return response(JSON.stringify({p:encoded({langs:['Latino','Subtitulado'].map(label=>({label,servers:[{src:'https://savefiles.com/e/abc'},{src:'https://byse.sx/e/abc'}]}))})}));
    if(url==='https://savefiles.com/dl'){dlCalls++;return response('sources: [{file:"https://cdn.example/fast.m3u8"}]');}
    if(url.endsWith('/embed/details')){await gate;return response(JSON.stringify({embed_frame_url:'https://embed.example/2cm/abc'}));}
    if(url.endsWith('/embed/playback'))return response(JSON.stringify({playback:{iv:iv.toString('base64url'),payload,key_parts:[key.subarray(0,16).toString('base64url'),key.subarray(16).toString('base64url')]}}));
    if(url==='https://cdn.example/byse.m3u8')return response('#EXTM3U');
    return response('',false);
  };
  try {
    const late=byse('42','movie'); const early=await fast('42','movie');
    assert.equal(early.length,2);assert.ok(early.every(s=>s.name.includes('SaveFiles')));assert.equal(dlCalls,1);
    release(); const later=await late;assert.equal(later.length,2);assert.ok(later.every(s=>s.name.includes('Byse')));
  } finally { release(); }
});
