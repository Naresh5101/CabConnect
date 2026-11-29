update public.admin_pricing_rules
set rules = rules || jsonb_build_object(
  'vehicles',
  rules->'vehicles' || jsonb_build_object(
    'dzire',
    rules->'vehicles'->'dzire' || jsonb_build_object(
      'outstationOneWayPerKm', 15,
      'driverAllowancePerDay', 500,
      'localPackages',
      (rules->'vehicles'->'dzire'->'localPackages') || jsonb_build_object('12', 3200)
    ),
    'ertiga',
    rules->'vehicles'->'ertiga' || jsonb_build_object(
      'outstationOneWayPerKm', 20,
      'outstationRoundTripPerKm', 19,
      'driverAllowancePerDay', 600,
      'localPackages',
      (rules->'vehicles'->'ertiga'->'localPackages') || jsonb_build_object('8', 3300)
    )
  )
)
where id = 'default'
  and rules #>> '{vehicles,dzire,outstationOneWayPerKm}' = '16'
  and rules #>> '{vehicles,dzire,driverAllowancePerDay}' = '300'
  and rules #>> '{vehicles,dzire,localPackages,12}' = '3300'
  and rules #>> '{vehicles,ertiga,outstationOneWayPerKm}' = '19'
  and rules #>> '{vehicles,ertiga,outstationRoundTripPerKm}' = '17'
  and rules #>> '{vehicles,ertiga,driverAllowancePerDay}' = '400'
  and rules #>> '{vehicles,ertiga,localPackages,8}' = '3400';
