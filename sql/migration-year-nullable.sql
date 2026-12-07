-- Jalankan sekali di Supabase SQL Editor.
-- Tahun soal boleh null bila tahun sumber tidak diketahui (sebelumnya dipaksa 2000).
alter table public.question_bank alter column year drop not null;
alter table public.question_bank drop constraint if exists question_bank_year_check;
alter table public.question_bank add constraint question_bank_year_check
  check (year is null or year between 2010 and 2100);
