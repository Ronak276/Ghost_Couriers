-- Ghost Couriers Supabase Schema & Seed Data
-- Run this in the Supabase SQL Editor for project dpaphoqdmimecckohkiq

-- 1. Restaurants
create table if not exists public.restaurants (
  id text primary key,
  name text not null,
  cuisine text not null,
  description text not null,
  image text not null,
  minutes text not null,
  hours text not null,
  days integer[] not null default '{0,1,2,3,4,5,6}',
  opens numeric not null default 9,
  closes numeric not null default 21,
  is_online boolean not null default true,
  created_at timestamptz not null default now()
);

-- 2. Menu Items
create table if not exists public.menu_items (
  id uuid primary key default gen_random_uuid(),
  restaurant_id text not null references public.restaurants(id) on delete cascade,
  name text not null,
  price integer not null check (price > 0),
  category text not null default 'Mains',
  available boolean not null default true,
  created_at timestamptz not null default now(),
  unique (restaurant_id, name)
);

-- 3. Orders
create table if not exists public.orders (
  id text primary key,
  client_id text,
  items jsonb not null,
  total integer not null,
  tip integer not null default 0,
  address jsonb not null,
  email text,
  payment_method text,
  restaurant_stage text not null default 'new' check (restaurant_stage in ('new', 'preparing', 'ready', 'completed', 'rejected')),
  courier_stage text not null default 'offered' check (courier_stage in ('offered', 'to_pickup', 'picked_up', 'delivered')),
  shipday_order_id bigint,
  shipday_status text,
  tracking_url text,
  courier_name text,
  courier_phone text,
  created_at bigint not null
);

-- Additive Shipday columns for existing deployments
alter table public.orders add column if not exists shipday_order_id bigint;
alter table public.orders add column if not exists shipday_status text;
alter table public.orders add column if not exists tracking_url text;
alter table public.orders add column if not exists courier_name text;
alter table public.orders add column if not exists courier_phone text;

-- 3b. Customer Sessions (addresses, favorites, hidden restaurants, cart, preferences)
create table if not exists public.customer_sessions (
  client_id text primary key,
  address jsonb,
  saved_addresses jsonb not null default '[]'::jsonb,
  favorites text[] not null default '{}',
  hidden_restaurants text[] not null default '{}',
  cart jsonb not null default '[]'::jsonb,
  onboarded boolean not null default false,
  notifications boolean not null default false,
  updated_at timestamptz not null default now()
);

-- 4. Courier Profiles
create table if not exists public.courier_profiles (
  id text primary key default 'default-courier',
  name text not null,
  phone text not null,
  vehicle text not null check (vehicle in ('Bike / Scooter', 'Bicycle', 'Car')),
  plate text not null,
  verified boolean not null default true,
  is_online boolean not null default true,
  updated_at timestamptz not null default now()
);

-- 5. Payout Methods
create table if not exists public.payout_methods (
  id text primary key,
  kind text not null check (kind in ('bank', 'upi')),
  label text not null,
  detail text not null,
  created_at timestamptz not null default now()
);

-- 6. Payout Records
create table if not exists public.payout_records (
  id text primary key,
  role text not null check (role in ('restaurant', 'courier')),
  amount integer not null check (amount > 0),
  method text not null,
  status text not null default 'Settled' check (status in ('Settled', 'Processing')),
  created_at bigint not null
);

-- Enable Row Level Security
alter table public.restaurants enable row level security;
alter table public.menu_items enable row level security;
alter table public.orders enable row level security;
alter table public.customer_sessions enable row level security;
alter table public.courier_profiles enable row level security;
alter table public.payout_methods enable row level security;
alter table public.payout_records enable row level security;

-- Demo RLS Policies (open for prototype anon access; tighten for production auth)
drop policy if exists "Allow public read restaurants" on public.restaurants;
create policy "Allow public read restaurants" on public.restaurants for select using (true);
drop policy if exists "Allow public update restaurants" on public.restaurants;
create policy "Allow public update restaurants" on public.restaurants for update using (true);

drop policy if exists "Allow public all menu_items" on public.menu_items;
create policy "Allow public all menu_items" on public.menu_items for all using (true) with check (true);

drop policy if exists "Allow public all orders" on public.orders;
create policy "Allow public all orders" on public.orders for all using (true) with check (true);

drop policy if exists "Allow public all customer_sessions" on public.customer_sessions;
create policy "Allow public all customer_sessions" on public.customer_sessions for all using (true) with check (true);

drop policy if exists "Allow public all courier_profiles" on public.courier_profiles;
create policy "Allow public all courier_profiles" on public.courier_profiles for all using (true) with check (true);

drop policy if exists "Allow public all payout_methods" on public.payout_methods;
create policy "Allow public all payout_methods" on public.payout_methods for all using (true) with check (true);

drop policy if exists "Allow public all payout_records" on public.payout_records;
create policy "Allow public all payout_records" on public.payout_records for all using (true) with check (true);

-- Seed Denver Restaurants
insert into public.restaurants (id, name, cuisine, description, image, minutes, hours, days, opens, closes) values
  ('watercourse', 'Watercourse Foods', 'Brunch', 'Plant-based brunch and comfort food', 'brunch', '25–40', 'Tue–Sun 11 AM–8 PM', '{0,2,3,4,5,6}', 11, 20),
  ('city', 'City, O’ City', 'Burgers', 'Vegetarian pizza, comfort food and cocktails', 'burger', '25–40', 'Daily 9 AM–10 PM', '{0,1,2,3,4,5,6}', 9, 22),
  ('bourbon', 'Bourbon Grill', 'Bowls', 'Flame-grilled chicken & Cajun bowls', 'chicken', '20–35', 'Daily 12 PM–9 PM', '{0,1,2,3,4,5,6}', 12, 21),
  ('poke', 'Poke Club', 'Bowls', 'Hawaiian-style poke & rice bowls', 'poke', '20–35', 'Mon–Fri 11 AM–9 PM · Sat noon–9 PM', '{1,2,3,4,5,6}', 11, 21),
  ('pit', 'Pit Fiend Barbecue', 'BBQ', 'Texas-style smoked barbecue', 'bbq', '30–45', 'Daily 12 PM–8 PM', '{0,1,2,3,4,5,6}', 12, 20),
  ('sub', 'Sub Culture', 'Sandwiches', 'Stacked gourmet subs & sandwiches', 'sandwich', '20–35', 'Mon–Thu 11 AM–3 PM · Fri–Sun 11 AM–6 PM', '{0,1,2,3,4,5,6}', 11, 15),
  ('stowaway', 'Stowaway Kitchen', 'Brunch', 'Globally inspired brunch & coffee', 'brunch', '25–40', 'Thu–Mon 8 AM–2 PM', '{0,1,4,5,6}', 8, 14),
  ('mint', 'Mint Indian Restaurant', 'Indian', 'Classic curries, tandoori & naan', 'curry', '30–45', 'Daily 11 AM–9:30 PM', '{0,1,2,3,4,5,6}', 11, 21.5),
  ('corner', 'The Corner Beet', 'Bowls', 'Plant-based café with fresh juices and smoothie bowls', 'poke', '20–35', 'Daily 8 AM–3 PM', '{0,1,2,3,4,5,6}', 8, 15),
  ('brooklyn', 'Brooklyn’s Finest Pizza', 'Pizza', 'New York-style pizza by the slice', 'pizza', '25–40', 'Mon–Thu 3–9 PM · Fri 3–11 PM · Sat 10 AM–11 PM · Sun 10 AM–9 PM', '{0,1,2,3,4,5,6}', 15, 21),
  ('jelly', 'Jelly', 'Brunch', 'Scratch-made breakfast & brunch', 'brunch', '25–40', 'Mon–Fri 7 AM–2 PM · Sat–Sun 7 AM–3 PM', '{0,1,2,3,4,5,6}', 7, 14),
  ('izzio', 'Izzio Bakery & Café', 'Sandwiches', 'Artisan breads & café sandwiches', 'sandwich', '20–35', 'Daily 8 AM–9 PM', '{0,1,2,3,4,5,6}', 8, 21)
on conflict (id) do nothing;

-- Seed Menu Items
insert into public.menu_items (restaurant_id, name, price, category) values
  ('watercourse', 'Avocado Toast', 1295, 'Mains'),
  ('watercourse', 'Breakfast Bowl', 1495, 'Mains'),
  ('city', 'Veggie Burger', 1595, 'Mains'),
  ('city', 'House Pizza', 1795, 'Mains'),
  ('bourbon', 'Bourbon Chicken Bowl', 1395, 'Mains'),
  ('bourbon', 'Cajun Rice Bowl', 1195, 'Mains'),
  ('poke', 'Salmon Poke Bowl', 1595, 'Mains'),
  ('poke', 'Tofu Poke Bowl', 1395, 'Mains'),
  ('pit', 'Smoked Brisket Plate', 2195, 'Mains'),
  ('pit', 'Pulled Pork Sandwich', 1495, 'Mains'),
  ('sub', 'Italian Sub', 1395, 'Mains'),
  ('sub', 'Veggie Sub', 1195, 'Mains'),
  ('stowaway', 'Breakfast Toast', 1495, 'Mains'),
  ('stowaway', 'Coffee', 495, 'Drinks'),
  ('mint', 'Chicken Tikka Masala', 1695, 'Mains'),
  ('mint', 'Garlic Naan', 395, 'Sides'),
  ('corner', 'Green Bowl', 1395, 'Mains'),
  ('corner', 'Fresh Juice', 695, 'Drinks'),
  ('brooklyn', 'Pepperoni Pizza', 1895, 'Mains'),
  ('brooklyn', 'Margherita Pizza', 1695, 'Mains'),
  ('jelly', 'Eggs & Toast', 1395, 'Mains'),
  ('jelly', 'Breakfast Potatoes', 595, 'Sides'),
  ('izzio', 'Café Sandwich', 1295, 'Mains'),
  ('izzio', 'Butter Croissant', 495, 'Sides')
on conflict (restaurant_id, name) do nothing;

-- Seed Default Courier Profile & Payout Methods
insert into public.courier_profiles (id, name, phone, vehicle, plate, verified, is_online) values
  ('default-courier', 'Alex M.', '+1 (720) 555-0194', 'Bike / Scooter', 'CO-4829', true, true)
on conflict (id) do nothing;

insert into public.payout_methods (id, kind, label, detail) values
  ('bank-1', 'bank', 'Chase Business •••• 4821', 'Bank account · Instant transfer'),
  ('upi-1', 'upi', 'ghost.partner@okaxis', 'UPI ID · Zero fee')
on conflict (id) do nothing;
