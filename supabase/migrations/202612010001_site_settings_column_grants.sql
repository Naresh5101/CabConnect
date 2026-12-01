-- site_settings is world-readable so the public site can honour feature toggles.
-- The original migration granted SELECT on the whole table, which let anyone read
-- updated_by (an internal auth.users id). Replace the table-level grant with an
-- explicit column list so internal metadata stays private while the public
-- columns the app actually queries remain readable.

revoke select on public.site_settings from anon, authenticated;

grant select (
  id,
  booking_enabled,
  temple_tours_enabled,
  tour_packages_enabled,
  driver_registration_enabled,
  cab_attachment_enabled,
  booking_daily_enabled,
  booking_oneway_enabled,
  booking_roundtrip_enabled,
  booking_rentals_enabled,
  booking_airport_enabled,
  unpublished_temple_ids,
  updated_at
) on public.site_settings to anon, authenticated;
