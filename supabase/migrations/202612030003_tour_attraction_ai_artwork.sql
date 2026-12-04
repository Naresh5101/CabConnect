-- The six new Kerala destinations now use AI-generated attraction artwork.
-- Remove the stale Commons credit links and describe every supporting image
-- as representative artwork for assistive technology.

update public.tour_packages t
set package_data = (package_data - 'photoCredit' - 'photoCreditUrl')
  || jsonb_build_object(
    'alt',
    'AI-generated scenic illustration for ' || t.name || '; representative artwork, not a documentary photograph',
    'attractions',
    (
      select jsonb_agg(
        (attraction - 'creditUrl')
        || jsonb_build_object(
          'credit', 'AI-generated destination illustration',
          'alt', 'AI-generated illustration of ' || (attraction->>'name') || ' in ' || t.name || ', ' || t.state
        )
      )
      from jsonb_array_elements(t.package_data->'attractions') as attraction
    )
  )
where t.id in (
  'varkala',
  'kumarakom',
  'bekal',
  'thiruvananthapuram',
  'guruvayur',
  'thrissur'
);
