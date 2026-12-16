// Copia los proyectos y equipos de Notion a Supabase.
// Notion solo se LEE. Se ejecuta abriendo /api/sync en el navegador.
import { createFileRoute } from '@tanstack/react-router';
import { createClient } from '@supabase/supabase-js';
import { mapNotionPageToProyecto, type Proyecto } from '@/lib/notion/mapper';

async function leerNotion(token: string, databaseId: string): Promise<Proyecto[]> {
  const proyectos: Proyecto[] = [];
  let cursor: string | undefined;
  do {
    const res = await fetch(`https://api.notion.com/v1/databases/${databaseId}/query`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Notion-Version': '2022-06-28',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) }),
    });
    if (!res.ok) throw new Error(`Notion respondió ${res.status}`);
    const data = await res.json();
    proyectos.push(...(data.results ?? []).map(mapNotionPageToProyecto));
    cursor = data.has_more ? data.next_cursor : undefined;
  } while (cursor);
  return proyectos;
}

async function sincronizar() {
  const { NOTION_API_KEY, NOTION_DATABASE_ID, FROZZ_SUPABASE_URL, FROZZ_SUPABASE_SECRET_KEY } = process.env;
  const faltan = Object.entries({ NOTION_API_KEY, NOTION_DATABASE_ID, FROZZ_SUPABASE_URL, FROZZ_SUPABASE_SECRET_KEY })
    .filter(([, v]) => !v)
    .map(([k]) => k);
  if (faltan.length) throw new Error(`Faltan variables en Vercel: ${faltan.join(', ')}`);

  const db = createClient(FROZZ_SUPABASE_URL!, FROZZ_SUPABASE_SECRET_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const leidos = await leerNotion(NOTION_API_KEY!, NOTION_DATABASE_ID!);
  // Las filas sin ID Proyecto o sin Equipo no se copian.
  const validos = leidos.filter((p) => p.codigoProyecto?.trim() && p.equipo.trim());

  const ordenes = new Map<string, { codigo: string; cliente: string }>();
  for (const p of validos) {
    const codigo = p.codigoProyecto!.trim();
    ordenes.set(codigo, { codigo, cliente: p.cliente });
  }

  if (validos.length) {
    const ot = await db
      .from('ordenes_trabajo')
      .upsert([...ordenes.values()], { onConflict: 'codigo' })
      .select('id, codigo');
    if (ot.error) throw new Error(`Supabase (órdenes): ${ot.error.message}`);
    const idPorCodigo = new Map(ot.data.map((o) => [o.codigo, o.id]));

    const eq = await db.from('equipos').upsert(
      validos.map((p) => ({
        ot_id: idPorCodigo.get(p.codigoProyecto!.trim()),
        notion_page_id: p.notionPageId,
        nombre: p.equipo.trim(),
        persona_a_cargo: p.personaACargo || null,
        prioridad: p.prioridad || null,
        fecha_inicio: p.fechaInicio?.slice(0, 10) ?? null,
        fecha_entrega: p.fechaEstimadaEntrega?.slice(0, 10) ?? null,
      })),
      { onConflict: 'notion_page_id' },
    );
    if (eq.error) throw new Error(`Supabase (equipos): ${eq.error.message}`);
  }

  return {
    ok: true,
    filas_en_notion: leidos.length,
    equipos_copiados: validos.length,
    ordenes: ordenes.size,
    filas_omitidas: leidos.length - validos.length,
  };
}

export const Route = createFileRoute('/api/sync')({
  server: {
    handlers: {
      GET: async () => {
        try {
          return Response.json(await sincronizar(), { headers: { 'Cache-Control': 'no-store' } });
        } catch (error: any) {
          console.error('Error al sincronizar:', error);
          return Response.json({ ok: false, error: error.message }, { status: 500 });
        }
      },
    },
  },
});