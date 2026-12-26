"""Film the same charge against a regular cohort and a prepared reception.
A fixed cavalry deployment and normal unit commands only. No injected events.
"""
import argparse, base64, json, gzip, math, sys
from pathlib import Path
from array import array
from record_march import run_worker
from record_impact import GAME, RECORD

def drill(folder,stance,game=GAME):
    args={'line':"battle.act(foot,'save')",'wall':"battle.act(foot,'brace')",'free':'','spent':"foot.ammo=0;battle.act(foot,'brace')"}
    task=RECORD.replace("battle.act(foot,'save')","")
    # Match the positions at t=0 to the chosen deployment.
    task=task.replace('const gpu=new Soldiers',args[stance].replace('foot','battle.s.units[1]')+';const gpu=new Soldiers')
    raw=json.loads(run_worker(game,task))
    folder.mkdir(exist_ok=True,parents=True)
    contacts=raw.pop('contacts');reach=raw.pop('pressure')
    (folder/'contacts.json').write_text(json.dumps({'body':contacts,'reach':reach}))
    buf=b''.join(base64.b64decode(b) for b in raw.pop('raw'))
    (folder/'live.bin').write_bytes(buf)
    saved=json.dumps(raw,ensure_ascii=False,separators=(',',':')).encode()
    archive=base64.b64encode(gzip.compress(saved,mtime=0)).decode()
    (folder/'battle.js').write_text(f"globalThis.loadLC('{stance}','{archive}');\n")
    data=array('f');data.frombytes(buf)
    if sys.byteorder!='little':data.byteswap()
    size=raw['tape'][0]['count']*12
    assert len(data)==size*len(raw['tape']) and all(map(math.isfinite,data))
    seen=set()
    stats=[]
    for j,f in enumerate(raw['frames']):
        a=data[size*j:size*(j+1)]
        for i in range(360):
            code=int(a[i*12+9])
            if code>=6:seen.add((i,code))
        # Count each person once, even if a fall later becomes a death.
        total=lambda *k:len({i for i,c in seen if c in k})
        live=lambda i:a[12*i+7]>0
        alive=[i for i in range(17) if live(i)]
        speed=sum(math.hypot(*a[12*i+4:12*i+6]) for i in alive)/max(1,len(alive))
        stats.append(dict(t=round(j*.1,1),speed=round(speed,3),down=sum(a[12*i+9]==6 for i in range(360)),
                          struckFoot=total(6,8),struckHorse=total(7),casualties=[sum(not live(i) for i in ids) for ids in [range(120),range(120,360)]],
                          pressed=sum(live(i) and a[12*i+6]>.085 for i in range(360))))
    (folder/'stats.json').write_text(json.dumps(stats))
    print(stance,len(stats),[stats[i] for i in (68,72,80,100,130) if i<len(stats)],flush=True)
if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--game',type=Path,default=GAME)
    parser.add_argument('--output',type=Path,default=GAME/'tmp/surge')
    parser.add_argument('--cases',nargs='+',default=['line','wall'])
    a=parser.parse_args()
    for stance in a.cases:drill(a.output/stance,stance,a.game)
