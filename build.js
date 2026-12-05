const esbuild = require('esbuild');
esbuild.build({ entryPoints: ['src/gnulahd/index.js'], bundle: true, platform: 'neutral', format: 'cjs', target: 'es2016', outfile: 'providers/gnulahd.js', external: ['cheerio-without-node-native', 'react-native-cheerio', 'cheerio', 'crypto-js', 'axios'] }).catch(() => { process.exitCode = 1; });
