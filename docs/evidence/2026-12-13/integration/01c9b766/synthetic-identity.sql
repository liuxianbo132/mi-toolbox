BEGIN; SET LOCAL lock_timeout='5s';
DO $$ BEGIN IF current_setting('mi.identity_scope',true) IS DISTINCT FROM 'approved' THEN RAISE EXCEPTION 'approval required'; END IF; END $$;
LOCK TABLE mi_stage.wechat_identity,public.members IN SHARE ROW EXCLUSIVE MODE;
CREATE TEMP TABLE incoming_identity (id text PRIMARY KEY, label text NOT NULL, digest text NOT NULL UNIQUE, existing boolean NOT NULL) ON COMMIT DROP;
INSERT INTO pg_temp.incoming_identity VALUES ('verify-approv-b',convert_from(decode('53796e7468657469632042','hex'),'UTF8'),'b6c311a5425709eef60a3c2886466d1a2ced162e6aa564c136844d1d0eee44ea',true);
DO $$ BEGIN IF EXISTS (SELECT FROM pg_temp.incoming_identity i WHERE i.existing <> EXISTS(SELECT FROM public.members m WHERE m.owner_id=i.id) OR EXISTS(SELECT FROM mi_stage.wechat_identity w WHERE (w.user_id=i.id OR w.identity_key=i.digest OR w.legacy_key=i.digest) AND (w.identity_key IS DISTINCT FROM i.digest OR w.user_id<>i.id OR w.display_name<>i.label))) THEN RAISE EXCEPTION 'identity conflict or membership mismatch'; END IF; END $$;
INSERT INTO mi_stage.wechat_identity(user_id,display_name,identity_key) SELECT id,label,digest FROM pg_temp.incoming_identity ON CONFLICT (user_id) DO NOTHING;
COMMIT;
