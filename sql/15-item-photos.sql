-- One private photo per item. The DB dump is a consistent snapshot of both.
CREATE TABLE mi_local.item_photos (
  item_id bigint PRIMARY KEY REFERENCES public.items(id) ON DELETE CASCADE,
  image bytea NOT NULL CHECK (octet_length(image) BETWEEN 4 AND 1048576
    AND substring(image FROM 1 FOR 3) = decode('ffd8ff','hex')),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE mi_local.item_photos ENABLE ROW LEVEL SECURITY;
CREATE POLICY visible_item_photo ON mi_local.item_photos FOR ALL TO authenticated
  USING (EXISTS (SELECT FROM public.items i WHERE i.id = item_id AND NOT i.is_deleted))
  WITH CHECK (EXISTS (SELECT FROM public.items i WHERE i.id = item_id AND NOT i.is_deleted));
GRANT USAGE ON SCHEMA mi_local TO authenticated;
GRANT SELECT, INSERT, UPDATE ON mi_local.item_photos TO authenticated;

CREATE FUNCTION public.read_item_photo(p_item bigint)
RETURNS text LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT replace(encode(image, 'base64'), E'\n', '')
  FROM mi_local.item_photos WHERE item_id = p_item;
$$;

CREATE FUNCTION public.save_item_photo(p_item bigint, p_image text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF NOT EXISTS (SELECT FROM public.items WHERE id = p_item AND NOT is_deleted) THEN RETURN false; END IF;
  INSERT INTO mi_local.item_photos (item_id, image) VALUES (p_item, decode(p_image,'base64'))
    ON CONFLICT (item_id) DO UPDATE SET image=EXCLUDED.image, updated_at=now();
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.read_item_photo(bigint), public.save_item_photo(bigint,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.read_item_photo(bigint), public.save_item_photo(bigint,text) TO authenticated;
