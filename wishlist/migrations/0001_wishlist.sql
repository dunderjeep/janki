-- Wishlists. A list is things wanted: by you, or by people in your contacts
-- (a list for Sam, a Christmas list for the family). It is cut into
-- collections (Kitchen, Books, Sam), and each item keeps its link, price,
-- and a picture fetched once from the link and kept here.
CREATE SCHEMA IF NOT EXISTS wishlist;

CREATE TABLE IF NOT EXISTS wishlist.lists (
  id           text PRIMARY KEY,
  owner_uid    text NOT NULL,
  title        text NOT NULL,
  notes        text NOT NULL DEFAULT '',
  -- Who it is for: the host's contact ids (janki: contacts.org headings' :ID:). None is you.
  contact_ids  text[] NOT NULL DEFAULT '{}',
  -- By when, if there is an occasion: a birthday, Christmas.
  occasion_on  date,
  sort         real NOT NULL DEFAULT 0,
  archived     boolean NOT NULL DEFAULT false,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS wishlist_lists_owner ON wishlist.lists (owner_uid);

CREATE TABLE IF NOT EXISTS wishlist.collections (
  id           text PRIMARY KEY,
  list_id      text NOT NULL REFERENCES wishlist.lists (id) ON DELETE CASCADE,
  owner_uid    text NOT NULL,
  title        text NOT NULL,
  sort         real NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS wishlist_collections_list ON wishlist.collections (list_id);

CREATE TABLE IF NOT EXISTS wishlist.items (
  id            text PRIMARY KEY,
  owner_uid     text NOT NULL,
  list_id       text NOT NULL REFERENCES wishlist.lists (id) ON DELETE CASCADE,
  -- None: not in a collection yet (shown as Unsorted).
  collection_id text REFERENCES wishlist.collections (id) ON DELETE SET NULL,
  title         text NOT NULL,
  url           text,
  -- The shop or site, from the link: "IKEA", "finn.no".
  site          text NOT NULL DEFAULT '',
  description   text NOT NULL DEFAULT '',
  notes         text NOT NULL DEFAULT '',
  price         numeric(12, 2),
  currency      text NOT NULL DEFAULT '',
  quantity      integer NOT NULL DEFAULT 1,
  -- 0 would be nice, 1 really want.
  priority      smallint NOT NULL DEFAULT 0,
  -- want, bought (got hold of, not yet given or arrived), got (have it / given).
  status        text NOT NULL DEFAULT 'want',
  -- Who this one is for, on a list for several people: a contact id.
  contact_id    text,
  image         bytea,
  image_type    text,
  -- Where the picture came from: its URL, or 'upload'.
  image_from    text,
  sort          real NOT NULL DEFAULT 0,
  added_at      timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS wishlist_items_list ON wishlist.items (list_id);
CREATE INDEX IF NOT EXISTS wishlist_items_owner ON wishlist.items (owner_uid, updated_at DESC);
