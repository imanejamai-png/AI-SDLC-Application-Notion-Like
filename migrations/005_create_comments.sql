create table comments (
  id text primary key,
  page_id text not null references pages(id) on delete cascade,
  author text not null,
  text text not null,
  created_at timestamptz not null default now()
);

create index comments_page_id_created_at_idx on comments (page_id, created_at);
