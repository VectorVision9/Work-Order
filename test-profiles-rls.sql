-- ============================================================================
-- Test Script for public.profiles RLS & Column-Protection Trigger (v17)
-- Run in Supabase SQL Editor. Wrapped in BEGIN ... ROLLBACK so no test data
-- is permanently saved.
-- ============================================================================

begin;

-- Setup temporary test users inside auth.users and public.profiles (as postgres / SQL Editor)
do $$
declare
  v_boss_id uuid := '00000000-0000-0000-0000-00000000a001';
  v_emp1_id uuid := '00000000-0000-0000-0000-00000000a002';
  v_emp2_id uuid := '00000000-0000-0000-0000-00000000a003';
  v_new_id  uuid := '00000000-0000-0000-0000-00000000a004';
  v_rows    int;
begin
  insert into auth.users (id, email) values
    (v_boss_id, 'test-boss@example.com'),
    (v_emp1_id, 'test-emp1@example.com'),
    (v_emp2_id, 'test-emp2@example.com'),
    (v_new_id,  'test-new@example.com')
  on conflict (id) do nothing;

  insert into public.profiles (id, full_name, email, role, employee_seq) values
    (v_boss_id, 'Test Boss', 'test-boss@example.com', 'boss', 1),
    (v_emp1_id, 'Test Emp 1', 'test-emp1@example.com', 'employee', 2),
    (v_emp2_id, 'Test Emp 2', 'test-emp2@example.com', 'employee', 3)
  on conflict (id) do nothing;

  -- Switch to authenticated role and simulate v_new_id
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_new_id::text, 'role', 'authenticated')::text, true);

  -- TEST (a): Non-boss inserting own profile with role = 'boss' -> MUST FAIL
  begin
    insert into public.profiles (id, full_name, email, role)
    values (v_new_id, 'Hacker', 'test-new@example.com', 'boss');
    raise exception 'FAIL (a): non-boss was able to insert role = boss!';
  exception when insufficient_privilege then
    raise notice 'PASS (a): inserting role = boss blocked (42501)';
  end;

  -- TEST normal flow: self-insert with role = 'employee' -> MUST SUCCEED
  insert into public.profiles (id, full_name, email, role)
  values (v_new_id, 'New Emp', 'test-new@example.com', 'employee');
  raise notice 'PASS (normal): self-insert with role = employee succeeded';

  -- Simulate v_emp1_id
  perform set_config('request.jwt.claims', json_build_object('sub', v_emp1_id::text, 'role', 'authenticated')::text, true);

  -- TEST (b): Employee updating own role to 'boss' -> MUST FAIL
  begin
    update public.profiles set role = 'boss' where id = v_emp1_id;
    raise exception 'FAIL (b): employee was able to update own role to boss!';
  exception when insufficient_privilege then
    raise notice 'PASS (b): updating own role to boss blocked (42501)';
  end;

  -- TEST (c): Employee updating another user's row -> MUST AFFECT 0 ROWS
  update public.profiles set full_name = 'Hacked' where id = v_emp2_id;
  get diagnostics v_rows = row_count;
  if v_rows <> 0 then
    raise exception 'FAIL (c): employee updated another user row (rows=%)', v_rows;
  end if;
  raise notice 'PASS (c): updating another user row blocked (0 rows updated)';

  -- TEST (d): Employee changing own employee_seq -> MUST FAIL
  begin
    update public.profiles set employee_seq = 999 where id = v_emp1_id;
    raise exception 'FAIL (d): employee was able to change employee_seq!';
  exception when insufficient_privilege then
    raise notice 'PASS (d): changing employee_seq blocked (42501)';
  end;

  -- TEST normal flow: Employee updating own last_seen_at & mobile -> MUST SUCCEED
  update public.profiles set last_seen_at = now(), mobile = '9876543210' where id = v_emp1_id;
  get diagnostics v_rows = row_count;
  if v_rows <> 1 then
    raise exception 'FAIL (normal): employee could not update own last_seen_at/mobile';
  end if;
  raise notice 'PASS (normal): employee updated own last_seen_at and mobile';

  -- Simulate Boss (v_boss_id)
  perform set_config('request.jwt.claims', json_build_object('sub', v_boss_id::text, 'role', 'authenticated')::text, true);

  -- TEST normal flow: Boss updating employee's attendance_pct -> MUST SUCCEED
  update public.profiles set attendance_pct = 95 where id = v_emp1_id;
  get diagnostics v_rows = row_count;
  if v_rows <> 1 then
    raise exception 'FAIL (normal): boss could not update employee attendance_pct';
  end if;
  raise notice 'PASS (normal): boss updated employee attendance_pct';

  -- Simulate SQL Editor (reset role & jwt claims so auth.uid() is null)
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);

  -- TEST normal flow: SQL Editor promoting employee to boss -> MUST SUCCEED
  update public.profiles set role = 'boss' where id = v_emp1_id;
  raise notice 'PASS (normal): SQL Editor promotion to boss succeeded';
end $$;

rollback;
