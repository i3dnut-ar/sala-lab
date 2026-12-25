-- SALA LAB: asignar gracia a ensayos cuyo código PRO fue eliminado.
-- Al no existir ya el código, no es posible reconstruir su vencimiento original.
-- La gracia se inicia una sola vez, al detectar el registro huérfano.
create or replace function public.sala_refresh_pro_expiry()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Si se renueva/reactiva dentro de la gracia, los ensayos vuelven a quedar vigentes.
  update public.ensayos e
     set expira = null
    from public.codigos_pro c
   where e.codigo_pro = c.codigo
     and e.expira is not null
     and c.activo = true
     and (c.vencimiento is null or c.vencimiento >= current_date);

  -- Si la fecha de vencimiento ya pasó, respetar las 48 h desde el final
  -- del último día contratado. Si se revoca antes, iniciar la gracia ahora.
  update public.ensayos e
     set expira = case
       when c.vencimiento is not null and c.vencimiento < current_date
         then ((c.vencimiento + 1)::timestamp at time zone 'America/Argentina/Buenos_Aires') + interval '48 hours'
       else now() + interval '48 hours'
     end
    from public.codigos_pro c
   where e.codigo_pro = c.codigo
     and e.expira is null
     and (
       c.activo = false
       or (c.vencimiento is not null and c.vencimiento < current_date)
     );

  -- Si el código fue eliminado, iniciar 48 h desde la detección.
  -- No se reescribe una gracia ya iniciada.
  update public.ensayos e
     set expira = now() + interval '48 hours'
   where e.codigo_pro is not null
     and e.expira is null
     and not exists (
       select 1
         from public.codigos_pro c
        where c.codigo = e.codigo_pro
     );
end;
$$;

revoke all on function public.sala_refresh_pro_expiry() from public, anon, authenticated;
grant execute on function public.sala_refresh_pro_expiry() to service_role;
