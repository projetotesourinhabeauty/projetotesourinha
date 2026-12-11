-- Tesourinha Beauty · as funções de gatilho da 0017 não devem aparecer como RPC na API.
-- Gatilhos continuam funcionando: o Postgres só confere EXECUTE ao criar o gatilho, não ao disparar.
revoke execute on function public.guard_booking_insert() from public, anon, authenticated;
revoke execute on function public.guard_booking_update() from public, anon, authenticated;
revoke execute on function public.guard_enrollment_insert() from public, anon, authenticated;
