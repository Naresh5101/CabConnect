-- Add customer booking lifecycle choices while retaining existing statuses for older requests.
alter table public.customer_requests
  drop constraint if exists customer_requests_status_check;

alter table public.customer_requests
  add constraint customer_requests_status_check
  check (status in (
    'New',
    'Reviewing',
    'Quoted',
    'Contacted',
    'On hold',
    'Approved',
    'Cancelled',
    'Confirmed',
    'Rejected',
    'Completed'
  ));
