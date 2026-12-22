'use strict';
// Exact V4.0 E adjusted ranking, but retain 30 eligible names and count all.
const {atrAt}=require('../v44-regime-review/engine.cjs');const finite=Number.isFinite;
function rebase(bar,f){return [bar[0],bar[1]*f,bar[2]*f,bar[3]*f,bar[4]*f,bar[5],bar[6]]}
function scan(db,act){
 const history=new Map();
 return db.quotes.map((q,i)=>{
  for(const [id,e] of act.byDate.get(db.dates[i])||[]){
   if(history.has(id))history.set(id,history.get(id).map(b=>rebase(b,e.factor)));
  }
  let total=0,above=0;const picks=[];
  for(const [id,b] of q){
   let a=history.get(id),p=b[4];
   if(!a||a.at(-1)[0]!==i-1||Math.abs(p/a.at(-1)[4]-1)>.2){a=[];history.set(id,a)}
   a.push([...b,b[4]*b[5]]);if(a.length>121)a.shift();if(a.length<121)continue;
   let mean=0,turn=0,mom=0,sum=0,sq=0;
   for(let j=61;j<=120;j++){
    const bar=a[j];mean+=bar[4]/60;mom+=Math.log(bar[4]/bar[1]);if(j>100){turn+=bar[6]/20;const r=bar[4]/a[j-1][4]-1;sum+=r;sq+=r*r}
   }
   total++;if(p>mean)above++;
   if(p<10||p<=mean||turn<3e7||p<=a[0][4]||mom<=0)continue;
   const vol=Math.sqrt(Math.max(0,sq/20-(sum/20)**2));
   const atr=atrAt(db,act,i,id);
   if(!finite(atr))continue;
   picks.push({id,p,mom:Math.expm1(mom),turn,vol,weight:Math.min(.05,.0015/Math.max(vol,.001)),atr});
  }
  const breadth=total?above/total:0,scale=breadth<.35?0:breadth<.5?.5:1;
  picks.sort((a,b)=>b.mom-a.mom||a.id.localeCompare(b.id));
  return {total,breadth,scale,eligible:picks.length,picks:picks.slice(0,30)};
 });
}

module.exports={scan};
