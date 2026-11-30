ALTER TABLE "products" ADD COLUMN "page_photo" text;--> statement-breakpoint
-- The loose-leaf tea photo leads the product page for the teas that have one
-- (cards keep the pack). Set only where that exact photo is still among the
-- product's photos, so a photo replaced in the admin since is left alone.
UPDATE "products" p SET "page_photo" = v.photo
FROM (VALUES
  ('first-flush', '/products/first-flush-pile.webp'),
  ('golden-needle', '/products/golden-needle-pile.webp'),
  ('green-tea', '/uploads/products/mwexvpky71b9e7dcf43c.webp'),
  ('pan-roasted', '/products/pan-roasted-pile.webp'),
  ('silver-needle', '/products/silver-needle-pile.webp'),
  ('white-tea', '/uploads/products/mwexxqyof540130981d2.webp'),
  ('autumn-flush', '/uploads/products/mwexjaxw72698097cf90.webp')
) AS v(slug, photo)
WHERE p."slug" = v.slug AND p."page_photo" IS NULL AND (p."image_src" = v.photo OR p."images" @> jsonb_build_array(v.photo));
