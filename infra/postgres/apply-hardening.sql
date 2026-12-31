-- Run AFTER migrations complete as app_migrator / postgres superuser.
-- Grants DML-only privileges to app_svc and keeps audit_events append-only.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_svc;
REVOKE UPDATE, DELETE, TRUNCATE ON public.audit_events FROM app_svc;
GRANT SELECT, INSERT ON public.audit_events TO app_svc;

ALTER DEFAULT PRIVILEGES FOR ROLE app_migrator IN SCHEMA public
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_svc;
