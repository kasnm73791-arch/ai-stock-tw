// V2.8 independent price/chip proxy and official risk display.
// Historical official snapshots unavailable: proxy is not an official green light.
const priority={green:0,gray:1,blue:1,yellow:2,orange:3,red:4};
const finite=Number.isFinite;
function proxy(item,i,chip){
 const b=item?.bars?.slice(-21),valid=b?.length===21&&b.at(-1)[0]===i&&b.every((q,j)=>q.slice(1,6).every(finite)&&q[4]>0&&q[5]>0&&(!j||q[0]===b[j-1][0]+1&&Math.abs(q[4]/b[j-1][4]-1)<=.20));
 if(!valid)return {level:"gray",why:["21日行情待確認"]};
 const c=b.map(q=>q[4]),p=c.at(-1),ret5=p/c.at(-6)-1,dd=p/Math.max(...c.slice(-10))-1,gap=Math.abs(b.at(-1)[1]/c.at(-2)-1);
 const chipOK=Array.isArray(chip)&&chip.length===5&&chip.every(a=>Array.isArray(a)&&a.length===5&&a.every(v=>[-1,0,1].includes(v)));
 const why=[];let points=0;
 if(ret5<=-.07){points+=2;why.push("近5日跌幅達7%")}
 if(dd<=-.08){points+=2;why.push("近10日高點回落8%")}
 if(gap>=.04){points++;why.push("日開盤跳空達4%")}
 if(chipOK){if(chip.at(-1)[4]===-1){points++;why.push("同日法人偏空")}if(chip.slice(-3).filter(a=>a[4]===-1).length>=2){points++;why.push("近3日法人偏空至少2日")}}
 else why.push("5日法人方向待確認");
 return {level:points>=4?"red":points>=2?"orange":points?"yellow":chipOK?"green":"gray",why};
}
function combine(timing,official,px){
 const o=official?.level||"gray",p=px?.level||"gray",reasons=[...(official?.reasons||[]),...(px?.why||[])];
 let risk=priority[o]>=priority[p]?o:p;
 // Gray official risk is not harmless. Blue is a separate pending-candidate label.
 if(risk==="gray"&&timing.entry&&p==="green"&&o==="gray")risk="blue";
 const timingLabel=timing.entry?"完整通過":timing.known<8?"資料不足":["A","B","C"].includes(timing.tier)?"等待確認":"不符";
 return {risk,officialRisk:o,proxyRisk:p,reasons,timingLabel,eligible:timing.entry&&risk==="green",pending:timing.entry&&risk==="blue"};
}
module.exports={proxy,combine};
