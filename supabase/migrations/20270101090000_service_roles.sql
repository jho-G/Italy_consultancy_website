-- Service roles: the application logs in as app_login, which owns nothing and
-- has no rights of its own. Each transaction switches to exactly one role:
--   app_staff / app_student  user requests (RLS, app.user_id)
--   app_auth_service         login, tokens, MFA (the only role that reads app_auth)
--   app_jobs                 scheduled jobs and the email queue (functions only)
-- app_login has no password here. Enable it per environment:
--   ALTER ROLE app_login LOGIN PASSWORD '...';

DO $$
DECLARE
  v_role text;
BEGIN
  FOREACH v_role IN ARRAY ARRAY['app_login', 'app_auth_service', 'app_jobs'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_role) THEN
      EXECUTE format('CREATE ROLE %I NOLOGIN NOINHERIT NOBYPASSRLS NOCREATEDB NOCREATEROLE', v_role);
    END IF;
  END LOOP;
END
$$;

GRANT app_auth_service, app_jobs TO postgres;
GRANT app_staff, app_student, app_auth_service, app_jobs TO app_login;

GRANT USAGE ON SCHEMA public, app_auth, app_private TO app_auth_service;
GRANT USAGE ON SCHEMA app_private TO app_jobs;

-- A finished MFA check belongs to one login session, never to the cookie's own claims.
CREATE TABLE app_auth.mfa_sessions (
  session_id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  verified_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX mfa_sessions_user_id_idx ON app_auth.mfa_sessions (user_id);
ALTER TABLE app_auth.mfa_sessions ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  v_table text;
BEGIN
  FOR v_table IN SELECT tablename FROM pg_tables WHERE schemaname = 'app_auth' LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON app_auth.%I TO app_auth_service', v_table);
    EXECUTE format(
      'CREATE POLICY %I ON app_auth.%I FOR ALL TO app_auth_service USING (true) WITH CHECK (true)',
      v_table || '_auth_service', v_table
    );
  END LOOP;
  FOREACH v_table IN ARRAY ARRAY['profiles', 'roles', 'permissions', 'role_permissions', 'user_roles'] LOOP
    EXECUTE format('GRANT SELECT ON public.%I TO app_auth_service', v_table);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO app_auth_service USING (true)', v_table || '_auth_service', v_table);
  END LOOP;
END
$$;

-- Ending sessions is the only profile change the auth service may make.
GRANT UPDATE (session_version) ON public.profiles TO app_auth_service;
CREATE POLICY profiles_auth_service_update ON public.profiles
  FOR UPDATE TO app_auth_service USING (true) WITH CHECK (true);

-- Authentication events and refused requests (FR-051).
CREATE FUNCTION app_private.log_security_event(p_actor uuid, p_action text, p_metadata jsonb DEFAULT '{}'::jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_action NOT IN (
    'login', 'login_failed', 'logout', 'password_reset_requested', 'password_changed',
    'mfa_enrolled', 'mfa_verified', 'mfa_failed', 'mfa_reset', 'google_linked', 'access_denied'
  ) THEN
    RAISE EXCEPTION 'Unknown security event %', p_action USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO public.audit_log (actor_id, action, metadata)
  VALUES (p_actor, p_action, coalesce(p_metadata, '{}'::jsonb));
END;
$$;
GRANT EXECUTE ON FUNCTION app_private.log_security_event(uuid, text, jsonb) TO app_auth_service;

-- Deactivation and email changes end sessions whichever screen makes them (FR-004).
CREATE FUNCTION app_private.on_profile_security_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF (OLD.is_active AND NOT NEW.is_active) OR NEW.email IS DISTINCT FROM OLD.email THEN
    NEW.session_version := greatest(NEW.session_version, OLD.session_version + 1);
    UPDATE app_auth.auth_tokens SET invalidated_at = now()
    WHERE user_id = NEW.id AND used_at IS NULL AND invalidated_at IS NULL;
  END IF;
  IF NEW.email IS DISTINCT FROM OLD.email THEN
    DELETE FROM app_auth.google_accounts WHERE user_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER profiles_security_change
  BEFORE UPDATE OF email, is_active ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION app_private.on_profile_security_change();

-- employees.manage and roles.manage can be given to other roles. Without this
-- rule their holders could take over a Super Admin account by changing its
-- email, resetting its MFA, or granting the role to a colleague.
CREATE FUNCTION app_private.can_manage_account(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH admins AS (
    SELECT ur.user_id FROM public.user_roles AS ur
    JOIN public.roles AS r ON r.id = ur.role_id
    WHERE r.key = 'super_admin'
  )
  SELECT NOT EXISTS (SELECT 1 FROM admins WHERE user_id = p_user_id)
      OR EXISTS (SELECT 1 FROM admins WHERE user_id = app_private.current_app_user_id());
$$;
GRANT EXECUTE ON FUNCTION app_private.can_manage_account(uuid) TO app_staff;

CREATE FUNCTION app_private.protect_super_admin_account()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  -- Returns first, because AND would still need every role to have EXECUTE.
  IF current_user <> 'app_staff' OR (NEW.email, NEW.is_active) IS NOT DISTINCT FROM (OLD.email, OLD.is_active) THEN
    RETURN NEW;
  END IF;
  IF NOT app_private.can_manage_account(OLD.id) THEN
    RAISE EXCEPTION 'Only a Super Admin can change this account' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER profiles_protect_super_admin
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION app_private.protect_super_admin_account();

CREATE FUNCTION app_private.protect_super_admin_role()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_role_id uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.role_id ELSE NEW.role_id END;
BEGIN
  IF current_user <> 'app_staff' OR NOT EXISTS (SELECT 1 FROM public.roles WHERE id = v_role_id AND key = 'super_admin') THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF NOT EXISTS (
       SELECT 1 FROM public.user_roles AS ur
       WHERE ur.user_id = app_private.current_app_user_id() AND ur.role_id = v_role_id
     ) THEN
    RAISE EXCEPTION 'Only a Super Admin can give or remove this role' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;
CREATE TRIGGER user_roles_protect_super_admin
  BEFORE INSERT OR DELETE ON public.user_roles
  FOR EACH ROW EXECUTE FUNCTION app_private.protect_super_admin_role();
