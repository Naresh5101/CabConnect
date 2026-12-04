update public.tour_packages
set is_published = false,
    updated_at = now()
where id in ('chettinad', 'kumarakom', 'bekal', 'hampi', 'amaravati');
