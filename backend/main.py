import os, uuid, io, zipfile, csv, secrets, hashlib, json, logging
from pathlib import Path
from contextlib import asynccontextmanager
from fastapi import FastAPI, UploadFile, File, Form, Header, HTTPException, Depends
from fastapi.responses import Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from PIL import Image, ImageChops
from dotenv import load_dotenv
import psycopg
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool
import httpx
BASE_DIR=Path(__file__).resolve().parent
load_dotenv(BASE_DIR/'.env')
SYMBOLS=dict(enumerate('0 1 2 3 4 5 6 7 8 9 + − × ÷ = ≠ ≈ < > ≤ ≥ α β γ δ θ λ μ π σ ω ∫ ∂ ∇ ∑ ∏ √ ∞ ± ∈'.split()))
log=logging.getLogger(__name__)
@asynccontextmanager
async def lifespan(app):
    for name in ('DATABASE_URL','SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','ADMIN_KEY'):
        if not os.getenv(name): raise RuntimeError(f'Missing {name}')
    if len(os.environ['ADMIN_KEY'])<24: raise RuntimeError('ADMIN_KEY must have at least 24 characters')
    app.state.pool=ConnectionPool(os.environ['DATABASE_URL'],min_size=1,max_size=5,kwargs={'row_factory':dict_row,'prepare_threshold':None},open=False)
    app.state.pool.open(wait=True)
    app.state.storage=httpx.Client(base_url=os.environ['SUPABASE_URL'].rstrip('/')+'/storage/v1/',headers={'Authorization':'Bearer '+os.environ['SUPABASE_SERVICE_ROLE_KEY'],'apikey':os.environ['SUPABASE_SERVICE_ROLE_KEY']},timeout=30)
    try: yield
    finally:
        app.state.storage.close(); app.state.pool.close()
from security import SecurityMiddleware
app=FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(SecurityMiddleware)
def db(): return app.state.pool.connection()
def storage(method,path,**kw):
    try:
        r=app.state.storage.request(method,path,**kw); r.raise_for_status(); return r
    except httpx.HTTPError:
        log.exception('Storage operation failed'); raise HTTPException(503,'Image storage unavailable; try again')
def admin(x_admin_key:str=Header(default='')):
    if not secrets.compare_digest(os.environ['ADMIN_KEY'].encode(),x_admin_key.encode()): raise HTTPException(401,'Invalid admin key')
@app.get('/health')
def health():
    with db() as c: c.execute('SELECT 1 FROM public.writers LIMIT 1')
    return {'ok':True}
@app.post('/writers')
def writer(consent: bool = Form(...)):
    if not consent: raise HTTPException(400,"Consent required")
    w=uuid.uuid4().hex
    with db() as c: c.execute('INSERT INTO public.writers(id,consent_at) VALUES (%s,now())',(w,))
    return {'writer':w}
@app.get('/task/{writer}')
def task(writer:str):
    with db() as c:
        if not c.execute('SELECT id FROM public.writers WHERE id=%s FOR UPDATE',(writer,)).fetchone(): raise HTTPException(404,'Unknown writer')
        rows=c.execute("SELECT label, COUNT(*) n, COUNT(*) FILTER (WHERE writer=%s) own FROM public.samples WHERE status != 'rejected' GROUP BY label",(writer,)).fetchall()
        counts={r['label']:(r['own'],r['n']) for r in rows}; label=min(SYMBOLS,key=lambda k:(*counts.get(k,(0,0)),secrets.randbelow(100000)))
        c.execute('DELETE FROM public.tasks WHERE writer=%s',(writer,))
        t=uuid.uuid4().hex; c.execute('INSERT INTO public.tasks(id,writer,label) VALUES (%s,%s,%s)',(t,writer,label))
        n=c.execute("SELECT COUNT(*) n FROM public.samples WHERE writer=%s AND status != 'rejected'",(writer,)).fetchone()['n']
    return {'task':t,'symbol':SYMBOLS[label],'count':n}
@app.post('/submit')
def submit(task_id:str=Form(...),writer:str=Form(...),method:str=Form(...),image:UploadFile=File(...)):
    raw=image.file.read(2_000_001)
    if len(raw)>2_000_000: raise HTTPException(413,'Image too large')
    try:
        im=Image.open(io.BytesIO(raw))
        if im.format!='PNG' or max(im.size)>2048: raise ValueError()
        im=im.convert('L')
        if not ImageChops.difference(im,Image.new('L',im.size,255)).point(lambda p:255 if p>30 else 0).getbbox(): raise ValueError()
    except Exception: raise HTTPException(400,'Invalid or blank PNG')
    digest=hashlib.sha256(im.tobytes()+str(im.size).encode()).hexdigest(); sid=uuid.uuid4().hex
    buf=io.BytesIO(); im.save(buf,format='PNG'); uploaded=False
    try:
        with db() as c:
            c.execute('SELECT id FROM public.writers WHERE id=%s FOR UPDATE',(writer,))
            t=c.execute('SELECT * FROM public.tasks WHERE id=%s AND writer=%s AND NOT used FOR UPDATE',(task_id,writer)).fetchone()
            if not t: raise HTTPException(400,'Invalid task; load a new symbol')
            c.execute('INSERT INTO public.samples(id,writer,label,method,digest) VALUES (%s,%s,%s,%s,%s)',(sid,writer,t['label'],method[:20],digest))
            storage('POST','object/mathscript-images/'+sid+'.png',content=buf.getvalue(),headers={'Content-Type':'image/png','x-upsert':'false'}); uploaded=True
            c.execute('UPDATE public.tasks SET used=true WHERE id=%s',(task_id,))
    except psycopg.errors.UniqueViolation: raise HTTPException(409,'Duplicate drawing')
    except Exception:
        if uploaded:
            try: storage('DELETE','object/mathscript-images',json={'prefixes':[sid+'.png']})
            except Exception: log.exception('Orphan cleanup failed')
        raise
    return {'id':sid}
@app.get('/admin/samples',dependencies=[Depends(admin)])
def samples(status:str='pending',offset:int=0):
    with db() as c: return [dict(r)|{'symbol':SYMBOLS[r['label']]} for r in c.execute('SELECT * FROM public.samples WHERE status=%s ORDER BY created DESC,id LIMIT 100 OFFSET %s',(status,max(0,offset)))]
@app.get('/admin/stats',dependencies=[Depends(admin)])
def stats():
    with db() as c: rows=c.execute('SELECT label,status,COUNT(*) n FROM public.samples GROUP BY label,status').fetchall()
    return [{'symbol':s,'label':k,**{st:sum(r['n'] for r in rows if r['label']==k and r['status']==st) for st in ['pending','approved','rejected']}} for k,s in SYMBOLS.items()]
@app.get('/admin/image/{sid}',dependencies=[Depends(admin)])
def img(sid:str):
    with db() as c:
        if not c.execute('SELECT id FROM public.samples WHERE id=%s',(sid,)).fetchone(): raise HTTPException(404)
    return Response(storage('GET','object/authenticated/mathscript-images/'+sid+'.png').content,media_type='image/png',headers={'Cache-Control':'no-store'})
@app.post('/admin/review/{sid}',dependencies=[Depends(admin)])
def review(sid:str,status:str):
    if status not in ['approved','rejected']: raise HTTPException(400)
    with db() as c:
        if not c.execute('UPDATE public.samples SET status=%s WHERE id=%s',(status,sid)).rowcount: raise HTTPException(404)
    return {'ok':True}
@app.delete('/admin/writer/{writer}',dependencies=[Depends(admin)])
def delete_writer(writer:str):
    # Keep records until storage deletion succeeds, so a failed request can be retried.
    with db() as c:
        if not c.execute('SELECT id FROM public.writers WHERE id=%s FOR UPDATE',(writer,)).fetchone(): raise HTTPException(404,'Unknown writer')
        ids=[r['id']+'.png' for r in c.execute('SELECT id FROM public.samples WHERE writer=%s',(writer,))]
        for i in range(0,len(ids),100): storage('DELETE','object/mathscript-images',json={'prefixes':ids[i:i+100]})
        c.execute('DELETE FROM public.samples WHERE writer=%s',(writer,))
        c.execute('DELETE FROM public.tasks WHERE writer=%s',(writer,))
        c.execute('DELETE FROM public.writers WHERE id=%s',(writer,))
    return {'deleted':len(ids)}
@app.get('/admin/export',dependencies=[Depends(admin)])
def export():
    import tempfile
    out=tempfile.SpooledTemporaryFile(max_size=8_000_000); meta=io.StringIO(); w=csv.writer(meta); w.writerow(['path','class_id','symbol','writer_id','input_method','created'])
    try:
        with db() as c: rows=c.execute("SELECT * FROM public.samples WHERE status='approved' ORDER BY id").fetchall()
        with zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED) as z:
            for r in rows:
                p=f'images/{r["label"]}/{r["id"]}.png'; z.writestr(p,storage('GET','object/authenticated/mathscript-images/'+r['id']+'.png').content); w.writerow([p,r['label'],SYMBOLS[r['label']],r['writer'],r['method'],r['created']])
            z.writestr('metadata.csv',meta.getvalue()); z.writestr('class_mapping.json',json.dumps(SYMBOLS,ensure_ascii=False))
        out.seek(0)
    except Exception: out.close(); raise
    def chunks():
        try:
            while chunk:=out.read(65536): yield chunk
        finally: out.close()
    return StreamingResponse(chunks(),media_type='application/zip',headers={'Content-Disposition':'attachment; filename=mathscript-dataset.zip'})
# Production uses the same origin; local Vite rewrites /api to these routes.
from fastapi.routing import APIRoute
for route in list(app.routes):
    if isinstance(route,APIRoute): app.add_api_route('/api'+route.path,route.endpoint,methods=list(route.methods),dependencies=route.dependencies,include_in_schema=False)
dist=BASE_DIR.parent/'frontend'/'dist'
if dist.is_dir(): app.mount('/',StaticFiles(directory=dist,html=True),name='frontend')
