(() => {
  'use strict';
  const panel = document.getElementById('marketDiagnosis');
  if (!panel) return;
  const add = (tag, value) => {
    const n = document.createElement(tag);
    n.textContent = value;
    panel.append(n);
    return n;
  };
  const num = n => typeof n === 'number' ? n.toLocaleString('zh-TW',{minimumFractionDigits:2,maximumFractionDigits:2}) : '待確認';
  const taipei = new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'});
  async function render(){
    panel.replaceChildren();
    add('h2','每日盤後大盤牛熊診斷');
    try {
      const res = await fetch('./data/research-web/market.json?t='+Date.now(),{cache:'no-store'});
      if (!res.ok) throw Error('missing');
      const d=await res.json(), x=d.latest;
      const fresh=d.ok===true && x && x.date===taipei.format(new Date());
      if(!fresh) {
        add('p','⚠ '+(d.reason || '非今日已確認行情；顯示最近有效日期。'));
      }
      if(x){
        add('strong',x.date+'｜'+x.state+'｜'+num(x.close)+' 點');
        add('p','當日初判：'+x.raw+'｜漲跌：'+num(x.changePct)+'%');
        add('p','MA20 '+num(x.ma20)+'｜MA60 '+num(x.ma60)+'｜MA240 '+num(x.ma240));
        add('p','距252交易日收盤高點 '+num(x.drawdownPct)+'%'+(x.technicalBear?'｜達技術性熊市跌幅門檻':''));
        add('p',fresh && x.turn ? '🔔 今日確認由空轉多（連續兩日）' : fresh ? '今日無新轉多確認訊號' : '今日轉多提醒尚未確認');
        if(x.lastTurn) add('p','最近確認由空轉多：'+x.lastTurn.date);
      } else {
        add('p','等待證交所完整歷史行情及首輪自動計算，不推測今日訊號。');
      }
      if(d.research && d.research.state){
        const r=d.research;
        add('p','V5.2 上市櫃廣度模型：'+r.state+'（'+r.date+(r.validated&&x&&r.date===x.date?'，獨立模型':'，非本日已確認資料')+'）');
      }
      const a = add('a','證交所加權指數來源');
      a.href='https://www.twse.com.tw/zh/indices/taiex/mi-5min-hist.html'; a.target='_blank'; a.rel='noopener';
      add('p','獨立診斷：252日高點回撤與20/60/240日均線；方向連續兩個交易日才確認。原排名及模擬規則不變。');
    } catch {
      add('p','診斷資料暫未取得，請稍後更新。');
    }
  }
  render();
  document.getElementById('refresh')?.addEventListener('click',render);
})();
