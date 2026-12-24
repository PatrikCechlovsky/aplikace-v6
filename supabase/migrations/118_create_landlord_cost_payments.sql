-- FILE: supabase/migrations/118_create_landlord_cost_payments.sql
-- PURPOSE: Evidence nákladových skupin a plateb pronajímatele (SVJ, ČEZ, pojištění, daň)
-- DATE: 2026-12-24
-- NOTES:
-- - 1 skupina nákladů = 1 logický balík (např. SVJ 01/2027)
-- - Skupina může obsahovat více služeb (položek)
-- - 1 skutečná platba může být navázaná na 1 skupinu (MVP)

-- =============================================================================
-- TABLE: landlord_cost_groups
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.landlord_cost_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  landlord_id UUID NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
  property_id UUID REFERENCES public.properties(id) ON DELETE CASCADE,
  unit_id UUID REFERENCES public.units(id) ON DELETE CASCADE,

  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',

  periodicity TEXT NOT NULL DEFAULT 'monthly',
  billing_periodicity TEXT NOT NULL DEFAULT 'yearly',

  period_year INT,
  period_month INT,
  due_date DATE,

  currency TEXT NOT NULL DEFAULT 'CZK',
  planned_total NUMERIC(12,2) NOT NULL DEFAULT 0,
  paid_total NUMERIC(12,2) NOT NULL DEFAULT 0,

  note TEXT,
  is_archived BOOLEAN NOT NULL DEFAULT FALSE,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT landlord_cost_groups_scope_check CHECK (
    (property_id IS NOT NULL AND unit_id IS NULL)
    OR
    (property_id IS NULL AND unit_id IS NOT NULL)
  ),
  CONSTRAINT landlord_cost_groups_status_check CHECK (
    status IN ('draft', 'k_uhrade', 'castecne_uhrazeno', 'uhrazeno', 'po_splatnosti', 'zruseno')
  ),
  CONSTRAINT landlord_cost_groups_periodicity_check CHECK (
    periodicity IN ('monthly', 'quarterly', 'yearly', 'one_time')
  ),
  CONSTRAINT landlord_cost_groups_billing_periodicity_check CHECK (
    billing_periodicity IN ('monthly', 'quarterly', 'yearly', 'one_time')
  ),
  CONSTRAINT landlord_cost_groups_month_check CHECK (
    period_month IS NULL OR (period_month BETWEEN 1 AND 12)
  ),
  CONSTRAINT landlord_cost_groups_totals_non_negative CHECK (
    planned_total >= 0 AND paid_total >= 0
  )
);

CREATE INDEX IF NOT EXISTS idx_landlord_cost_groups_landlord ON public.landlord_cost_groups(landlord_id) WHERE is_archived = FALSE;
CREATE INDEX IF NOT EXISTS idx_landlord_cost_groups_property ON public.landlord_cost_groups(property_id) WHERE is_archived = FALSE;
CREATE INDEX IF NOT EXISTS idx_landlord_cost_groups_unit ON public.landlord_cost_groups(unit_id) WHERE is_archived = FALSE;
CREATE INDEX IF NOT EXISTS idx_landlord_cost_groups_period ON public.landlord_cost_groups(period_year, period_month);
CREATE INDEX IF NOT EXISTS idx_landlord_cost_groups_status ON public.landlord_cost_groups(status) WHERE is_archived = FALSE;

COMMENT ON TABLE public.landlord_cost_groups IS 'Nákladové skupiny pronajímatele (SVJ/ČEZ/pojištění/daň) s periodami a stavy';
COMMENT ON COLUMN public.landlord_cost_groups.periodicity IS 'Periodicita vzniku nákladu: monthly/quarterly/yearly/one_time';
COMMENT ON COLUMN public.landlord_cost_groups.billing_periodicity IS 'Periodicita vyúčtování/přeúčtování';
COMMENT ON COLUMN public.landlord_cost_groups.status IS 'Stav skupiny plateb';

-- =============================================================================
-- TABLE: landlord_cost_group_items
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.landlord_cost_group_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  group_id UUID NOT NULL REFERENCES public.landlord_cost_groups(id) ON DELETE CASCADE,

  source_type TEXT NOT NULL DEFAULT 'manual',
  property_service_id UUID REFERENCES public.property_services(id) ON DELETE SET NULL,
  unit_service_id UUID REFERENCES public.unit_services(id) ON DELETE SET NULL,

  label TEXT NOT NULL,
  amount NUMERIC(12,2) NOT NULL DEFAULT 0,

  is_rebillable BOOLEAN NOT NULL DEFAULT TRUE,
  split_to_units BOOLEAN NOT NULL DEFAULT FALSE,
  split_basis TEXT,

  period_from DATE,
  period_to DATE,
  sort_order INT NOT NULL DEFAULT 100,

  note TEXT,
  is_archived BOOLEAN NOT NULL DEFAULT FALSE,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT landlord_cost_group_items_source_type_check CHECK (
    source_type IN ('property_service', 'unit_service', 'manual')
  ),
  CONSTRAINT landlord_cost_group_items_amount_check CHECK (amount >= 0),
  CONSTRAINT landlord_cost_group_items_split_basis_check CHECK (
    split_basis IS NULL OR split_basis IN ('units', 'area_m2', 'persons', 'manual')
  ),
  CONSTRAINT landlord_cost_group_items_date_range_check CHECK (
    period_to IS NULL OR period_from IS NULL OR period_to >= period_from
  ),
  CONSTRAINT landlord_cost_group_items_source_ref_check CHECK (
    (source_type = 'property_service' AND property_service_id IS NOT NULL)
    OR (source_type = 'unit_service' AND unit_service_id IS NOT NULL)
    OR (source_type = 'manual')
  ),
  CONSTRAINT landlord_cost_group_items_split_unit_service_forbidden CHECK (
    NOT (split_to_units = TRUE AND source_type = 'unit_service')
  )
);

CREATE INDEX IF NOT EXISTS idx_landlord_cost_group_items_group ON public.landlord_cost_group_items(group_id) WHERE is_archived = FALSE;
CREATE INDEX IF NOT EXISTS idx_landlord_cost_group_items_property_service ON public.landlord_cost_group_items(property_service_id);
CREATE INDEX IF NOT EXISTS idx_landlord_cost_group_items_unit_service ON public.landlord_cost_group_items(unit_service_id);

COMMENT ON TABLE public.landlord_cost_group_items IS 'Položky nákladové skupiny (služby + částky), včetně možnosti sloučení více služeb do jedné platby';
COMMENT ON COLUMN public.landlord_cost_group_items.split_to_units IS 'Pouze pro property_service: rozpočítat položku na jednotky';

-- =============================================================================
-- TABLE: landlord_cost_payments
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.landlord_cost_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  group_id UUID NOT NULL REFERENCES public.landlord_cost_groups(id) ON DELETE CASCADE,

  paid_at DATE NOT NULL,
  amount NUMERIC(12,2) NOT NULL,
  currency TEXT NOT NULL DEFAULT 'CZK',

  payee_name TEXT,
  variable_symbol TEXT,
  specific_symbol TEXT,
  constant_symbol TEXT,
  reference_number TEXT,

  note TEXT,
  is_archived BOOLEAN NOT NULL DEFAULT FALSE,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT landlord_cost_payments_amount_check CHECK (amount > 0)
);

CREATE INDEX IF NOT EXISTS idx_landlord_cost_payments_group ON public.landlord_cost_payments(group_id) WHERE is_archived = FALSE;
CREATE INDEX IF NOT EXISTS idx_landlord_cost_payments_paid_at ON public.landlord_cost_payments(paid_at DESC);

COMMENT ON TABLE public.landlord_cost_payments IS 'Skutečné odchozí platby pronajímatele navázané na nákladové skupiny';

-- =============================================================================
-- UPDATED_AT TRIGGERS
-- =============================================================================

CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS landlord_cost_groups_touch_updated_at ON public.landlord_cost_groups;
CREATE TRIGGER landlord_cost_groups_touch_updated_at
  BEFORE UPDATE ON public.landlord_cost_groups
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS landlord_cost_group_items_touch_updated_at ON public.landlord_cost_group_items;
CREATE TRIGGER landlord_cost_group_items_touch_updated_at
  BEFORE UPDATE ON public.landlord_cost_group_items
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS landlord_cost_payments_touch_updated_at ON public.landlord_cost_payments;
CREATE TRIGGER landlord_cost_payments_touch_updated_at
  BEFORE UPDATE ON public.landlord_cost_payments
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_updated_at();

-- =============================================================================
-- RLS
-- =============================================================================

ALTER TABLE public.landlord_cost_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.landlord_cost_group_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.landlord_cost_payments ENABLE ROW LEVEL SECURITY;

-- Admin all
CREATE POLICY "landlord_cost_groups_admin_all"
  ON public.landlord_cost_groups
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.app_admins WHERE user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.app_admins WHERE user_id = auth.uid()));

CREATE POLICY "landlord_cost_group_items_admin_all"
  ON public.landlord_cost_group_items
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.app_admins WHERE user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.app_admins WHERE user_id = auth.uid()));

CREATE POLICY "landlord_cost_payments_admin_all"
  ON public.landlord_cost_payments
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.app_admins WHERE user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.app_admins WHERE user_id = auth.uid()));

-- Landlord own groups
CREATE POLICY "landlord_cost_groups_owner_select"
  ON public.landlord_cost_groups
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.subjects s
      WHERE s.auth_user_id = auth.uid()
        AND s.id = landlord_cost_groups.landlord_id
    )
  );

CREATE POLICY "landlord_cost_groups_owner_insert"
  ON public.landlord_cost_groups
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.subjects s
      WHERE s.auth_user_id = auth.uid()
        AND s.id = landlord_cost_groups.landlord_id
    )
  );

CREATE POLICY "landlord_cost_groups_owner_update"
  ON public.landlord_cost_groups
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.subjects s
      WHERE s.auth_user_id = auth.uid()
        AND s.id = landlord_cost_groups.landlord_id
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.subjects s
      WHERE s.auth_user_id = auth.uid()
        AND s.id = landlord_cost_groups.landlord_id
    )
  );

CREATE POLICY "landlord_cost_groups_owner_delete"
  ON public.landlord_cost_groups
  FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.subjects s
      WHERE s.auth_user_id = auth.uid()
        AND s.id = landlord_cost_groups.landlord_id
    )
  );

-- Landlord own items (via group)
CREATE POLICY "landlord_cost_group_items_owner_select"
  ON public.landlord_cost_group_items
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.landlord_cost_groups g
      JOIN public.subjects s ON s.id = g.landlord_id
      WHERE g.id = landlord_cost_group_items.group_id
        AND s.auth_user_id = auth.uid()
    )
  );

CREATE POLICY "landlord_cost_group_items_owner_insert"
  ON public.landlord_cost_group_items
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.landlord_cost_groups g
      JOIN public.subjects s ON s.id = g.landlord_id
      WHERE g.id = landlord_cost_group_items.group_id
        AND s.auth_user_id = auth.uid()
    )
  );

CREATE POLICY "landlord_cost_group_items_owner_update"
  ON public.landlord_cost_group_items
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.landlord_cost_groups g
      JOIN public.subjects s ON s.id = g.landlord_id
      WHERE g.id = landlord_cost_group_items.group_id
        AND s.auth_user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.landlord_cost_groups g
      JOIN public.subjects s ON s.id = g.landlord_id
      WHERE g.id = landlord_cost_group_items.group_id
        AND s.auth_user_id = auth.uid()
    )
  );

CREATE POLICY "landlord_cost_group_items_owner_delete"
  ON public.landlord_cost_group_items
  FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.landlord_cost_groups g
      JOIN public.subjects s ON s.id = g.landlord_id
      WHERE g.id = landlord_cost_group_items.group_id
        AND s.auth_user_id = auth.uid()
    )
  );

-- Landlord own payments (via group)
CREATE POLICY "landlord_cost_payments_owner_select"
  ON public.landlord_cost_payments
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.landlord_cost_groups g
      JOIN public.subjects s ON s.id = g.landlord_id
      WHERE g.id = landlord_cost_payments.group_id
        AND s.auth_user_id = auth.uid()
    )
  );

CREATE POLICY "landlord_cost_payments_owner_insert"
  ON public.landlord_cost_payments
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.landlord_cost_groups g
      JOIN public.subjects s ON s.id = g.landlord_id
      WHERE g.id = landlord_cost_payments.group_id
        AND s.auth_user_id = auth.uid()
    )
  );

CREATE POLICY "landlord_cost_payments_owner_update"
  ON public.landlord_cost_payments
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.landlord_cost_groups g
      JOIN public.subjects s ON s.id = g.landlord_id
      WHERE g.id = landlord_cost_payments.group_id
        AND s.auth_user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.landlord_cost_groups g
      JOIN public.subjects s ON s.id = g.landlord_id
      WHERE g.id = landlord_cost_payments.group_id
        AND s.auth_user_id = auth.uid()
    )
  );

CREATE POLICY "landlord_cost_payments_owner_delete"
  ON public.landlord_cost_payments
  FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.landlord_cost_groups g
      JOIN public.subjects s ON s.id = g.landlord_id
      WHERE g.id = landlord_cost_payments.group_id
        AND s.auth_user_id = auth.uid()
    )
  );

DO $$
BEGIN
  RAISE NOTICE '✅ Migration 118 complete: landlord_cost_groups + items + payments created';
END $$;
