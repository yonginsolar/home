-- Leave uk_ref_employees_emp_id in place: 20 production foreign keys reference
-- this exact unique index. The duplicate primary-key index does not retarget them.
SET LOCAL lock_timeout = '3s';
ALTER FUNCTION private.assembly_plan_marker(text) SET search_path TO '';
