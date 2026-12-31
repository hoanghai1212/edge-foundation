-- Reference vertical slice: tenant-scoped items with FORCE ROW LEVEL SECURITY

CREATE TABLE IF NOT EXISTS public.items (
    id          uuid PRIMARY KEY,
    tenant_id   uuid NOT NULL,
    name        text NOT NULL,
    category    text NOT NULL DEFAULT 'general',
    created_by  text NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_items_tenant_created
    ON public.items (tenant_id, created_at DESC);

ALTER TABLE public.items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.items FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_policy ON public.items;
CREATE POLICY tenant_isolation_policy ON public.items
    USING (
        current_setting('app.tenant_scope', true) = 'all'
        OR tenant_id::text = current_setting('app.tenant_id', true)
    )
    WITH CHECK (
        current_setting('app.tenant_scope', true) = 'all'
        OR tenant_id::text = current_setting('app.tenant_id', true)
    );
