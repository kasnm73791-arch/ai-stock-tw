"""Publish read-only changes in the existing end-of-day rankings."""
import datetime as dt
import json, math, os, re, subprocess, sys
from pathlib import Path
from urllib import request, error
from zoneinfo import ZoneInfo

SOURCES = {'V3.7': ('data/v37m/live.json',37), 'V3.8': ('data/v38/live.json',38), 'V4.0': ('data/v40/live.json',40)}
BRANCH = 'research/telegram-rank-changes-results'
LABELS = {'V3.7':'V3.7 動能', 'V3.8':'V3.8 波段（15日）', 'V4.0':'V4.0 動能'}
def read(path): return json.loads(Path(path).read_text())
def snapshot(loader, day):
    out = {}
    for key,(path,ver) in SOURCES.items():
        d = loader(path)
        if d.get('engineVersion') != ver or d.get('date') != day or d.get('complete') is not True or not isinstance(d.get('total'),int) or d['total'] <= 0:
            raise ValueError('榜單日期或完整性未通過: '+key)
        rows = d['lists']['swing'] if ver == 38 else d['picks']
        if not isinstance(rows,list) or len(rows)>10: raise ValueError('榜單格式不符')
        seen=set(); clean=[]
        for r in rows:
            k=r['id']; name=r['name']; p=r['p']
            if not re.fullmatch(r'(上市|上櫃):[0-9A-Za-z]{4,6}',k) or k in seen or not isinstance(name,str) or not name.strip() or not isinstance(p,(float,int)) or not math.isfinite(p) or p<=0:
                raise ValueError('榜單個股資料不完整')
            seen.add(k); clean.append({'id':k,'name':name,'p':p})
        out[key]=clean
    return out
def previous(root, day):
    cmd=['git','-C',str(root),'log','--first-parent','-n','35','--format=%H','--',*[p for p,v in SOURCES.values()]]
    commits=subprocess.check_output(cmd,text=True).splitlines()
    for sha in commits:
        def loader(p): return json.loads(subprocess.check_output(['git','-C',str(root),'show',sha+':'+p],stderr=subprocess.DEVNULL))
        try: return snapshot(loader,day)
        except (ValueError,KeyError,TypeError,subprocess.CalledProcessError): pass
    return None
def compare(old,new):
    a={r['id']:(i,r) for i,r in enumerate(old,1)}
    b={r['id']:(i,r) for i,r in enumerate(new,1)}
    return ([(i,r) for i,r in b.values() if r['id'] not in a],
            [(i,r) for i,r in a.values() if r['id'] not in b],
            [(a[k][0],i,r) for k,(i,r) in b.items() if k in a])
def stock(r): return r['id'].replace(':',' ')+ ' '+r['name']
def fmt(day,prev,old,new):
    lines=['📊 每日盤後前十榜單異動',day+' 對比 '+prev]
    for k in SOURCES:
        lines+=['',LABELS[k]]
        if old is None:
            lines+=['前一開盤日榜單缺失，無法確認新進／移出；以下為本日基準：']
            lines += [f'{i}. {stock(r)} | {r["p"]:g}元' for i,r in enumerate(new[k],1)]
            if not new[k]: lines+=['無入榜股票']
            continue
        added,removed,retained=compare(old[k],new[k])
        lines += [f'🆕 新進榜 {len(added)} 檔']
        lines += [f'#{i} {stock(r)} | {r["p"]:g}元' for i,r in added] or ['無']
        lines += [f'↘️ 移出榜 {len(removed)} 檔']
        lines += [f'原#{i} {stock(r)}' for i,r in removed] or ['無']
        lines += [f'留榜 {len(retained)} 檔｜名次異動 {sum(a!=b for a,b,r in retained)} 檔']
        lines += [f'{stock(r)} #{a}→#{b}' for a,b,r in retained if a!=b]
    lines += ['', '依原榜單順序；盤後資訊，非即時行情。入／出榜不等於買賣訊號，不下單。']
    return '\n'.join(lines)
def save(state_path, state):
    state_path.write_text(json.dumps(state,ensure_ascii=False,indent=2)+'\n')
    repo=state_path.parent.parent.parent
    subprocess.run(['git','-C',str(repo),'add',str(state_path.resolve())],check=True)
    label = 'Record Top 10 follow-up ' if state_path.name == 'watch20.json' else 'Record daily ranking notification '
    subprocess.run(['git','-C',str(repo),'commit','-m',label+state['date']],check=True)
    subprocess.run(['git','-C',str(repo),'push','origin','HEAD:refs/heads/'+BRANCH],check=True)
def send(msg):
    token=os.environ.get('TELEGRAM_BOT_TOKEN','')
    chat=os.environ.get('TELEGRAM_CHAT_ID','')
    if not token or not chat: return 'rejected'
    req=request.Request('https://api.telegram.org/bot'+token+'/sendMessage',data=json.dumps({'chat_id':chat,'text':msg},ensure_ascii=False).encode(),headers={'Content-Type':'application/json'},method='POST')
    try:
        with request.urlopen(req,timeout=25) as rsp:
            return 'sent' if json.load(rsp).get('ok') is True else 'uncertain'
    except error.HTTPError as e:
        return 'rejected' if 400<=e.code<500 else 'uncertain'
    except Exception: return 'uncertain'
def main(root,state_path):
    hist=read(root/'data/v03/history.json')
    if hist.get('complete') is not True: print('Waiting for complete history');return
    now=dt.datetime.now(ZoneInfo('Asia/Taipei'))
    days=sorted(d for d in hist['days'] if d<=now.date().isoformat() and len(d)==10)
    if len(days)<2: raise ValueError('Trading dates unavailable')
    state=read(state_path)
    # Only on verified exchange sessions; before close never label a snapshot today.
    if days[-1]==now.date().isoformat() and now.hour<14: print('Waiting for close'); return
    date=days[-1]
    if date<=state['date']: print('No new completed trading session');return
    try: new=snapshot(lambda p:read(root/p),date)
    except (ValueError,KeyError,TypeError): print('Waiting for synchronized complete rankings');return
    prev=days[-2]
    old=state['snapshot'] if state['date']==prev else previous(root,prev)
    msg=fmt(date,prev,old,new)
    if len(msg.encode('utf-16-le'))//2>4096: raise ValueError('Telegram message exceeds limit')
    if not os.environ.get('TELEGRAM_BOT_TOKEN') or not os.environ.get('TELEGRAM_CHAT_ID'): raise ValueError('Telegram secrets missing')
    prior=json.loads(json.dumps(state))
    state['date']=date;state['snapshot']=new
    state['receipts'][date]={'status':'reserved','comparisonDate':prev,'previousAvailable':old is not None}
    save(state_path,state)
    outcome=send(msg)
    if outcome=='rejected':
        save(state_path,prior)
        raise RuntimeError('Telegram request rejected; can retry')
    state['receipts'][date]['status']=outcome
    save(state_path,state)
    if outcome!='sent': raise RuntimeError('Delivery uncertain; reservation prevents duplicates')
    print('Telegram accepted ranking changes for '+date)
def run_all(root, state_path):
    # Independent checkpoints. A missing V3.8 list or an already-sent daily
    # comparison must not suppress fresh follow-up signals, and vice versa.
    try:
        main(root, state_path)
    finally:
        import watch20
        watch20.main(root, state_path, save, send)


if __name__ == '__main__':
    run_all(Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve())
