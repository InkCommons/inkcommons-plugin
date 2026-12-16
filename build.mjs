import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
await build({ entryPoints:['src/index.ts'], bundle:true, external:['@inkcommons/core', '@inkcommons/core/editor'], format:'esm', platform:'browser', target:'es2022', outfile:'dist/index.js', logLevel:'info' });
execFileSync('npx',['tsc','--project','tsconfig.json'],{stdio:'inherit'});
await build({entryPoints:['src/typing.ts'],bundle:true,format:'esm',platform:'browser',target:'es2022',loader:{'.wasm':'binary'},outfile:'dist/typing.js',logLevel:'info'});
