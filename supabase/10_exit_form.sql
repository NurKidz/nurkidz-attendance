-- Exit permission, new in-portal request form (replaces the old Pelepasan Keluar website).
-- Run ONCE in Supabase > SQL Editor. Safe to run twice. Existing exit permission records are kept.
-- Portal links (table att_portal_links) are NOT touched.

alter table att_exit_permissions
  add column if not exists sup_status text,
  add column if not exists sup_by bigint references att_users(id) on delete set null,
  add column if not exists sup_at text,
  add column if not exists sup_note text not null default '',
  add column if not exists sup_sign text not null default '',
  add column if not exists hr_status text,
  add column if not exists hr_by bigint references att_users(id) on delete set null,
  add column if not exists hr_at text,
  add column if not exists hr_note text not null default '',
  add column if not exists hr_sign text not null default '',
  add column if not exists applicant_sign text not null default '',
  add column if not exists doctor_image text not null default '';

-- Old records: the supervisor had signed the paper form and admin made the decision, so show them as two finished steps.
update att_exit_permissions
   set sup_status = 'approved', sup_by = recorded_by, sup_at = created_at,
       hr_status = status, hr_by = admin_by, hr_at = admin_at, hr_note = admin_note
 where sup_status is null;

alter table att_exit_permissions alter column sup_status set default 'pending';
alter table att_exit_permissions alter column hr_status set default 'pending';
alter table att_exit_permissions alter column sup_status set not null;
alter table att_exit_permissions alter column hr_status set not null;
alter table att_exit_permissions drop constraint if exists att_exit_sup_status_chk;
alter table att_exit_permissions add constraint att_exit_sup_status_chk check (sup_status in ('pending','approved','rejected'));
alter table att_exit_permissions drop constraint if exists att_exit_hr_status_chk;
alter table att_exit_permissions add constraint att_exit_hr_status_chk check (hr_status in ('pending','approved','rejected'));

-- Check: every column below must say ok
select 'sup_status' as col, case when exists (select 1 from information_schema.columns where table_name='att_exit_permissions' and column_name='sup_status') then 'ok' else 'MISSING' end as result
union all select 'hr_status', case when exists (select 1 from information_schema.columns where table_name='att_exit_permissions' and column_name='hr_status') then 'ok' else 'MISSING' end
union all select 'applicant_sign', case when exists (select 1 from information_schema.columns where table_name='att_exit_permissions' and column_name='applicant_sign') then 'ok' else 'MISSING' end
union all select 'doctor_image', case when exists (select 1 from information_schema.columns where table_name='att_exit_permissions' and column_name='doctor_image') then 'ok' else 'MISSING' end
union all select 'portal links kept', case when to_regclass('att_portal_links') is not null then 'ok' else 'MISSING' end;
