import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/** Writes dist/sw.js with an exact, content-hashed list of what offline play needs. */
function offline(): Plugin {
  return { name: 'dume-offline', apply: 'build', closeBundle() {
    const out = 'dist', walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
    // The texture transcoder is built from our own origin; players only need it cached if an asset is actually compressed that way.
    const ktx = walk(out).some((f) => f.endsWith('.glb') && readFileSync(f).includes('KHR_texture_basisu')), skip = (u: string) => u.endsWith('.map') || u.endsWith('.woff') || (!ktx && /basis_transcoder|KTX2Loader/.test(u));
    const files = walk(out).map((f) => ({ url: '/' + relative(out, f).replaceAll('\\', '/'), f })).filter((x) => !/^\/(sw\.js|\.htaccess|third-party-notices\.txt|og\.jpg)$/.test(x.url) && !skip(x.url));
    const extra = files.filter((x) => /voice-|music/.test(x.url)), core = files.filter((x) => !extra.includes(x)), hash = createHash('sha256'); for (const x of files) hash.update(x.url).update(readFileSync(x.f)); const src = readFileSync('src/app/sw.js', 'utf8'); hash.update(src);
    writeFileSync(join(out, 'sw.js'), src.replace('__VERSION__', hash.digest('hex').slice(0, 12)).replace('__CORE__', JSON.stringify(core.map((x) => (x.url === '/index.html' ? '/' : x.url)))).replace('__EXTRA__', JSON.stringify(extra.map((x) => x.url))));
  } };
}
/** The texture transcoder glues its calls together by compiling strings, which our security policy forbids. This swaps in the same glue as a closure. */
function noEval(): Plugin {
  const lib = 'node_modules/three/examples/jsm/libs/basis/basis_transcoder.js', out = resolve('node_modules/.dume/basis_transcoder.js');
  return { name: 'dume-no-eval', apply: 'build', enforce: 'pre', buildStart() {
    const from = "let[args,invokerFnBody]=createJsInvoker(argTypes,isClassMethodFunc,returns,isAsync);args.push(invokerFnBody);var invokerFn=newFunc(Function,args)(...closureArgs);";
    const to = "var n=argCount-2,invokerFn=function(...a){if(a.length!==n)throwBindingError(`function ${humanName} called with ${a.length} arguments, expected ${n}`);var dtors=needsDestructorStack?[]:null,w=[cppTargetFunc],self;if(isClassMethodFunc){self=argTypes[1].toWireType(dtors,this);w.push(self)}var x=a.map((v,i)=>{var y=argTypes[i+2].toWireType(dtors,v);w.push(y);return y});var rv=cppInvokerFunc(...w);if(needsDestructorStack)runDestructors(dtors);else{if(isClassMethodFunc&&argTypes[1].destructorFunction!==null)argTypes[1].destructorFunction(self);x.forEach((y,i)=>{var d=argTypes[i+2].destructorFunction;if(d!==null)d(y)})}if(returns)return argTypes[0].fromWireType(rv)};";
    // The second place: calls from the module back into JavaScript.
    const start = 'var functionBody=`return function (obj, func, destructorsRef, args) {', end = 'var invokerFunction=newFunc(Function,params)(...args);';
    const call = "var invokerFunction=(obj,func,destructorsRef,args)=>{var at=0,list=kind===0?[obj]:[];for(var t of types){list.push(t.readValueFromPointer(args+at));at+=t.argPackAdvance}var rv=kind===1?new func(...list):func.call(...list);if(!retType.isVoid)return emval_returnValue(retType,destructorsRef,rv)};";
    const src = readFileSync(lib, 'utf8'), i = src.indexOf(start), j = src.indexOf(end); if (src.split(from).length !== 2 || i < 0 || j < i) this.error('basis_transcoder.js has changed, check the no-eval patch');
    mkdirSync('node_modules/.dume', { recursive: true }); writeFileSync(out, (src.slice(0, i) + call + src.slice(j + end.length)).replace(from, () => to));
  }, transform(code, id) { if (!/KTX2Loader\.js/.test(id)) return; const a = "'../libs/basis/basis_transcoder.js'"; if (!code.includes(a)) this.error('KTX2Loader.js has changed, check the no-eval patch'); return { code: code.replace(a, `'${relative(resolve('node_modules/three/examples/jsm/loaders'), out).replaceAll('\\', '/')}'`), map: null }; } };
}
/** The physics engine arrives as four megabytes of base64 inside a script. Ship the real file instead: smaller to send, nothing to decode, compiled while it downloads. */
function realWasm(): Plugin {
  return { name: 'dume-real-wasm', apply: 'build', enforce: 'pre', transform(code, id) {
    if (!/rapier3d-compat[\\/]dist[\\/]rapier\.mjs/.test(id)) return; const m = /\w+\.toByteArray\("([A-Za-z0-9+/=]{100000,})"\)\.buffer/.exec(code); if (!m) this.error('rapier.mjs has changed, check the wasm patch');
    const ref = this.emitFile({ type: 'asset', name: 'rapier.wasm', source: Buffer.from(m[1]!, 'base64') }); return { code: `${code.slice(0, m.index)}fetch(import.meta.ROLLUP_FILE_URL_${ref})${code.slice(m.index + m[0].length)}`, map: null };
  } };
}
export default defineConfig({ plugins: [offline(), noEval(), realWasm()], build: { target: 'es2022', chunkSizeWarningLimit: 6000, assetsInlineLimit: 0 }, server: { host: '127.0.0.1' }, preview: { host: '127.0.0.1' }, test: { testTimeout: 60000 } } as Parameters<typeof defineConfig>[0]);
