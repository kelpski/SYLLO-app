-- The AI quiz generator produces calculation and matching questions; allow them in storage.
alter type public.quiz_question_type add value if not exists 'calculation';
alter type public.quiz_question_type add value if not exists 'matching';
