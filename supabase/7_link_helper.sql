-- Run once in Supabase > SQL Editor (safe to run again).
-- Lets the Payroll page re-link attendance people to payroll employees (IC number, then exact name) every time you press "Pull from Attendance".
create or replace function att_payroll_link() returns int language sql security definer set search_path = public as $$
  select case when auth_is_admin() then att_link_employees() else 0 end $$;
revoke all on function att_payroll_link() from public, anon;
grant execute on function att_payroll_link() to authenticated;
