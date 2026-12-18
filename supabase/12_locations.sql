-- Location check for clock in / break / clock out (new, additive).
-- Run ONCE in Supabase > SQL Editor. Safe to run twice.
-- It only ADDS columns with safe defaults. No existing row is changed, deleted or moved.
-- Nothing is enforced until an admin turns the check on in System settings.

alter table att_branches add column if not exists lat double precision;
alter table att_branches add column if not exists lng double precision;
alter table att_branches add column if not exists radius_m int not null default 150;

-- A person who may clock from anywhere (for example someone who works outside the two sites). Default 0 = must be at a site.
alter table att_users add column if not exists geo_exempt int not null default 0;

-- Where each new clock record was made (kept for checking later)
alter table att_time_entries add column if not exists geo_lat double precision;
alter table att_time_entries add column if not exists geo_lng double precision;
alter table att_time_entries add column if not exists geo_acc int;
alter table att_time_entries add column if not exists geo_dist int;
alter table att_time_entries add column if not exists geo_site text;

-- Check: every line must say ok
select 'branch latitude/longitude/radius' as item, case when (select count(*) from information_schema.columns where table_name='att_branches' and column_name in ('lat','lng','radius_m'))=3 then 'ok' else 'MISSING' end as result
union all select 'person can-clock-anywhere flag', case when exists (select 1 from information_schema.columns where table_name='att_users' and column_name='geo_exempt') then 'ok' else 'MISSING' end
union all select 'clock record location columns', case when (select count(*) from information_schema.columns where table_name='att_time_entries' and column_name like 'geo\_%')=5 then 'ok' else 'MISSING' end
union all select 'your branches kept', (select count(*)::text from att_branches)
union all select 'your people kept', (select count(*)::text from att_users)
union all select 'your clock records kept', (select count(*)::text from att_time_entries);
