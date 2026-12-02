BEGIN;

ALTER TABLE public.user_profiles DROP CONSTRAINT user_profiles_membership_check;
ALTER TABLE public.user_profiles ADD CONSTRAINT user_profiles_membership_check
  CHECK (membership IN ('new','confirm','pending','active','declined','held','removed'));

CREATE OR REPLACE FUNCTION begin_membership(choice text,manager_id uuid DEFAULT NULL,join_code text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE me user_profiles; target uuid; allocated text;
BEGIN
 SELECT * INTO STRICT me FROM user_profiles WHERE id=auth.uid() FOR UPDATE;
 IF me.membership IN ('confirm','pending','active','held') THEN RETURN; END IF;
 IF choice='manager' THEN target:=me.id;
 ELSIF choice='staff' THEN
   SELECT team_id INTO target FROM user_profiles WHERE id=manager_id AND role='manager' AND membership='active';
   IF target IS NULL OR NOT EXISTS(SELECT FROM user_profiles WHERE team_id=target AND membership='active' AND member_code=join_code)
   THEN RAISE EXCEPTION 'Select an active manager and enter a current code from their team'; END IF;
 ELSE RAISE EXCEPTION 'Choose Manager or Staff'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(target::text,0));
 SELECT lpad(n::text,4,'0') INTO allocated FROM generate_series(0,9999) n
 WHERE NOT EXISTS(SELECT FROM user_profiles WHERE team_id=target AND member_code=lpad(n::text,4,'0'))
 ORDER BY random() LIMIT 1;
 IF allocated IS NULL THEN RAISE EXCEPTION 'All four-digit codes in this team are in use'; END IF;
 UPDATE user_profiles SET team_id=target,member_code=allocated,role=choice,
  requested_manager=CASE WHEN choice='staff' THEN manager_id END,
  membership=CASE WHEN choice='staff' THEN 'pending' ELSE 'confirm' END WHERE id=me.id;
END $$;

CREATE FUNCTION public.manage_staff(member_id uuid, expected_code text, action text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE workspace uuid;
BEGIN
  SELECT team_id INTO workspace FROM user_profiles
    WHERE id=auth.uid() AND role='manager' AND membership='active' FOR SHARE;
  IF workspace IS NULL THEN RAISE EXCEPTION 'Active manager access required'; END IF;
  IF action IS NULL OR action NOT IN ('hold','resume','remove') THEN RAISE EXCEPTION 'Unknown staff action'; END IF;

  UPDATE user_profiles SET
    membership=CASE action WHEN 'hold' THEN 'held' WHEN 'resume' THEN 'active' ELSE 'removed' END,
    team_id=CASE WHEN action='remove' THEN NULL ELSE team_id END,
    member_code=CASE WHEN action='remove' THEN NULL ELSE member_code END,
    requested_manager=CASE WHEN action='remove' THEN NULL ELSE requested_manager END
  WHERE id=member_id AND team_id=workspace AND role='staff' AND member_code=expected_code
    AND ((membership='active' AND action IN ('hold','remove')) OR
         (membership='held' AND action IN ('resume','remove')));
  IF NOT FOUND THEN RAISE EXCEPTION 'Staff membership changed. Refresh the staff list.'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.manage_staff(uuid,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.manage_staff(uuid,text,text) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
