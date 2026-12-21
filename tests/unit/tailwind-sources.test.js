import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {compile} from '@tailwindcss/node';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..'),src=path.join(root,'src');

test('Tailwind emits the four app layout utilities without scanning tests or recordings',async()=>{
 const css=await readFile(path.join(src,'style.css'),'utf8');
 const compiler=await compile(css,{base:src,onDependency(){}});
 assert.equal(compiler.root,'none');
 assert.deepEqual(compiler.sources,[]);
 const output=compiler.build([]);
 for(const name of ['flex','items-center','justify-between','overflow-y-auto'])assert.match(output,new RegExp(`\\.${name}\\s*\\{`));
 // Valid Tailwind token deliberately present in this test, outside src.
 assert.ok(!output.includes('917px'));
 const html=await readFile(path.join(root,'index.html'),'utf8');
 assert.ok(!/\bclass\s*=/.test(html),'Add any new entry-HTML utility source explicitly');
});
