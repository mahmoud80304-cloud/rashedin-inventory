-- Run this file in Supabase SQL Editor.
create extension if not exists pgcrypto;
create table if not exists public.products(
 id uuid primary key default gen_random_uuid(),
 name text not null unique,
 unit text not null default 'قطعة',
 quantity numeric(12,2) not null default 0 check(quantity>=0),
 min_qty numeric(12,2) not null default 0 check(min_qty>=0),
 image_url text,
 created_at timestamptz not null default now()
);
create table if not exists public.stock_movements(
 id uuid primary key default gen_random_uuid(),
 product_id uuid not null references public.products(id),
 kind text not null check(kind in ('in','out','adjust')),
 quantity numeric(12,2) not null check(quantity>0),
 note text,
 created_by uuid references auth.users(id),
 created_at timestamptz not null default now()
);
alter table public.products enable row level security;
alter table public.stock_movements enable row level security;
-- Authenticated staff can use the inventory. Restrict staff roles further before production if needed.
create policy "authenticated can read products" on public.products for select to authenticated using(true);
create policy "authenticated can add products" on public.products for insert to authenticated with check(true);
create policy "authenticated can update products" on public.products for update to authenticated using(true) with check(true);
create policy "authenticated can read movements" on public.stock_movements for select to authenticated using(true);
create or replace function public.record_stock_movement(p_product_id uuid,p_kind text,p_quantity numeric,p_note text default '')
returns void language plpgsql security invoker set search_path=public as $$
declare current_qty numeric;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 if p_quantity<=0 then raise exception 'Quantity must be positive'; end if;
 select quantity into current_qty from products where id=p_product_id for update;
 if not found then raise exception 'Product not found'; end if;
 if p_kind='in' then update products set quantity=quantity+p_quantity where id=p_product_id;
 elsif p_kind='out' then
   if current_qty<p_quantity then raise exception 'Insufficient stock'; end if;
   update products set quantity=quantity-p_quantity where id=p_product_id;
 elsif p_kind='adjust' then update products set quantity=p_quantity where id=p_product_id;
 else raise exception 'Invalid movement type'; end if;
 insert into stock_movements(product_id,kind,quantity,note,created_by)
 values(p_product_id,p_kind,p_quantity,p_note,auth.uid());
end $$;
grant execute on function public.record_stock_movement(uuid,text,numeric,text) to authenticated;
create policy "authenticated can add movements through rpc" on public.stock_movements for insert to authenticated with check(created_by=auth.uid());
-- Create a private bucket for item photos; uploads and reads are limited to signed-in users.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('product-photos','product-photos',false,5242880,array['image/jpeg','image/png','image/webp'])
on conflict(id) do nothing;
create policy "staff can view item photos" on storage.objects for select to authenticated using(bucket_id='product-photos');
create policy "staff can upload item photos" on storage.objects for insert to authenticated with check(bucket_id='product-photos');
create policy "staff can update item photos" on storage.objects for update to authenticated using(bucket_id='product-photos') with check(bucket_id='product-photos');
-- Seed the 71 supplied inventory items. Re-running is safe.
insert into public.products(name) values
("خمار لبنى"),
("خمار نبيتى"),
("ش. الاتحاد"),
("ش.سفر ص"),
("ش.سفر ك"),
("ش.سفر وسط"),
("ش.شوز"),
("ش.شوز علم مصر"),
("ش.ظهر ص"),
("ش.ظهر ك"),
("ش.عمرة مقبولة"),
("ش.قنصلية"),
("ش.لاب اسود"),
("ش.نفخ اسود"),
("ش.نفخ اسود * برتقالى"),
("شنطة يد اصفر"),
("كاب ابيض"),
("كاب احمر"),
("كتيب عمره"),
("مصحف"),
("ش.شوز اسود"),
("خمار (الحياه)"),
("شمسيه"),
("ش.رجالى اسود * اورنج"),
("سجاده"),
("مصحف بالجراب"),
("ع.ش.حج"),
("جراب مصحف جديد"),
("اسكارف . برتقالي"),
("ش.حريمي رصاصي"),
("ش.حريمي اسود"),
("خمار احمر الراشدين"),
("خمار بني الراشدين"),
("علقات . الراشدين"),
("ش.رجالي اسود"),
("ش.رجالي ازرق"),
("ش.رجالي ازرق (حلمى)"),
("ش.رجالي رصاصى"),
("ش.رجالي كحلي * ابيض"),
("ش .رجالي جديده"),
("ش .حريمي جديده"),
("مصحف . قديم"),
("علقات . علم مصر"),
("احبال"),
("ش.وسط ترولي"),
("ش.نفخ جديد"),
("ش.جمارات"),
("شنط ترولي بري"),
("ش.رجالي. ام عمر"),
("ش.حريمي. ام عمر"),
("ش.شوز ايمن الغيمي"),
("ش.شوز المانخلي"),
("ش.حريمي .جديده مناخلي"),
("ش.رجالي .جديده مناخلي"),
("ش.رجالي 5 نجوم اشراف"),
("ش.رجالي.كحلي اشراف"),
("ش.رجالي.بني اشراف"),
("ش.نفخ اسود ك"),
("نتيجه"),
("بلوكات"),
("استيكار"),
("شوز ازرق"),
("شوز اسود جديد"),
("مصحف للجرابات جديد"),
("شنطة ظهر جديده"),
("شنطة باج رمضان"),
("فيست اشراف"),
("كاب برتقالي"),
("ش.كروس.رجالي شريط برتقالي"),
("ش . رجالي حلمي معدل"),
("ش . رجالي عمره مقبوله معدل"),
("ش . حريمي ب حزام برتقالي")
on conflict(name) do nothing;
