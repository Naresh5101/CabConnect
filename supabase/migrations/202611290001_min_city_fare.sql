-- Add minCityFare to tariff block (defaults to ₹150 — applies to all daily city rides).
-- Only patches rows where the field is not already set.
update public.admin_pricing_rules
set rules = rules || jsonb_build_object('tariff',
  rules->'tariff' || jsonb_build_object('minCityFare', 150)
)
where id = 'default'
  and rules #>> '{tariff,minCityFare}' is null;
