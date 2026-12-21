'use strict';
const fs=require('node:fs');
const groups=['A','B','C','D','E','D50','D300'];
const method='A 沿用 V3.5 入選順序與智慧出場。B 加收盤高於 MA200。C 加短線 5>10>20 日均線，波段另需 20>60，長線另需 60>120>200。D 要求估計市值至少100億及20日平均估計成交額至少3千萬，另列50億、300億敏感度。E 保留 A 風控，滿分100取70分以上，按分排序。V3.5分數占40分，站上200日線、短中長排列各6分、200日線較20日前上升5分、規模最高6分、流動性7分、RS前20%及20日正乖離低於12%各6分、量縮後放量6分。缺項不加分。市值以已過保守可用日期的季報權益總額（千元）÷每股淨值×收盤價估算，含非控制權益及股本變動誤差。成交額用收盤價×股數估算。';
const finite=Number.isFinite;
function features(item,f,date){
 const a=item.maBars,p=a.at(-1)?.[4],last=a.at(-1)?.[0];
 let valid=0;
 for(let j=a.length-1;j>=0;j--){
  const b=a[j];if(b[0]!==last-valid||!(b[4]>0&&b[5]>0)||(valid&&Math.abs(a[j+1][4]/b[4]-1)>.20))break;valid++;
 }
 const mean=(n,skip=0,fn=b=>b[4])=>valid<n+skip?null:a.slice(-n-skip,skip?-skip:undefined).reduce((t,b)=>t+fn(b),0)/n;
 const ma=Object.fromEntries([5,10,20,60,120,200].map(n=>[n,mean(n)]));
 const old=mean(200,20),turn=mean(20,0,b=>b[4]*b[5]),vol=(n,skip)=>mean(n,skip,b=>b[5]);
 const cap=f?.quarterAvailable<date&&f?.quarter<date&&finite(f.equity)&&f.equity>0&&finite(f.bvps)&&f.bvps>0?f.equity*1000/f.bvps*p/1e8:null;
 return {ma,cap,period:cap===null?null:f.quarter,turn,above:valid>=200?p>ma[200]:null,rising:valid>=220?ma[200]>old:null,
 short:valid>=20?ma[5]>ma[10]&&ma[10]>ma[20]:null,mid:valid>=60?ma[20]>ma[60]:null,long:valid>=200?ma[60]>ma[120]&&ma[120]>ma[200]:null,
 bias:valid>=20?p/ma[20]-1:null,volume:valid>=21?vol(5,1)<vol(15,6)&&vol(1,0)>=1.2*vol(20,1):null};
}
function grade(x,z,m){
 const level=x.cap>=300?6:x.cap>=100?4:x.cap>=50?2:0,liquid=x.turn>=3e7;
 const score=Math.round(10*(.4*z.score+6*[x.above,x.short,x.mid,x.long,z.rsScore>=80,finite(x.bias)&&x.bias>=0&&x.bias<.12,x.volume].filter(Boolean).length+(x.rising?5:0)+level+(liquid?7:0)))/10;
 return {score,pass:{A:true,B:x.above===true,C:!!(x.short&&(m==='short'||x.mid)&&(m==='short'||m==='swing'||x.long)),D:liquid&&x.cap>=100,D50:liquid&&x.cap>=50,D300:liquid&&x.cap>=300,E:score>=70}};
}
function split(pool,m,get){
 const out=Object.fromEntries(groups.map(k=>[k,[]]));
 for(const row of pool){const x=get(row.id),z=grade(x,row.v35,m);
  for(const k of groups)if(z.pass[k])out[k].push(k==='E'?{...row,score36:z.score}:row);
 }
 out.E.sort((a,b)=>b.score36-a.score36||b.v35.score-a.v35.score||a.id.localeCompare(b.id));return out;
}
function save(name,data){
 fs.mkdirSync('data/v36',{recursive:true});const p='data/v36/'+name+'.json';
 fs.writeFileSync(p+'.tmp',JSON.stringify({engineVersion:36,method,...data})+'\n');fs.renameSync(p+'.tmp',p);
}
function live(rows,modes,book,snap,date,complete){
 const out=[],counts={};
 for(const m of modes){
  const eligible=rows.filter(r=>r.modes[m].selected).map(r=>({...r,v35:r.modes[m]})).sort((a,b)=>b.v35.score-a.v35.score||b.v35.rsScore-a.v35.rsScore||a.id.localeCompare(b.id));
  const info=new Map(eligible.map(r=>[r.id,features(book.get(r.id),snap[r.id],date)]));
  const sets=split(eligible,m,id=>info.get(id));counts[m]=Object.fromEntries(groups.map(k=>[k,sets[k].length]));
  for(const r of eligible){const x=info.get(r.id);out.push({id:r.id,name:r.name,p:r.p,mode:m,...x,...grade(x,r.v35,m),rs:r.v35.rsScore,base:r.v35.score,exit:r.v35.exitAction})}
 }
 save('live',{date,complete,counts,rows:out});
}
module.exports={features,grade,split,groups,save,live};
