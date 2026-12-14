alter table public.nudges
  add column message_format text not null default 'text' check (message_format in ('text', 'preset')),
  add column reply_format text not null default 'text' check (reply_format in ('text', 'preset'));

grant update(reply_format) on public.nudges to authenticated;
