"""Single-instance, bounded in-memory request limits."""
import os, time, threading
from collections import OrderedDict
from starlette.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

class SecurityMiddleware(BaseHTTPMiddleware):
    def __init__(self, app):
        super().__init__(app)
        self.lock=threading.Lock()
        self.buckets=OrderedDict()
    def allow(self,key,limit,window):
        now=time.monotonic()
        with self.lock:
            start,count=self.buckets.get(key,(now,0))
            if now-start>=window: start,count=now,0
            if count>=limit: return False
            self.buckets[key]=(start,count+1)
            self.buckets.move_to_end(key)
            while len(self.buckets)>20000: self.buckets.popitem(last=False)
            return True
    async def dispatch(self,request,call_next):
        path=request.url.path.removeprefix('/api')
        ip=request.client.host if request.client else 'unknown'
        # Render terminates HTTPS; only trust forwarded IP when explicitly enabled.
        if os.getenv('TRUST_RENDER_PROXY')=='1':
            forwarded=request.headers.get('x-forwarded-for','').split(',')
            if forwarded and forwarded[-1].strip(): ip=forwarded[-1].strip()
        if path=='/submit':
            length=request.headers.get('content-length')
            if not length or not length.isdigit(): return JSONResponse({'detail':'Content-Length required'},411)
            if int(length)>2_100_000: return JSONResponse({'detail':'Request too large'},413)
        rule=None
        if path=='/writers': rule=('writers',20,3600)
        elif path.startswith('/task/'): rule=('task',120,60)
        elif path=='/submit': rule=('submit',60,60)
        elif path.startswith('/admin/'):
            import secrets
            if not secrets.compare_digest(request.headers.get('x-admin-key','').encode(),os.getenv('ADMIN_KEY','').encode()): rule=('admin-failed',10,900)
            elif path=='/admin/export': rule=('export',3,60)
        if rule and not self.allow((ip,rule[0]),rule[1],rule[2]):
            return JSONResponse({'detail':'Too many requests; try again later'},429,headers={'Retry-After':str(rule[2])})
        response=await call_next(request)
        response.headers['X-Content-Type-Options']='nosniff'
        response.headers['Referrer-Policy']='no-referrer'
        response.headers['X-Frame-Options']='DENY'
        if path.startswith('/admin/'): response.headers['Cache-Control']='no-store'
        return response
