"""Private Telegram delivery for a frozen 20-session paper experiment."""
import datetime as dt
import json, math, os, subprocess, sys, tempfile
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.error import HTTPError
from zoneinfo import ZoneInfo

HERE=Path(__file__).resolve().parent
CFG=json.loads((HERE/'cohort.json').read_text())
BASE=CFG['baseline']; CAP=CFG['capital']; PER=CFG['perStock']
STATE_BRANCH='research/telegram-performance20-results'
SOURCES={'twse','tpex','twse_reduction','twse_par','tpex_reduction','tpex_par'}
IDS={x['id'] for g in CFG['groups'].values() for x in g}
def read(p): return json.loads(Path(p).read_text())
def write(p,x): Path(p).write_text(json.dumps(x,ensure_ascii=False,indent=2)+'\n')
def key(r): return r[2]+':'+r[0]
def bars(rows):
    out={}
    for r in rows:
        if not isinstance(r,list) or len(r)!=8: continue
        k=key(r)
        if k not in IDS: continue
        if k in out or not all(isinstance(x,(int,float)) and math.isfinite(x) and x>0 for x in r[3:]) or not r[5]<=min(r[3],r[6])<=max(r[3],r[6])<=r[4]:
            raise ValueError('持股 OHLCV 格式不完整：'+k)
        out[k]=r
    if set(out)!=IDS: raise ValueError('持股行情缺少：'+','.join(sorted(IDS-set(out))))
    return out
def valid_action_archive(a,day):
    st=a.get('status',{})
    return a.get('complete') is True and a.get('start','')<=BASE and a.get('end','')>=day and set(st)==SOURCES and all(v.get('state')=='ok' for v in st.values())
def action_terms(a,terms,day):
    events={}
    for r in a.get('rows',[]):
        if not BASE<r['date']<=day or r['id'] not in IDS: continue
        k=r['date']+'|'+r['id']; t=terms.get(k)
        if k in events or not t or not t.get('source','').startswith('https://') or not isinstance(t.get('ratio'),(int,float)) or t['ratio']<=0 or not isinstance(t.get('cash'),(int,float)) or t['cash']<0:
            raise ValueError('固定股公司行動待核對：'+k)
        events[k]=t
    return events
def scan_rank(history,day):
    # V3.7 original scanner's most recent 121 consecutive sessions; no future bars.
    dates=sorted(d for d in history if d<=day)[-121:]
    if len(dates)!=121: raise ValueError('動能換股日歷史不足')
    book={}
    for i,d in enumerate(dates):
        for r in history[d]:
            if not isinstance(r,list) or len(r)!=8: continue
            if not isinstance(r[0],str) or len(r[0])!=4 or not r[0].isdigit() or r[2] not in ('上市','上櫃'): continue
            if not all(isinstance(x,(int,float)) and math.isfinite(x) and x>0 for x in r[3:]): continue
            k=key(r); p=r[6]; a=book.get(k,[])
            if not a or a[-1][0]!=i-1 or abs(p/a[-1][1][6]-1)>.2: a=[]
            a.append((i,r)); book[k]=a
    picks=[]
    for k,a in book.items():
        if len(a)!=121 or a[-1][0]!=120: continue
        r=[x[1] for x in a]; p=r[-1][6]
        mean=sum(x[6]/60 for x in r[-60:]); turn=sum(x[6]*x[7]/20 for x in r[-20:])
        mom=sum(math.log(x[6]/x[3]) for x in r[-60:])
        if p>=10 and p>mean and turn>=3e7 and p>r[0][6] and mom>0: picks.append((math.expm1(mom),k))
    return {k for _,k in sorted(picks,key=lambda x:(-x[0],x[1]))[:10]}
def simulate(quotes,events,ranks):
    """Always replay from immutable basis. Price-only if caller has not verified action coverage."""
    positions={g:[dict(x,qty=PER/x['price'],mark=x['price'],cash=0.,exit=None,pending=None) for x in rows] for g,rows in CFG['groups'].items()}
    ref={g:[dict(x,qty=PER/x['price'],mark=x['price'],cash=0.) for x in rows] for g,rows in CFG['groups'].items()}
    prev={g:CAP for g in positions}; peak=prev.copy(); refprev=prev.copy(); mdd={g:0. for g in positions}; out=[]
    for n,(day,qs) in enumerate(sorted(quotes.items()),1):
        daily={}
        for g,ps in positions.items():
            sells=[]; new=[]; blocked=[]
            for group,is_ref in [(ref[g],True),(ps,False)]:
                for p in group:
                    if not is_ref and p['exit']: continue
                    r=qs[p['id']]; act=events.get(day+'|'+p['id'])
                    if act:
                        p['cash']+=p['qty']*act['cash'];p['qty']*=act['ratio']
                        for k in ('mark','stop','target'):
                            p[k]=max(.01,(p[k]-act['cash'])/act['ratio'])
                    if abs(r[6]/p['mark']-1)>.2: raise ValueError('價格跳躍需先核對公司行動：'+day+' '+p['id'])
                    if not is_ref and g=='V3.7' and n==16 and p['id'] not in ranks[day]:
                        p['pending']=p['pending'] or ('原動能15日換股退出',day+' 開盤前')
                    # Both original models defer close signals to next session open. Original
                    # .905 guard prevents claiming liquidity at a severe limit-down opening.
                    if not is_ref and p['pending']:
                        if r[3]/p['mark']>.905:
                            reason,signal=p['pending'];p['cash']+=p['qty']*r[3];p['qty']=0
                            p['exit']={'id':p['id'],'name':p['name'],'signalDate':signal,'reason':reason,'date':day,'price':r[3],'pnl':p['cash']-PER}
                            sells.append(p['exit']); continue
                        else: blocked.append(p['id'])
                    p['mark']=r[6]
                    if not is_ref and not p['pending']:
                        reason='停損' if p['mark']<=p['stop'] else '停利' if p['mark']>=p['target'] else '原波段15日到期' if g=='V3.8' and n>=15 else None
                        if reason: p['pending']=(reason,day);new.append({'id':p['id'],'name':p['name'],'reason':reason,'close':r[6],'stop':p['stop'],'target':p['target']})
            val=sum(p['cash']+p['qty']*p['mark'] for p in ps)
            # Original portfolio drawdown cooldown becomes liquidation (no new buying).
            peak[g]=max(peak[g],val)
            if val/peak[g]<=.90:
                for p in ps:
                    if not p['exit'] and not p['pending']:
                        p['pending']=('組合回撤10%風控',day);new.append({'id':p['id'],'name':p['name'],'reason':'組合回撤10%風控','close':p['mark']})
            mdd[g]=min(mdd[g],val/peak[g]-1)
            fixed=sum(p['cash']+p['qty']*p['mark'] for p in ref[g])
            details=[{'id':p['id'],'name':p['name'],'pnl':p['cash']+p['qty']*p['mark']-PER,'mark':p['mark'],'status':'已平倉' if p['exit'] else '待平倉' if p['pending'] else '持有','stop':p['stop'],'target':p['target'],'exit':p['exit']} for p in ps]
            daily[g]={'equity':val,'daily':val-prev[g],'pnl':val-CAP,'fixed':fixed-CAP,'fixedDaily':fixed-refprev[g],'realized':sum(p['cash']-PER for p in ps if p['exit']),'unrealized':sum(p['cash']+p['qty']*p['mark']-PER for p in ps if not p['exit']),'cash':sum(p['cash'] for p in ps if p['exit']), 'open':sum(not p['exit'] for p in ps),'dd':mdd[g],'sold':sells,'signals':new,'blocked':blocked,'details':details}
            prev[g]=val;refprev[g]=fixed
        out.append({'date':day,'n':n,'groups':daily})
    return out
def money(x): return f'{x:+,.0f}元'
def render(row,verified):
    n=row['n']; lines=[f'台股 AI｜20日紙上驗收 第{n}/20日',row['date']+' 盤後｜每組100萬元｜未下單',
      '權息核對完整' if verified else '⚠ 權息來源尚未完整：以下純價格暫算，非正式驗收；待核對可能更正。']
    for g,r in row['groups'].items():
        lines += ['',g+f' 模擬停利停損｜留倉 {r["open"]}/10',
          f'今日 {money(r["daily"])} ({r["daily"]/CAP:+.2%})｜累計 {money(r["pnl"])} ({r["pnl"]/CAP:+.2%})',
          f'已平倉損益 {money(r["realized"])}｜未平倉損益 {money(r["unrealized"])}',
          f'平倉現金 {r["cash"]:,.0f}元｜固定持股對照 {money(r["fixed"])} ({r["fixed"]/CAP:+.2%})',
          f'最大回撤 {r["dd"]:.2%}｜獲利股 {sum(x["pnl"]>0 for x in r["details"])}/10']
        for x in r['sold']: lines.append(f'平倉 {x["id"]} {x["name"]} {x["reason"]} 開盤 {x["price"]:.2f}｜{money(x["pnl"])}')
        for x in r['signals']: lines.append(f'賣訊 {x["id"]} {x["name"]} {x["reason"]}（次日開盤模擬）')
        if r['blocked']: lines.append('跌停風險待成交：'+','.join(r['blocked']))
        if n in (10,20):
            lines.extend(f'{x["id"]} {x["name"]} {x["status"]} {money(x["pnl"])}' for x in r['details'])
    g=row['groups']; lines.append(f'\nV3.8−V3.7 累計差 {money(g["V3.8"]["pnl"]-g["V3.7"]["pnl"])}')
    lines.append('來源：TWSE/TPEx 盤後歷史行情；分數股、未計交易成本，不是實單。')
    return '\n'.join(lines)
def commit(state_dir):
    root=state_dir.parent.parent
    subprocess.run(['git','-C',str(root),'add','--','research/telegram-performance20-results'],check=True)
    if subprocess.run(['git','-C',str(root),'diff','--cached','--quiet']).returncode:
        subprocess.run(['git','-C',str(root),'commit','-m','Update paper performance and private delivery receipt'],check=True,stdout=subprocess.DEVNULL)
        subprocess.run(['git','-C',str(root),'push','origin','HEAD:refs/heads/'+STATE_BRANCH],check=True,stdout=subprocess.DEVNULL)
def deliver(state_dir,state,msg,k):
    if k in state['receipts']: return
    token=os.environ.get('TELEGRAM_BOT_TOKEN','');chat=os.environ.get('TELEGRAM_CHAT_ID','')
    if not token or not chat: raise ValueError('Telegram secrets missing')
    if not chat.lstrip('-').isdigit() or not token.split(':')[0].isdigit(): raise ValueError('Telegram secret format invalid')
    if len(msg)>4000: raise ValueError('報告長度超限')
    # Reserve irreversibly before sending. On ambiguous timeout, never auto-duplicate.
    state['receipts'][k]='reserved'
    write(state_dir/'state.json',state);commit(state_dir)
    body=json.dumps({'chat_id':chat,'text':msg,'disable_web_page_preview':True}).encode()
    try:
        req=Request('https://api.telegram.org/bot'+token+'/sendMessage',data=body,headers={'Content-Type':'application/json'})
        with urlopen(req,timeout=30) as res: result=json.load(res)
        if result.get('ok') is not True: raise ValueError('Telegram rejected')
    except HTTPError as e:
        if 400<=e.code<500:
            del state['receipts'][k];write(state_dir/'state.json',state);commit(state_dir)
        raise ValueError('Telegram HTTP delivery failed; inspect receipt') from None
    except Exception:
        raise ValueError('Telegram delivery unconfirmed; receipt reserved, no automatic duplicate') from None
    state['receipts'][k]='sent';write(state_dir/'state.json',state);commit(state_dir)
    print('Telegram accepted report '+k,flush=True)
def main(current,state_dir):
    state_dir.mkdir(parents=True,exist_ok=True); sf=state_dir/'state.json'
    state=read(sf) if sf.exists() else {'receipts':{},'quotes':{},'ranks':{},'reports':{},'verifiedThrough':None}
    if state.get('finished'): print('20 verified sessions complete');return
    now=dt.datetime.now(ZoneInfo('Asia/Taipei'))
    end=(now.date()-dt.timedelta(days=now.hour<18)).isoformat()
    raw=read(current/'data/v03/history.json')
    if raw.get('complete') is not True: print('Waiting: official daily history not complete');return
    history=raw.get('days',{})
    archive={}
    for file in sorted((current/'data/v12/quotes').glob('*.json')):
        if file.stem>='2026-06': archive.update(read(file))
    archive.update(history)
    # Only exact dated rows; nontrading weekdays require official calendar AND original updater closure.
    sys.path.insert(0,str(current/'research/v49-daily'))
    from prepare import load_calendar
    closed=set(raw.get('closed',[])); calendars={}
    quote_map=state['quotes']; d=dt.date.fromisoformat(CFG['start']); error=None
    while d.isoformat()<=end and len(quote_map)<20:
        date=d.isoformat(); d+=dt.timedelta(days=1)
        if date in quote_map:
            if date in history and bars(history[date])!=quote_map[date]: raise ValueError('已記錄行情遭修訂：'+date)
            continue
        if dt.date.fromisoformat(date).weekday()>=5: continue
        if date not in history:
            try:
                year=int(date[:4])
                if year not in calendars: calendars[year]=load_calendar(year)[0]
                if date in closed and date in calendars[year]: continue
            except Exception: pass
            error='等待 '+date+' 兩市場完整盤後資料／休市證明';break
        try:
            q=bars(history[date])
            market_counts={m:sum(1 for r in history[date] if len(r)==8 and r[2]==m) for m in ('上市','上櫃')}
            if min(market_counts.values())<500: raise ValueError('行情市場覆蓋不足')
            # Calculate the exact ranking on day 15 for day 16's open condition.
            if len(quote_map)==15:
                prior=max(quote_map)
                state['ranks'][date]=sorted(scan_rank(archive,prior))
            quote_map[date]=q
        except ValueError as e: error=str(e);break
    if not quote_map: print(error or 'waiting for first session');return
    last=max(quote_map); actions=read(current/'data/v37/actions.json')
    verified=valid_action_archive(actions,last)
    if not verified:
        # Latest independent validated V4.9 official archive may also cover these dates,
        # but cannot infer missing cash/share terms or rely on a partial data source.
        try:
            # Use original six official feeds in isolated temp directory; require known previous
            # events to remain in the returned date range, rather than accepting empty payloads.
            import importlib.util
            spec=importlib.util.spec_from_file_location('actions',current/'update_actions_v37.py')
            mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
            with tempfile.TemporaryDirectory() as tmp:
                mod.OUT=Path(tmp)/'actions.json'; mod.PROGRESS=Path(tmp)/'progress.json'
                write(mod.PROGRESS,{'start':actions.get('start','2025-01-01'),'end':last})
                mod.main();fresh=read(mod.OUT)
            before={ (r['date'],r['id'],r['source'],r['previous'],r['reference']) for r in actions.get('rows',[]) if '2026-11-04'<=r['date']<=BASE }
            after={ (r['date'],r['id'],r['source'],r['previous'],r['reference']) for r in fresh.get('rows',[]) if '2026-11-04'<=r['date']<=BASE }
            if valid_action_archive(fresh,last) and before and before<=after: actions=fresh;verified=True
            else:
                # Retain partial confirmed events so an unknown held action cannot slip through.
                rs={(r['date'],r['id'],r['source']):r for r in actions.get('rows',[])+fresh.get('rows',[])}
                actions={**actions,'rows':list(rs.values())}
        except Exception: print('Official action refresh incomplete')
    terms=read(current/'research/v49-daily/verified-terms.json')
    try:
        events=action_terms(actions,terms,last)
        reports=simulate(quote_map,events,state['ranks'])
    except ValueError as e:
        state['status']={'state':'waiting','date':last,'reason':str(e)}
        write(sf,state);commit(state_dir)
        deliver(state_dir,state,'20日績效｜'+last+'\n暫停試算：'+str(e)+'\n未使用舊報價、未下單。',last+'|waiting')
        return
    state['reports']={r['date']:r for r in reports}
    state['status']={'state':'verified' if verified else 'provisional','date':last,'reason':error}
    if verified: state['verifiedThrough']=last
    write(sf,state);commit(state_dir)
    for r in reports:
        k=r['date']+('|verified' if verified else '|provisional')
        if not verified and r['date']+'|verified' in state['receipts']: continue
        deliver(state_dir,state,render(r,verified),k)
    if error: print(error)
    if verified and len(reports)==20 and all(state['receipts'].get(r['date']+'|verified')=='sent' for r in reports):
        state['finished']=True;write(sf,state);commit(state_dir)
if __name__=='__main__':
    main(Path(sys.argv[1]).resolve(),Path(sys.argv[2]).resolve())
