-- Disposable local-only test roster.
-- The schema migration seeds exam subjects and the quiz settings singleton.

insert into public.student_roster (
  student_id_number,
  full_name,
  sex,
  grade_level,
  section,
  active
) values
  ('LOCAL-G7-001', 'Local Test Student 7 Salazar', 'F', '7', 'salazar', true),
  ('LOCAL-G8-001', 'Local Test Student 8 Cuachon', 'M', '8', 'cuachon', true),
  ('LOCAL-G9-001', 'Local Test Student 9 Aguas', 'F', '9', 'aguas', true),
  ('LOCAL-G9-TLE-001', 'Local Test Student 9 TLE Laogan', 'M', '9', 'laogan', true),
  ('LOCAL-G10-001', 'Local Test Student 10 Capili', 'F', '10', 'capili', true),
  ('LOCAL-G11-001', 'Local Test Student 11 Academics', 'M', '11', 'academics', true),
  ('LOCAL-G12-001', 'Local Test Student 12 HUMSS', 'F', '12', 'humss', true)
on conflict (student_id_number) do update
set
  full_name = excluded.full_name,
  sex = excluded.sex,
  grade_level = excluded.grade_level,
  section = excluded.section,
  active = excluded.active,
  updated_at = now();
