-- The owner adds approved mappings explicitly. A clean database needs no legacy table.
CREATE SCHEMA IF NOT EXISTS mi_stage;

CREATE TABLE IF NOT EXISTS mi_stage.wechat_identity (
  identity_key text UNIQUE CHECK (identity_key ~ '^[0-9a-f]{64}$'),
  legacy_key text UNIQUE CHECK (legacy_key ~ '^[0-9a-f]{64}$'),
  user_id text PRIMARY KEY CHECK (btrim(user_id) <> '' AND user_id NOT LIKE 'mi-local-%'),
  display_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (identity_key IS NOT NULL OR legacy_key IS NOT NULL),
  CHECK (identity_key <> legacy_key)
);

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'mi_local_wechat') THEN
    CREATE ROLE mi_local_wechat LOGIN NOINHERIT;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION mi_stage.bind_wechat_identity(current_key text, approved_legacy_key text)
RETURNS TABLE (user_id text, display_name text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  candidate mi_stage.wechat_identity%ROWTYPE;
  matched mi_stage.wechat_identity%ROWTYPE;
BEGIN
  IF current_key IS NULL OR current_key !~ '^[0-9a-f]{64}$'
     OR approved_legacy_key IS NULL OR approved_legacy_key !~ '^[0-9a-f]{64}$'
     OR current_key = approved_legacy_key THEN
    RETURN;
  END IF;

  FOR candidate IN
    SELECT i.* FROM mi_stage.wechat_identity i
    WHERE i.identity_key = current_key OR i.legacy_key = approved_legacy_key
    ORDER BY i.user_id FOR UPDATE
  LOOP
    IF matched.user_id IS NOT NULL THEN
      RETURN;
    END IF;
    matched := candidate;
  END LOOP;

  IF matched.user_id IS NULL
     OR (matched.legacy_key IS NOT NULL AND matched.legacy_key <> approved_legacy_key)
     OR (matched.identity_key IS NOT NULL AND matched.identity_key <> current_key) THEN
    RETURN;
  END IF;

  IF matched.identity_key IS NULL THEN
    BEGIN
      UPDATE mi_stage.wechat_identity i
      SET identity_key = current_key
      WHERE i.user_id = matched.user_id
      RETURNING i.* INTO matched;
    EXCEPTION WHEN unique_violation THEN
      RETURN;
    END;
  END IF;

  RETURN QUERY SELECT matched.user_id, matched.display_name;
END;
$$;

REVOKE ALL ON FUNCTION mi_stage.bind_wechat_identity(text, text) FROM PUBLIC;
GRANT USAGE ON SCHEMA mi_stage TO mi_local_wechat;
GRANT EXECUTE ON FUNCTION mi_stage.bind_wechat_identity(text, text) TO mi_local_wechat;
