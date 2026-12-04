-- The six newly added Kerala destinations now use AI-generated hero artwork
-- instead of Commons photographs. Remove the stale hero photo credits and
-- describe the hero image accurately for assistive technology.

update public.tour_packages
set package_data = (package_data - 'photoCredit' - 'photoCreditUrl')
  || jsonb_build_object(
    'alt',
    'AI-generated scenic illustration for ' || name || '; representative artwork, not a documentary photograph'
  )
where id in (
  'varkala',
  'kumarakom',
  'bekal',
  'thiruvananthapuram',
  'guruvayur',
  'thrissur'
);
