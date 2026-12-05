const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { getStreams } = require('../providers/gnulahd.js');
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
