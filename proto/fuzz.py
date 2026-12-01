# Random use of the built page (proto/preview.mjs) with an independent check of what it shows. Usage: fuzz.py page.html [seeds] [browser]
import sys, random, re, math
from urllib.parse import parse_qs
from playwright.sync_api import sync_playwright
page_, seeds, br = 'file://'+sys.argv[1], int(sys.argv[2]) if len(sys.argv)>2 else 20, sys.argv[3] if len(sys.argv)>3 else 'chromium'
def ko(n):
    m=1
    while m<n: m*=2
    out=[n-m//2]; m//=4
    while m>=1: out.append(m); m//=2
    return out
def mins_of(name, n, t, m, k):
    sl=lambda sh: sum(math.ceil(x/t) for x in sh)*m*k
    if name=='Knockout': return sl(ko(n))
    if name=='Round robin': return sl([n//2]*(n if n%2 else n-1))
    q=re.match(r'Swiss, (\d+)',name)
    if q: return sl([n//2]*int(q[1]))
    if name.startswith('Groups'):
        G=max(1,math.floor(n/4+.5)); sz=[n//G+(i<n%G) for i in range(G)]
        R=max(s if s%2 else s-1 for s in sz)
        return sl([sum(s//2 for s in sz if r<(s if s%2 else s-1)) for r in range(R)]+ko(sum(min(2,s) for s in sz)))
    return None
def to_min(t):
    q=re.match(r'(?:(\d+) h ?)?(?:(\d+) min)?',t); return int(q[1] or 0)*60+int(q[2] or 0)
bad=0; checks=0
def seeds_bracket(n):
    o=[1]
    while len(o)<n: o=[y for x in o for y in (x,len(o)*2+1-x)]
    return [x if x<=n else None for x in o]
with sync_playwright() as p:
    b=getattr(p,br).launch()
    for seed in range(seeds):
        R=random.Random(seed); g=b.new_page(viewport=dict(width=R.choice([320,390,820,1280]),height=900)); errs=[]
        g.on('pageerror',lambda e:errs.append(str(e))); g.goto(page_); log=[]
        def fail(x):
            global bad; bad+=1; print('FAIL seed',seed,x,'| after',log[-4:])
        for step in range(8):
            for _ in range(R.choice([1,1,2,3])):
                a=R.choice(['n','tables','hours','mins','bestof','draw','seeding','p','sheet','lane','close','key','more','sched','hat'])
                v=None
                if a in('n','tables','hours','mins'):
                    v=R.choice({'n':['3','5','7','11','16','24','','64','2','99'],'tables':['','1','3','8','0'],'hours':['','1','2.5','3','8','0','1000'],'mins':['5','20','45','','7.5']}[a])
                    if g.is_enabled('#'+a): g.fill('#'+a,v); R.random()<.5 and g.evaluate("document.activeElement.blur()")
                elif a in('bestof','draw','seeding'): v=R.choice({'bestof':'1 3 5','draw':'0 0.1 0.33','seeding':'none rough exact'}[a].split()); g.select_option('#'+a,v)
                elif a=='p':
                    if g.is_enabled('#p'): v=str(R.randint(55,99)); g.evaluate("v=>{const e=document.querySelector('#p');e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}))}",v)
                elif a=='sheet':
                    k=R.choice([0,2,3,9,13,20,70]); rated=R.random()<.4
                    v='\n'.join(f'<b>N{i}</b>'+(f' {2000-13*i}' if rated else '') for i in range(k)); g.fill('#sheet',v); v=(k,rated)
                elif a=='lane': L=g.locator('.lane'); v=R.randrange(L.count()); L.nth(v).click(position=dict(x=R.uniform(6,200),y=R.uniform(6,70)))
                elif a=='close':
                    q=g.locator('#close span'); q.scroll_into_view_if_needed(); bb=q.bounding_box(); rr=g.locator('.rail').bounding_box(); v=R.uniform(0,1.1)
                    g.mouse.move(bb['x']+bb['width']/2,bb['y']+bb['height']/2); g.mouse.down(); g.mouse.move(rr['x']+rr['width']*v/2,bb['y']+30); g.mouse.move(rr['x']+rr['width']*v,bb['y']+40); g.mouse.up()
                elif a=='key': v=R.choice(['ArrowLeft','ArrowRight','Home','End','PageUp']); g.focus('#close'); g.keyboard.press(v)
                elif a=='more': g.click('#more')
                elif a=='sched': v=R.choice('rr ko sw de gr'.split()); g.select_option('#sched-kind',v)
                elif a=='hat' and g.is_visible('#hat'): g.click('#hat')
                log.append((a,v))
            g.wait_for_timeout(700)
            try: g.wait_for_function("!/Playing/.test(document.querySelector('#takeaway').textContent)&&[...document.querySelectorAll('.rosette')].every(x=>x.textContent)",timeout=90000)
            except Exception: fail('never settled'); break
            g.wait_for_timeout(350)
            S=g.evaluate("""()=>({hash:location.hash,n:document.querySelector('#n').value,take:document.querySelector('#takeaway').textContent,over:document.documentElement.scrollWidth-innerWidth,
              lanes:[...document.querySelectorAll('.lane')].map(l=>({name:l.querySelector('strong').textContent,time:l.querySelector('.ltime').textContent,nofit:l.classList.contains('nofit'),pick:l.classList.contains('pick'),on:l.getAttribute('aria-pressed'),pct:l.querySelector('.rosette').textContent,
                w:l.querySelector('.ribbon').style.width})), close:document.querySelector('#close').style.left, val:document.querySelector('#close').getAttribute('aria-valuetext'),
              ol:[...document.querySelectorAll('#champions li')].map(l=>[l.className,l.children[0].textContent,l.children[1].textContent]), big:document.querySelector('#b-big strong').textContent, fmt:document.querySelector('#b-format').textContent,
              note:document.querySelector('#b-note').textContent, sheet:document.querySelector('#sheet').value, kind:document.querySelector('#sched-kind').value,
              h:document.querySelector('#hours').value,m:document.querySelector('#mins').value,t:document.querySelector('#tables').value,k:document.querySelector('#bestof').value,seeding:document.querySelector('#seeding').value,
              sched:document.querySelector('#schedule').textContent, first:[...document.querySelectorAll('.bracket section:first-child li:not(.bye) span')].map(x=>x.textContent), tags:document.querySelectorAll('#schedule b,#champions b').length})""")
            checks+=1
            n=max(3,min(64,round(float(S['n'] or 16) or 16))); t=round(float(S['t'] or 0)); t=t if t>=1 else n//2; m=max(1,float(S['m'] or 20) or 20); k=int(S['k'])
            hrs=None if S['h']=='' else min(200,float(S['h']))
            lines=[x for x in S['sheet'].split('\n') if x.strip()]
            if len(lines)>=3 and n!=min(64,len(lines)): fail('player count vs sheet')
            if S['over']>0: fail('overflow %d'%S['over'])
            if S['tags']: fail('html in names')
            if errs: fail(errs[:2]); errs.clear()
            on=[l for l in S['lanes'] if l['on']=='true']
            if len(on)!=1: fail('one chosen'); continue
            for l in S['lanes']:
                want=mins_of(l['name'],n,t,m,k); got=to_min(l['time'])
                if want is not None and abs(want-got)>.6: fail((l['name'],want,got))
                if want is not None and hrs is not None and l['nofit']!=(want>hrs*60+1e-6): fail(('fit',l,hrs))
                if want is not None and hrs is None and l['nofit']: fail(('fit none',l))
            full=[l for l in S['lanes'] if 'long' not in l and float(l['w'][:-1])<99.9 and to_min(l['time'])>30]
            for x in full:   # every ribbon and the closing line share one scale
                for y in full:
                    if abs(float(x['w'][:-1])/to_min(x['time'])/(float(y['w'][:-1])/to_min(y['time']))-1)>.05: fail(('scale',x,y))
                if hrs is not None and 0.4<hrs and float(S['close'][:-1])<99 and abs(float(S['close'][:-1])/(hrs*60)/(float(x['w'][:-1])/to_min(x['time']))-1)>.05: fail(('line scale',S['close'],hrs,x))
            if hrs is not None and to_min(S['val'])!=round(hrs*60) : fail(('closing says',S['val'],hrs))
            fits=[l for l in S['lanes'] if not l['nofit']]; best=max([int(l['pct'][:-1]) for l in fits],default=None); pk=[l for l in S['lanes'] if l['pick']]
            if len(pk)!=1: fail('one pick')
            elif fits and (pk[0]['nofit'] or best-int(pk[0]['pct'][:-1])>4): fail(('pick',pk,best))
            if on[0]['pct']!=S['big']: fail(('board pct',on[0],S['big']))
            if not S['fmt'].lower().startswith('by '+on[0]['name'].lower()): fail(('board format',S['fmt'],on[0]))
            if len(S['ol'])!=60: fail('sixty')
            gold=[x for x in S['ol'] if 'gold' in x[0]]; years=[int(x[1]) for x in S['ol']]
            if years!=list(range(years[0],years[0]+60)): fail('years')
            if len({x[2] for x in gold})>1: fail('gold names')
            q=re.search(r'is up (nowhere|once|(\d+) times) in',S['note']); cnt={'nowhere':0,'once':1}.get(q[1],int(q[2] or 0))
            if cnt!=len(gold): fail(('count',cnt,len(gold)))
            q=re.search(r'Unlikeliest champion: (.*), (\d+)\w+ best of (\d+), in (\d+)',S['note'])
            if q and (S['ol'][int(q[4])-years[0]][2]!=q[1] or int(q[3])!=n): fail(('unlikeliest',q[0]))
            hh=parse_qs(S['hash'][1:])
            if (hh.get('hours',[''])[0])!=S['h']: fail(('hash',S['hash']))
            fn={'ko':'Knockout','sw':'Swiss','rr':'Round','de':'Double','gr':'Groups'}[S['kind']]
            if S['kind']=='sw':
                r=int(re.search(r'Play (\d+) rounds?;',S['sched'])[1]); sw=[int(re.search(r'\d+',l['name'])[0]) for l in S['lanes'] if l['name'].startswith('Swiss')]
                if r!=(int(re.search(r'\d+',on[0]['name'])[0]) if on[0]['name'].startswith('Swiss') else sw[0]): fail(('swiss rounds',r,on[0]['name']))
            if S['kind']=='ko' and n<=32:
                sb=seeds_bracket(n); want=[x for i in range(0,len(sb),2) if sb[i] and sb[i+1] for x in sb[i:i+2]]
                if S['seeding']!='none':
                    got=[int(re.search(r'\((\d+)\)$',x)[1]) for x in S['first']]
                    if got!=want: fail(('bracket',got,want))
                elif len(S['first'])!=len(want) or any(re.search(r'\(\d+\)$',x) for x in S['first']): fail(('drawn bracket',S['first']))
        # a drag moves the closing time to where it was dropped; a reload keeps it
        hb=g.evaluate("document.querySelector('#hours').value"); q=g.locator('#close span'); q.scroll_into_view_if_needed(); g.wait_for_timeout(300); bb=q.bounding_box(); rr=g.locator('.rail').bounding_box(); ax=[l for l in S['lanes'] if 5<float(l['w'][:-1])<99]
        g.mouse.move(bb['x']+bb['width']/2,bb['y']+bb['height']/2); g.mouse.down(); g.mouse.move(rr['x']+rr['width']*.6,bb['y']+30)
        dim=g.evaluate("[...document.querySelectorAll('.lane')].map(l=>[l.querySelector('.ltime').textContent,l.classList.contains('nofit')])"); hd=float(g.evaluate("document.querySelector('#hours').value") or -1)
        for tx,nf in dim:
            if hd<0 or abs(to_min(tx)-hd*60)>1 and nf!=(to_min(tx)>hd*60): fail(('while dragging',tx,nf,hd))
        if ax:
            want=to_min(ax[0]['time'])/float(ax[0]['w'][:-1])*60
            if abs(hd*60-want)>max(0.06*want,61 if want>1200 else 31 if want>500 else 8.5): fail(('drop',hd*60,want))
        g.mouse.up(); g.wait_for_timeout(500)
        if float(g.evaluate("document.querySelector('#hours').value") or -1)!=hd: fail(('drag kept',hd))
        # drawn from a hat: the bracket carries no seeds, has everybody once, and stays until drawn again
        g.fill('#sheet','\n'.join(f'P{i}' for i in range(13))); g.select_option('#seeding','none'); g.wait_for_timeout(300); g.select_option('#sched-kind','ko')
        names=lambda: [x for x in g.evaluate("[...document.querySelectorAll('.bracket li:not(.bye) span')].map(x=>x.textContent)") if x.strip()]
        A=names()
        if sorted(A)!=sorted(f'P{i}' for i in range(13)): fail(('hat',A))
        g.fill('#tables','3'); g.wait_for_timeout(400)
        if names()!=A: fail('redrawn by itself')
        g.click('#hat')
        if names()==A: fail('not drawn again')
        # changes faster than the simulation: the last one counts (the result must equal that of a fresh page with the same link)
        g.fill('#sheet',''); g.wait_for_timeout(300)
        for v in ('40','12','9'): g.fill('#n',v); g.wait_for_timeout(230)
        settled=lambda q: q.wait_for_function("!/Playing/.test(document.querySelector('#takeaway').textContent)",timeout=90000)
        read=lambda q: q.evaluate("[...document.querySelectorAll('.lane')].map(l=>l.textContent)")
        settled(g); g.wait_for_timeout(300); A=read(g); h=g.evaluate('location.hash'); g2=b.new_page(); g2.goto(page_+h); g2.wait_for_timeout(300); settled(g2); g2.wait_for_timeout(200)
        if read(g2)!=A: fail(('fresh page differs',A,read(g2)))
        g2.close()
        # a setup seen before comes back from memory with the same figures
        g.fill('#n','10'); g.wait_for_timeout(300); settled(g); g.fill('#n','9'); g.wait_for_timeout(300); settled(g)
        if read(g)!=A: fail('from memory differs')
        g.close()
print(br,'states',checks,'failures',bad)
