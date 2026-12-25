CREATE TABLE IF NOT EXISTS users(
 id uuid primary key default gen_random_uuid(), name text not null, email text unique not null,
 role text not null check(role in ('Administrator','Sales Employee','Quotation Preparer','Quotation Approver','Operations Manager')),
 password text, active boolean default true,created_at timestamptz default now()
);
CREATE TABLE IF NOT EXISTS sessions (
 token text primary key, user_id uuid references users not null, expires timestamptz not null
);
CREATE TABLE IF NOT EXISTS settings(id int primary key check(id=1), data jsonb not null default '{}');
INSERT INTO settings(id) values (1) on conflict do nothing;
CREATE TABLE IF NOT EXISTS customers (
 id uuid primary key default gen_random_uuid(), name text not null, email text unique not null, company text not null, created_at timestamptz default now()
);
CREATE SEQUENCE IF NOT EXISTS inquiry_no START 1025;
CREATE TABLE IF NOT EXISTS inquiries(
 id uuid primary key default gen_random_uuid(), num int unique default nextval('inquiry_no'), customer_id uuid references customers not null,
 owner_id uuid references users not null, shipment jsonb not null, status text not null, summary text, draft text, version int default 0,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(), sandbox boolean not null default true
);
CREATE TABLE IF NOT EXISTS freight_rates(
 id uuid primary key default gen_random_uuid(),origin text not null,destination text not null,mode text not null,equipment text not null,
 source text not null,currency text not null check(currency ~ '^[A-Z]{3}$'),base numeric(13,2) not null check(base>0),
 extra numeric(13,2) not null default 0 check(extra>=0), starts date not null, expires date not null check(expires>=starts),transit text,
 approved_by uuid references users,created_at timestamptz default now()
);
CREATE TABLE IF NOT EXISTS quotations(
 id uuid primary key default gen_random_uuid(),inquiry_id uuid references inquiries not null,version int not null check(version>0),
 status text not null, prepared_by uuid references users not null, rate_id uuid references freight_rates,
 cost numeric(14,2) not null check(cost>0),sell numeric(14,2) not null check(sell>0),currency text not null check(currency ~ '^[A-Z]{3}$'),
 valid_until date not null, details jsonb not null, approved_by uuid references users, approved_at timestamptz,sent_at timestamptz,
 created_at timestamptz default now(),unique(inquiry_id,version), check(sent_at is null or approved_by is not null)
);
CREATE TABLE IF NOT EXISTS quotation_line_items(
 id uuid primary key default gen_random_uuid(),quotation_id uuid not null references quotations,label text not null, cost numeric(14,2) not null check(cost>=0),sell numeric(14,2) not null check(sell>=0),created_at timestamptz default now()
);
CREATE TABLE IF NOT EXISTS approvals(
 id uuid primary key default gen_random_uuid(),quotation_id uuid not null references quotations,employee_id uuid not null references users,action text not null,reason text,created_at timestamptz default now(),unique(quotation_id,action)
);
CREATE TABLE IF NOT EXISTS emails(
 id uuid primary key default gen_random_uuid(),message_id text unique not null,thread_id text not null,customer_id uuid not null references customers,inquiry_id uuid references inquiries,quotation_id uuid references quotations,
 direction text not null check(direction in ('in','out')),sender text not null,recipient text not null,subject text not null,body text not null,category text,summary text,employee_id uuid references users,
 result text not null,created_at timestamptz default now()
);
CREATE TABLE IF NOT EXISTS documents(
 id uuid primary key default gen_random_uuid(),quotation_id uuid unique references quotations,email_id uuid references emails,
 filename text not null, data bytea not null, created_at timestamptz default now(), check(quotation_id is not null or email_id is not null)
);
CREATE TABLE IF NOT EXISTS activities(
 id uuid primary key default gen_random_uuid(),inquiry_id uuid references inquiries,quotation_id uuid references quotations,employee_id uuid references users,
 event text not null,detail text,execution text,created_at timestamptz default now()
);
CREATE TABLE IF NOT EXISTS follow_ups(
 id uuid primary key default gen_random_uuid(),quotation_id uuid unique not null references quotations,owner_id uuid references users not null,
 due timestamptz not null,draft text,status text not null default 'Scheduled',created_at timestamptz default now()
);
CREATE TABLE IF NOT EXISTS jobs(
 id uuid primary key default gen_random_uuid(),kind text not null,inquiry_id uuid references inquiries,quotation_id uuid references quotations,
 employee_id uuid references users, data jsonb not null default '{}', status text not null default 'Queued',execution text,
 created_at timestamptz default now(),updated_at timestamptz default now()
);
CREATE UNIQUE INDEX IF NOT EXISTS one_send ON jobs(quotation_id) where kind='send' and status <> 'Failed';
CREATE UNIQUE INDEX IF NOT EXISTS one_submit ON jobs(quotation_id) where kind='submit' and status <> 'Failed';
CREATE TABLE IF NOT EXISTS gates(
 quotation_id uuid references quotations not null, stage text not null, url text not null, execution text not null,
 job_id uuid references jobs unique, created_at timestamptz default now(),primary key(quotation_id,stage)
);
CREATE TABLE IF NOT EXISTS workflow_logs(
 id uuid primary key default gen_random_uuid(),job_id uuid references jobs,inquiry_id uuid references inquiries,
 execution text, event text not null,detail text,created_at timestamptz default now()
);
CREATE INDEX IF NOT EXISTS mails_thread ON emails(thread_id,customer_id);
CREATE INDEX IF NOT EXISTS mails_inquiry ON emails(inquiry_id,created_at);
CREATE INDEX IF NOT EXISTS queue_state ON inquiries(status,updated_at);
CREATE INDEX IF NOT EXISTS rates_lookup ON freight_rates(lower(origin),lower(destination),mode,equipment,expires);
CREATE INDEX IF NOT EXISTS history ON activities(inquiry_id,created_at);
CREATE INDEX IF NOT EXISTS scheduled ON follow_ups(status,due);
CREATE INDEX IF NOT EXISTS log_inquiry ON workflow_logs(inquiry_id);
CREATE OR REPLACE VIEW dispatch_queue AS SELECT id,kind FROM jobs WHERE status='Queued' and kind in ('intake','submit','reply','follow');
CREATE OR REPLACE VIEW due_tasks AS SELECT f.id FROM follow_ups f join quotations q on q.id=f.quotation_id join inquiries i on i.id=q.inquiry_id and i.version=q.version where f.status='Scheduled' and f.due<=now() and q.valid_until>=current_date and i.status='SENT';

-- One-time, actor-bound Gmail previews. An unconfirmed preview cannot start n8n.
alter table inquiries add column if not exists ack_draft text;
alter table freight_rates add column if not exists sample boolean not null default false;
create table if not exists mail_previews (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references users, inquiry_id uuid not null references inquiries,
  quotation_id uuid references quotations, version int not null, kind text not null,
  envelope jsonb not null, created_at timestamptz not null default now(),
  confirmed_at timestamptz, job_id uuid unique references jobs
);
create index if not exists preview_expiry on mail_previews(created_at) where confirmed_at is null;
