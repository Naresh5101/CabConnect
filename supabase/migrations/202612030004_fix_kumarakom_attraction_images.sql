-- The Kumarakom seed paired attraction names with the wrong image files.
-- Point each attraction at the matching AI-generated illustration.

update public.tour_packages
set package_data = jsonb_set(
  package_data,
  '{attractions}',
  (
    select jsonb_agg(
      jsonb_set(
        attraction,
        '{image}',
        to_jsonb(
          case attraction->>'name'
            when 'Kumarakom Bird Sanctuary' then '/tours/generated/attractions/kumarakom-bird-sanctuary.jpg'
            when 'Vembanad Lake' then '/tours/generated/attractions/kumarakom-vembanad-lake.jpg'
            when 'Kumarakom backwaters' then '/tours/generated/attractions/kumarakom-backwaters.jpg'
            when 'Aruvikkuzhi Waterfalls' then '/tours/generated/attractions/kumarakom-aruvikkuzhi-falls.jpg'
            else attraction->>'image'
          end
        )
      )
      order by ordinality
    )
    from jsonb_array_elements(package_data->'attractions') with ordinality as entries(attraction, ordinality)
  )
)
where id = 'kumarakom';
