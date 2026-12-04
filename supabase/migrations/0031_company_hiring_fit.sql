-- Hiring fit on a target company: does it hire for a line of work (role_family, e.g. "FDE"),
-- will it sponsor a work pass, and is there a way in. Set by the user's agent over MCP
-- (upsert_target_company) and filtered on the Companies page. All nullable: unassessed by default.
alter table public.sourcing_companies add column if not exists role_family text
  check (role_family is null or length(btrim(role_family)) between 1 and 40);
alter table public.sourcing_companies add column if not exists role_need text
  check (role_need is null or role_need in ('posted', 'likely', 'none'));
alter table public.sourcing_companies add column if not exists sponsor_signal text
  check (sponsor_signal is null or sponsor_signal in ('strong', 'likely', 'unlikely'));
alter table public.sourcing_companies add column if not exists route_in text
  check (route_in is null or length(route_in) <= 200);
alter table public.sourcing_companies add column if not exists fit_note text
  check (fit_note is null or length(fit_note) <= 600);
alter table public.sourcing_companies add column if not exists fit_assessed_at date;
