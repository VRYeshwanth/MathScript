# MathScript — Supabase edition

Fresh database; existing local samples are not migrated. All 40 class IDs and symbol names are retained.

## Supabase setup
1. Create a Supabase project. In SQL Editor run `backend/schema.sql` in full. Confirm three tables and a private `mathscript-images` bucket. Do not add public storage policies.
2. In Connect, copy the Session pooler PostgreSQL URI (port 5432, IPv4-compatible). Replace the password placeholder with the URL-encoded database password and append `?sslmode=require` (or `&sslmode=require` if parameters exist).
3. In project settings/API keys obtain the project URL and legacy service_role JWT. Keep it server-side only; do not use the anon key or put secrets in VITE variables.
4. In PowerShell from backend: `Copy-Item .env.example .env`. Fill the four values. Generate an admin key with `python -c "import secrets; print(secrets.token_urlsafe(32))"`.

## Local testing
Backend terminal: `cd backend`, `python -m venv .venv`, `.\.venv\Scripts\Activate.ps1`, `pip install -r requirements.txt`, `python -m uvicorn main:app --reload`.
Frontend terminal: `cd frontend`, `npm ci`, `npm run dev`. Open localhost:5173 or the Vite Network URL on a phone on the same Wi-Fi. No CORS changes needed. Check /health on port 8000. Old writer IDs are reset automatically if not found.

## Deploy
Push this folder to a private GitHub repository (never commit .env). On Render create a Blueprint using render.yaml, or a Docker Web Service from the repo root. Enter the three Supabase environment variables and a strong ADMIN_KEY (Blueprint generates it). Render builds React and serves it from FastAPI on one HTTPS origin. No separate Vercel deployment required. Health check: /health. Open the service URL and test on phone and laptop. Use the admin key from Render environment settings. Hosting plan limits and cold starts depend on your provider.

## Acceptance checks
Submit a drawing, verify a samples row and matching private PNG in Supabase, approve it, export ZIP, run `python backend/preprocess.py extracted_dataset processed_dataset`. Restart service and verify persistence. Test blank/duplicate rejection, unauthorized admin access and a fresh writer's first 40 submissions. Check that unauthenticated storage access is denied. 

## Operational limitations
No live Supabase or Render verification is included. Before unrestricted public sharing, configure platform-level rate limiting/request size limits and a contributor deletion/contact process; monitor quotas and backups. Admin uses a shared secret, not individual accounts. Database and object storage are separate systems: a crash or ambiguous network failure can leave orphan objects; periodically reconcile bucket objects with samples IDs. Large exports may exceed hosting request timeouts; use smaller exports or a background job if needed. Start with a small trusted pilot. Do not publish drawings without valid consent.

## Public deployment preparation
Run the updated backend/schema.sql again in Supabase SQL Editor (adds consent_at without deleting data). Existing writers have NULL consent timestamps; obtain renewed consent before publishing their samples or remove those writers via Admin. Set VITE_CONTACT in frontend/.env to a real public project contact before building. Do not put secrets there. Admin can delete a writer using their full ID; deletion is irreversible and cannot recall published copies. Storage and database deletion are not atomic; retry on failure. Rate limits are in-memory, per process and reset on restart; use one worker/instance and add a shared limiter or gateway before larger public traffic. By default IP limits use the ASGI client address; verify proxy behavior on Render before opening access. Do not enable TRUST_RENDER_PROXY unless the trusted proxy appends the actual client address as the final forwarded entry. Back up metadata and private images separately and test restoration. Export remains synchronous; test large exports before relying on them.
