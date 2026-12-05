const esbuild = require('esbuild');
const common = { entryPoints: ['src/gnulahd/index.js'], bundle: true, platform: 'neutral', format: 'cjs', target: 'es2016', external: ['cheerio-without-node-native', 'react-native-cheerio', 'cheerio', 'crypto-js', 'axios'] };
Promise.all([
  esbuild.build({ ...common, outfile: 'providers/gnulahd.js', define: { NULAT_HOST_GROUP: '"fast"' } }),
  esbuild.build({ ...common, outfile: 'providers/gnulahd-byse.js', define: { NULAT_HOST_GROUP: '"byse"' } }),
]).catch(() => { process.exitCode = 1; });
