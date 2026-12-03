-- Keep the existing internal function identity and grants for its callers.
-- The actor must still be an employee of the active, requested ERP cooperative.
CREATE OR REPLACE FUNCTION private.instructor_yongin_scope()
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT auth.uid() IS NOT NULL
    AND NOT private.erp_demo_is_actor()
    AND NOT public.sun_village_is_current_workspace()
    AND public.get_my_coop_id() = public.get_request_erp_coop_id()
    AND EXISTS (
      SELECT 1 FROM public.coops c
      WHERE c.id = public.get_my_coop_id() AND c.is_active IS TRUE
    )
    AND NULLIF(public.get_my_emp_id(), '') IS NOT NULL
    AND public.erp_can_access('approval.view')
$function$;
