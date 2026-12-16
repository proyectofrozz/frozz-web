// Pantalla de los operarios: cada estación ve lo programado para hoy.
// Sin usuario. El navegador no recibe llaves: todo pasa por el servidor.
import { useEffect, useState } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { createClient } from '@supabase/supabase-js';

const ESTACIONES = [
  'Diseño', 'Corte', 'Doblez', 'Soldadura', 'Pintura', 'Ensamblaje', 'Refrigeración', 'Eléctrica',
];

type Tarea = {
  id: string; titulo: string | null; avance: number; link_planos: string | null;
  indicaciones: string | null; observaciones: string | null;
  equipos: { nombre: string; ordenes_trabajo: { codigo: string } };
};

const hoyBogota = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());

// ---------- Servidor ----------
async function atender(request: Request) {
  const url = process.env.FROZZ_SUPABASE_URL;
  const key = process.env.FROZZ_SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error('Faltan las variables de Supabase en Vercel');
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const body: any = await request.json().catch(() => ({}));

  if (body.accion === 'lista') {
    if (!ESTACIONES.includes(body.estacion)) return Response.json({ error: 'Estación desconocida' }, { status: 400 });
    const { data, error } = await db
      .from('piezas')
      .select('id, titulo, avance, link_planos, indicaciones, observaciones, equipos(nombre, ordenes_trabajo(codigo))')
      .eq('estacion', body.estacion)
      .eq('aplica', true)
      .lt('avance', 100)
      .lte('fecha_programada', hoyBogota())
      .order('fecha_programada')
      .order('creada_en');
    if (error) throw new Error(error.message);
    return Response.json({ tareas: data });
  }

  if (body.accion === 'reportar') {
    if (!Number.isInteger(body.avance) || body.avance < 0 || body.avance > 100) {
      return Response.json({ error: 'El avance debe estar entre 0 y 100' }, { status: 400 });
    }
    // Solo se puede reportar lo que está programado y sin terminar.
    const { data, error } = await db
      .from('piezas')
      .update({ avance: body.avance, observaciones: String(body.observaciones ?? '').trim().slice(0, 1000) || null })
      .eq('id', body.id)
      .eq('aplica', true)
      .lt('avance', 100)
      .lte('fecha_programada', hoyBogota())
      .select('id');
    if (error) throw new Error(error.message);
    if (!data.length) return Response.json({ error: 'Esta tarea ya no está en la lista' }, { status: 409 });
    return Response.json({ ok: true });
  }

  return Response.json({ error: 'Acción desconocida' }, { status: 400 });
}

export const Route = createFileRoute('/estacion')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          return await atender(request);
        } catch (error: any) {
          console.error('Error en estación:', error);
          return Response.json({ error: error.message }, { status: 500 });
        }
      },
    },
  },
  component: Estacion,
});

// ---------- Pantalla ----------
const caja = 'rounded-2xl border border-border bg-card p-4';
const boton = 'rounded-xl bg-primary px-5 py-3 font-bold text-primary-foreground disabled:opacity-50';
const botonSuave = 'rounded-xl border border-border bg-card px-5 py-3 font-bold';

async function pedir(cuerpo: object) {
  const res = await fetch('/estacion', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(cuerpo),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? 'No se pudo completar');
  return json;
}

function Estacion() {
  const [estacion, setEstacion] = useState<string | null>(null);
  const [tareas, setTareas] = useState<Tarea[] | null>(null);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');

  async function cargar(e: string) {
    try {
      const r = await pedir({ accion: 'lista', estacion: e });
      setTareas(r.tareas);
      setError('');
    } catch (err: any) {
      setError(err.message);
    }
  }

  // Cada tableta recuerda su estación.
  useEffect(() => {
    try {
      const e = localStorage.getItem('frozz-estacion');
      if (e && ESTACIONES.includes(e)) setEstacion(e);
    } catch { /* sin almacenamiento */ }
  }, []);

  useEffect(() => {
    if (!estacion) return;
    setTareas(null);
    cargar(estacion);
    const id = setInterval(() => cargar(estacion), 30000);
    return () => clearInterval(id);
  }, [estacion]);

  function elegir(e: string | null) {
    setEstacion(e);
    setAviso('');
    setError('');
    try {
      if (e) localStorage.setItem('frozz-estacion', e);
      else localStorage.removeItem('frozz-estacion');
    } catch { /* sin almacenamiento */ }
  }

  return (
    <main className="min-h-screen bg-background p-4 text-foreground">
      <div className="mx-auto max-w-3xl space-y-4">
        <header className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-black">{estacion ? `Estación ${estacion}` : '¿En qué estación estás?'}</h1>
          <div className="flex gap-2">
            {estacion && <button className={botonSuave} onClick={() => elegir(null)}>Cambiar estación</button>}
            <a href="/" className={botonSuave}>Volver</a>
          </div>
        </header>

        {!estacion && (
          <div className="grid grid-cols-2 gap-3">
            {ESTACIONES.map((e) => (
              <button key={e} className={`${botonSuave} !py-8 text-lg`} onClick={() => elegir(e)}>{e}</button>
            ))}
          </div>
        )}

        {error && <p className="font-semibold text-red-600">{error}</p>}
        {aviso && <p className="font-semibold text-green-600">{aviso}</p>}
        {estacion && !tareas && !error && <p>Cargando...</p>}
        {estacion && tareas?.length === 0 && <p className={caja}>No hay tareas programadas para hoy.</p>}

        {estacion && tareas?.map((t) => (
          <Ficha
            key={t.id}
            tarea={t}
            reportar={async (avance, observaciones) => {
              setAviso('');
              try {
                await pedir({ accion: 'reportar', id: t.id, avance, observaciones });
                await cargar(estacion);
                setAviso(avance === 100 ? 'Pieza terminada' : 'Avance guardado');
              } catch (err: any) {
                setError(err.message);
              }
            }}
          />
        ))}
      </div>
    </main>
  );
}

function Ficha({ tarea, reportar }: { tarea: Tarea; reportar: (avance: number, obs: string) => Promise<void> }) {
  const [avance, setAvance] = useState(tarea.avance);
  const [obs, setObs] = useState(tarea.observaciones ?? '');
  const [confirmar, setConfirmar] = useState(false);
  const [ocupado, setOcupado] = useState(false);

  async function enviar(valor: number) {
    setOcupado(true);
    await reportar(valor, obs);
    setOcupado(false);
    setConfirmar(false);
  }

  return (
    <article className={`${caja} space-y-3`}>
      <div>
        <div className="text-sm font-bold text-muted-foreground">{tarea.equipos.ordenes_trabajo.codigo}</div>
        <h2 className="text-xl font-black">{tarea.equipos.nombre}{tarea.titulo ? ` · ${tarea.titulo}` : ''}</h2>
      </div>
      {tarea.indicaciones && <p className="whitespace-pre-wrap">{tarea.indicaciones}</p>}
      {tarea.link_planos && (
        <a href={tarea.link_planos} target="_blank" rel="noreferrer" className={`${botonSuave} inline-block`}>Abrir planos</a>
      )}
      <label className="block font-bold">
        Avance: {avance}%
        <input type="range" min={0} max={95} step={5} value={avance} onChange={(e) => setAvance(Number(e.target.value))} className="w-full" />
      </label>
      <textarea value={obs} onChange={(e) => setObs(e.target.value)} rows={2} placeholder="Observaciones" className="w-full rounded-lg border border-border bg-background px-3 py-2" />
      <div className="flex flex-wrap gap-2">
        <button className={botonSuave} disabled={ocupado} onClick={() => enviar(avance)}>Guardar avance</button>
        <button className={boton} disabled={ocupado} onClick={() => (confirmar ? enviar(100) : setConfirmar(true))}>
          {confirmar ? 'Toca otra vez para confirmar' : 'Marcar como terminada'}
        </button>
      </div>
    </article>
  );
}