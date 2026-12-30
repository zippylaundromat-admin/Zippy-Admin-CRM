SET LOCAL lock_timeout='5s';
DO $lock$ DECLARE t record; BEGIN
 IF (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','private') AND c.relkind IN ('r','p'))<>51 THEN RAISE EXCEPTION 'Application table count changed since audit'; END IF;
 FOR t IN SELECT c.oid::regclass AS name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','private') AND c.relkind IN ('r','p') ORDER BY n.nspname,c.relname LOOP EXECUTE format('LOCK TABLE %s IN ACCESS EXCLUSIVE MODE',t.name); END LOOP;
END $lock$;
CREATE TEMP TABLE simplification_tables AS SELECT c.oid AS relid,n.nspname AS schema_name,c.relname AS original_name,c.relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','private') AND c.relkind IN ('r','p');
CREATE TEMP TABLE simplification_rows(relid oid,id uuid,data jsonb);
DO $copy$ DECLARE t record; BEGIN FOR t IN SELECT * FROM simplification_tables LOOP EXECUTE format('INSERT INTO simplification_rows SELECT %s,id,to_jsonb(t) FROM %s t',t.relid,t.relid::regclass); END LOOP; END $copy$;
CREATE TEMP TABLE simplification_policies AS SELECT * FROM pg_policies WHERE schemaname IN ('public','private','storage');
CREATE TEMP TABLE simplification_functions AS SELECT p.oid, p.proowner,p.proacl,p.prosecdef,p.proconfig FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('public','private') AND p.prokind='f';
CREATE TEMP TABLE simplification_buckets AS SELECT to_jsonb(b) AS data FROM storage.buckets b;
