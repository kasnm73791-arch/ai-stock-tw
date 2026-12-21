'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),{render}=require('./render.cjs'),report=require('./report.json');
test('responsive report embeds exact real rows and client controls work in a minimal DOM',()=>{
 const html=render(report);const json=html.match(/<script id="data" type="application\/json">([\s\S]*?)<\/script>/)[1];assert.equal(JSON.parse(json).rows.length,20);assert.match(html,/width=device-width/);assert.match(html,/@media\(max-width:620px\)/);
 class E{constructor(tag){this.tag=tag;this.children=[];this.dataset={};this.style={};this.textContent='';this.value='';}append(...x){this.children.push(...x)}replaceChildren(...x){this.children=x}setAttribute(k,v){this[k]=v}scrollIntoView(){this.scrolled=true}}
 const elements={};const get=id=>elements[id]??=(new E(id));get('data').textContent=json;get('mode').value='all';get('sort').value='full';
 const script=html.match(/<script>\s*([\s\S]*?)<\/script>/)[1];vm.runInNewContext(script,{document:{getElementById:get,createElement:t=>new E(t)},Intl,URL,Blob,setTimeout});
 assert.equal(get('overview').children.length,20);assert.match(get('detailTitle').textContent,/120日 D/);assert.equal(get('costs').children.length,4);assert.equal(get('rolling').children.length,2);assert.equal(get('stats').children[0].children[0].textContent,'0/20');
 get('mode').value='long60';get('mode').onchange();assert.equal(get('overview').children.length,5);get('sort').value='recent';get('sort').onchange();const tr=get('overview').children[0];assert.match(tr.children[0].children[0].textContent,/E$/);tr.children[0].children[0].onclick();assert.match(get('detailTitle').textContent,/60日 E/);assert.equal(get('detail').scrolled,true);
});
