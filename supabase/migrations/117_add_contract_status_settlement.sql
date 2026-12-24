-- FILE: supabase/migrations/117_add_contract_status_settlement.sql
-- PURPOSE: Přidání stavu „K vypořádání“ pro smlouvy (contract_statuses)
-- DATE: 2026-12-24

INSERT INTO public.generic_types (id, category, code, name, description, order_index, active)
VALUES (
  gen_random_uuid(),
  'contract_statuses',
  'vyporadani',
  'K vypořádání',
  'Smlouva je ukončená provozně, čeká na doúčtování/vypořádání (např. kauce, vyúčtování SVJ).',
  25,
  true
)
ON CONFLICT (category, code) DO UPDATE
SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  order_index = EXCLUDED.order_index,
  active = true;
