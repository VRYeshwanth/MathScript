create table if not exists public.writers(id text primary key, created timestamptz not null default now());
create table if not exists public.tasks(id text primary key, writer text not null references public.writers(id), label integer not null check(label between 0 and 39), used boolean not null default false, created timestamptz not null default now());
create table if not exists public.samples(id text primary key, writer text not null references public.writers(id), label integer not null check(label between 0 and 39), method text not null, digest text unique not null, status text not null default 'pending' check(status in ('pending','approved','rejected')), created timestamptz not null default now());
create index if not exists samples_writer_label on public.samples(writer,label);
create index if not exists samples_status_created on public.samples(status,created desc);
create index if not exists tasks_writer on public.tasks(writer);
alter table public.writers enable row level security;
alter table public.tasks enable row level security;
alter table public.samples enable row level security;
revoke all on public.writers, public.tasks, public.samples from anon, authenticated;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values ('mathscript-images','mathscript-images',false,2000000,array['image/png']) on conflict(id) do nothing;

alter table public.writers add column if not exists consent_at timestamptz;
