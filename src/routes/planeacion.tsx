// Pantalla del ingeniero: "¿Qué se hace hoy?"
// La página (abajo) y su servidor (POST) viven en este mismo archivo.
// El navegador nunca recibe las llaves: todo pasa por el servidor.
import { useEffect, useState } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { createClient } from '@supabase/supabase-js';

const ESTACIONES = [
  'Diseño', 'Corte', 'Doblez', 'Soldadura', 'Pintura', 'Ensamblaje', 'Refrigeración', 'Eléctrica',
];

type Orden = { id: string; codigo: string; cliente: string };
type Equipo = {
  id: string; ot_id: string; nombre: string; persona_a_cargo: string | null;
  prioridad: string | null; fecha_inicio: string | null;
  fecha_entrega: string | null; avance_general: number;
};
type Pieza = {
  id: string; equipo_id: string; estacion: string; titulo: string | null; es_adicional: boolean;
  aplica: boolean; avance: number; fecha_programada: string | null; link_planos: string | null;
  indicaciones: string | null; observaciones: string | null;
};
type Datos = { ordenes: Orden[]; equipos: Equipo[]; piezas: Pieza[] };

const hoyBogota = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());

// Las fechas sin hora se muestran tal cual, sin correrse un día.
const fecha = (f: string | null) =>
  f ? new Date(`${f}T00:00:00Z`).toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : 'Sin fecha';

// ---------- Servidor ----------
function crearCliente() {
  const url = process.env.FROZZ_SUPABASE_URL;
  const key = process.env.FROZZ_SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error('Faltan las variables de Supabase en Vercel');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function leerTodo(db: ReturnType<typeof crearCliente>, tabla: string, orden: string) {
  const filas: any[] = [];
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await db.from(tabla).select('*').order(orden).order('id').range(desde, desde + 999);
    if (error) throw new Error(error.message);
    filas.push(...data);
    if (data.length < 1000) return filas;
  }
}

async function atender(request: Request) {
  const body: any = await request.json().catch(() => ({}));

  if (body.accion === 'entrar') {
    // Cliente aparte: iniciar sesión no debe cambiar los permisos del de datos.
    const { data, error } = await crearCliente().auth.signInWithPassword({
      email: String(body.correo ?? ''),
      password: String(body.clave ?? ''),
    });
    if (error || !data.session) return Response.json({ error: 'Correo o clave incorrectos' }, { status: 401 });
    return Response.json({ token: data.session.access_token });
  }

  const db = crearCliente();
  const token = request.headers.get('authorization')?.replace(/^Bearer /, '');
  const usuario = token ? await db.auth.getUser(token) : null;
  if (!usuario?.data.user) return Response.json({ error: 'Vuelve a iniciar sesión' }, { status: 401 });

  if (body.accion === 'datos') {
    const [ordenes, equipos, piezas] = await Promise.all([
      leerTodo(db, 'ordenes_trabajo', 'codigo'),
      leerTodo(db, 'equipos_avance', 'nombre'),
      leerTodo(db, 'piezas', 'creada_en'),
    ]);
    return Response.json({ ordenes, equipos, piezas });
  }

  if (body.accion === 'guardar') {
    const c = body.cambios ?? {};
    const cambios: Record<string, unknown> = {};
    if (typeof c.aplica === 'boolean') cambios.aplica = c.aplica;
    if (Number.isInteger(c.avance) && c.avance >= 0 && c.avance <= 100) cambios.avance = c.avance;
    if (c.fecha_programada === null || /^\d{4}-\d{2}-\d{2}$/.test(c.fecha_programada ?? '')) {
      cambios.fecha_programada = c.fecha_programada;
    }
    if (typeof c.indicaciones === 'string') cambios.indicaciones = c.indicaciones.trim() || null;
    if (typeof c.link_planos === 'string') {
      const link = c.link_planos.trim();
      if (link && !/^https?:\/\//i.test(link)) {
        return Response.json({ error: 'El enlace de planos debe empezar por http:// o https://' }, { status: 400 });
      }
      cambios.link_planos = link || null;
    }
    const { error } = await db.from('piezas').update(cambios).eq('id', body.id);
    if (error) throw new Error(error.message);
    return Response.json({ ok: true });
  }

  if (body.accion === 'adicional') {
    const titulo = String(body.titulo ?? '').trim();
    if (!titulo || !ESTACIONES.includes(body.estacion)) {
      return Response.json({ error: 'Escribe la tarea y elige la estación' }, { status: 400 });
    }
    const { error } = await db.from('piezas').insert({
      equipo_id: body.equipo_id, estacion: body.estacion, titulo, es_adicional: true,
    });
    if (error) throw new Error(error.message);
    return Response.json({ ok: true });
  }

  return Response.json({ error: 'Acción desconocida' }, { status: 400 });
}

export const Route = createFileRoute('/planeacion')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          return await atender(request);
        } catch (error: any) {
          console.error('Error en planeación:', error);
          return Response.json({ error: error.message }, { status: 500 });
        }
      },
    },
  },
  component: Planeacion,
});

// ---------- Pantalla ----------
const caja = 'rounded-2xl border border-border bg-card p-4';
const campo = 'w-full rounded-lg border border-border bg-background px-3 py-2 text-sm';
const boton = 'rounded-lg bg-primary px-4 py-2 text-sm font-bold text-primary-foreground disabled:opacity-50';
const botonSuave = 'rounded-lg border border-border px-4 py-2 text-sm font-bold';

function Planeacion() {
  const [token, setToken] = useState<string | null>(null);
  const [datos, setDatos] = useState<Datos | null>(null);
  const [pestana, setPestana] = useState<'hoy' | 'resultados'>('hoy');
  const [equipoId, setEquipoId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [ocupado, setOcupado] = useState(false);

  async function pedir(cuerpo: object, conToken = token) {
    const res = await fetch('/planeacion', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(conToken ? { Authorization: `Bearer ${conToken}` } : {}),
      },
      body: JSON.stringify(cuerpo),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 401) salir();
      throw new Error(json.error ?? 'No se pudo completar');
    }
    return json;
  }

  async function hacer(tarea: () => Promise<void>) {
    setOcupado(true);
    setError('');
    setAviso('');
    try {
      await tarea();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setOcupado(false);
    }
  }

  const cargar = async (t = token) => setDatos(await pedir({ accion: 'datos' }, t));

  function salir() {
    sessionStorage.removeItem('frozz-token');
    setToken(null);
    setDatos(null);
  }

  useEffect(() => {
    const guardado = sessionStorage.getItem('frozz-token');
    if (!guardado) return;
    setToken(guardado);
    hacer(() => cargar(guardado));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!token) {
    return (
      <main className="grid min-h-screen place-items-center bg-background p-4 text-foreground">
        <form
          className={`${caja} w-full max-w-sm space-y-3`}
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            hacer(async () => {
              const r = await pedir({ accion: 'entrar', correo: f.get('correo'), clave: f.get('clave') });
              sessionStorage.setItem('frozz-token', r.token);
              setToken(r.token);
              await cargar(r.token);
            });
          }}
        >
          <h1 className="text-xl font-black">FROZZ · Planeación</h1>
          <input name="correo" type="email" required placeholder="Correo" className={campo} />
          <input name="clave" type="password" required placeholder="Clave" className={campo} />
          {error && <p className="text-sm font-semibold text-red-600">{error}</p>}
          <button className={`${boton} w-full`} disabled={ocupado}>Entrar</button>
        </form>
      </main>
    );
  }

  const hoy = hoyBogota();
  const equipo = datos?.equipos.find((e) => e.id === equipoId);
  const orden = (e: Equipo) => datos?.ordenes.find((o) => o.id === e.ot_id);
  // Lo programado y sin terminar sigue apareciendo al día siguiente.
  const paraHoy = (p: Pieza) => p.aplica && p.avance < 100 && !!p.fecha_programada && p.fecha_programada <= hoy;

  return (
    <main className="min-h-screen bg-background p-4 text-foreground">
      <div className="mx-auto max-w-6xl space-y-4">
        <header className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-black">Ingeniería y Gerencia</h1>
          <div className="flex gap-2">
            <button
              className={botonSuave}
              disabled={ocupado}
              onClick={() =>
                hacer(async () => {
                  const r = await (await fetch('/api/sync')).json();
                  if (!r.ok) throw new Error(r.error);
                  await cargar();
                  setAviso(`Actualizado desde Notion: ${r.equipos_copiados} equipos`);
                })
              }
            >
              Actualizar desde Notion
            </button>
            <a href="/" className={botonSuave}>Volver a producción</a>
            <button className={botonSuave} onClick={salir}>Salir</button>
          </div>
        </header>

        {error && <p className="font-semibold text-red-600">{error}</p>}
        {aviso && <p className="font-semibold text-green-600">{aviso}</p>}
        {!datos && !error && <p>Cargando...</p>}

        <div className="flex gap-2">
          <button className={pestana === 'hoy' ? boton : botonSuave} onClick={() => setPestana('hoy')}>Lo de hoy</button>
          <button className={pestana === 'resultados' ? boton : botonSuave} onClick={() => setPestana('resultados')}>Resultados</button>
        </div>

        {datos && pestana === 'resultados' && (
          <Resultados datos={datos} hoy={hoy} abrir={(id) => { setEquipoId(id); setPestana('hoy'); }} />
        )}

        {datos && pestana === 'hoy' && (
          <>
            <section className={caja}>
              <h2 className="mb-2 font-black">Programado para hoy</h2>
              {!datos.piezas.some(paraHoy) && (
                <p className="text-sm text-muted-foreground">Nada todavía. Elige un equipo y marca sus piezas.</p>
              )}
              <div className="flex flex-wrap gap-2">
                {datos.equipos.filter((e) => datos.piezas.some((p) => p.equipo_id === e.id && paraHoy(p))).map((e) => (
                  <button key={e.id} className={`${botonSuave} text-left`} onClick={() => setEquipoId(e.id)}>
                    {orden(e)?.codigo} · {e.nombre}
                    <span className="block text-xs font-normal">
                      {datos.piezas.filter((p) => p.equipo_id === e.id && paraHoy(p)).map((p) => p.titulo ?? p.estacion).join(', ')}
                    </span>
                  </button>
                ))}
              </div>
            </section>

            <div className="grid gap-4 md:grid-cols-[18rem_1fr]">
              <nav className="space-y-3">
                {datos.ordenes.map((o) => (
                  <div key={o.id} className={caja}>
                    <div className="font-black">{o.codigo}</div>
                    <div className="mb-2 text-xs text-muted-foreground">{o.cliente}</div>
                    {datos.equipos.filter((e) => e.ot_id === o.id).map((e) => (
                      <button
                        key={e.id}
                        onClick={() => setEquipoId(e.id)}
                        className={`mb-1 flex w-full justify-between ${e.id === equipoId ? boton : botonSuave}`}
                      >
                        <span>{e.nombre}</span>
                        <span>{e.avance_general}%</span>
                      </button>
                    ))}
                  </div>
                ))}
              </nav>

              <section className="space-y-3">
                {!equipo && <p className="text-muted-foreground">Elige un equipo de la lista.</p>}
                {equipo && (
                  <>
                    <div className={caja}>
                      <h2 className="text-xl font-black">{orden(equipo)?.codigo} · {equipo.nombre}</h2>
                      <p className="text-sm text-muted-foreground">
                        {equipo.persona_a_cargo ?? 'Sin responsable'} · Entrega: {equipo.fecha_entrega ?? 'sin fecha'}
                      </p>
                      <div className="mt-2 h-3 overflow-hidden rounded-full border border-border">
                        <div className="h-full bg-primary" style={{ width: `${equipo.avance_general}%` }} />
                      </div>
                      <p className="mt-1 font-bold">Avance general: {equipo.avance_general}%</p>
                    </div>

                    {datos.piezas
                      .filter((p) => p.equipo_id === equipo.id)
                      .sort((a, b) => ESTACIONES.indexOf(a.estacion) - ESTACIONES.indexOf(b.estacion))
                      .map((p) => (
                        <TarjetaPieza
                          key={p.id}
                          pieza={p}
                          hoy={hoy}
                          ocupado={ocupado}
                          guardar={(cambios) =>
                            hacer(async () => {
                              await pedir({ accion: 'guardar', id: p.id, cambios });
                              await cargar();
                              setAviso(`${p.titulo ?? p.estacion}: guardado`);
                            })
                          }
                        />
                      ))}

                    <form
                      className={`${caja} flex flex-wrap gap-2`}
                      onSubmit={(e) => {
                        e.preventDefault();
                        const form = e.currentTarget;
                        const f = new FormData(form);
                        hacer(async () => {
                          await pedir({ accion: 'adicional', equipo_id: equipo.id, estacion: f.get('estacion'), titulo: f.get('titulo') });
                          form.reset();
                          await cargar();
                          setAviso('Tarea adicional creada');
                        });
                      }}
                    >
                      <select name="estacion" className={`${campo} !w-auto`}>
                        {ESTACIONES.map((s) => <option key={s}>{s}</option>)}
                      </select>
                      <input name="titulo" required placeholder="Tarea adicional (ej. retrabajo de soporte)" className={`${campo} !w-auto flex-1`} />
                      <button className={boton} disabled={ocupado}>Agregar</button>
                    </form>
                  </>
                )}
              </section>
            </div>
          </>
        )}
      </div>
    </main>
  );
}

function TarjetaPieza({ pieza, hoy, ocupado, guardar }: {
  pieza: Pieza; hoy: string; ocupado: boolean; guardar: (cambios: object) => void;
}) {
  const [indicaciones, setIndicaciones] = useState(pieza.indicaciones ?? '');
  const [link, setLink] = useState(pieza.link_planos ?? '');
  const [avance, setAvance] = useState(String(pieza.avance));
  const programada = !!pieza.fecha_programada && pieza.fecha_programada <= hoy && pieza.avance < 100;

  return (
    <div className={`${caja} ${pieza.aplica ? '' : 'opacity-50'}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-black">
          {pieza.estacion}{pieza.es_adicional ? ` · ${pieza.titulo}` : ''}
          <span className="ml-2 text-sm font-semibold text-muted-foreground">{pieza.avance}%</span>
        </h3>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-1 text-sm">
            <input type="checkbox" checked={pieza.aplica} disabled={ocupado} onChange={(e) => guardar({ aplica: e.target.checked })} />
            Aplica
          </label>
          {pieza.aplica && pieza.avance < 100 && (
            <button className={programada ? boton : botonSuave} disabled={ocupado} onClick={() => guardar({ fecha_programada: programada ? null : hoy })}>
              {programada ? '✓ Se hace hoy' : 'Hacer hoy'}
            </button>
          )}
        </div>
      </div>

      {pieza.aplica && (
        <details className="mt-2">
          <summary className="cursor-pointer text-sm font-semibold">Planos, indicaciones y avance</summary>
          <div className="mt-2 space-y-2">
            <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="Enlace de los planos (https://...)" className={campo} />
            {pieza.link_planos && (
              <a href={pieza.link_planos} target="_blank" rel="noreferrer" className="text-sm font-bold underline">Abrir planos</a>
            )}
            <textarea value={indicaciones} onChange={(e) => setIndicaciones(e.target.value)} placeholder="Indicaciones para la estación" rows={3} className={campo} />
            <label className="flex items-center gap-2 text-sm">
              Avance %
              <input type="number" min={0} max={100} value={avance} onChange={(e) => setAvance(e.target.value)} className={`${campo} !w-24`} />
            </label>
            {pieza.observaciones && <p className="text-sm">Observaciones del operario: {pieza.observaciones}</p>}
            <button
              className={boton}
              disabled={ocupado}
              onClick={() => guardar({ link_planos: link, indicaciones, avance: Math.round(Number(avance)) })}
            >
              Guardar
            </button>
          </div>
        </details>
      )}
    </div>
  );
}

function Resultados({ datos, hoy, abrir }: { datos: Datos; hoy: string; abrir: (id: string) => void }) {
  const [buscar, setBuscar] = useState('');
  const atrasado = (e: Equipo) => e.avance_general < 100 && !!e.fecha_entrega && e.fecha_entrega < hoy;
  const orden = (e: Equipo) => datos.ordenes.find((o) => o.id === e.ot_id);
  const visibles = datos.equipos
    .filter((e) => `${orden(e)?.codigo} ${orden(e)?.cliente} ${e.nombre}`.toLowerCase().includes(buscar.toLowerCase()))
    .sort((a, b) => Number(atrasado(b)) - Number(atrasado(a)) || (a.fecha_entrega ?? '9').localeCompare(b.fecha_entrega ?? '9'));
  const cifras = [
    ['Equipos en proceso', datos.equipos.filter((e) => e.avance_general < 100).length],
    ['Retrasados', datos.equipos.filter(atrasado).length],
    ['Terminados', datos.equipos.filter((e) => e.avance_general === 100).length],
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-3">
        {cifras.map(([nombre, valor]) => (
          <div key={nombre} className={caja}>
            <div className="text-xs font-bold uppercase text-muted-foreground">{nombre}</div>
            <div className="text-3xl font-black">{valor}</div>
          </div>
        ))}
      </div>
      <input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar código, cliente o equipo..." className={campo} />
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {visibles.map((e) => {
          const piezas = datos.piezas
            .filter((p) => p.equipo_id === e.id && p.aplica)
            .sort((a, b) => ESTACIONES.indexOf(a.estacion) - ESTACIONES.indexOf(b.estacion));
          return (
            <article key={e.id} className={`${caja} flex flex-col gap-2 ${atrasado(e) ? '!border-2 !border-red-500' : ''}`}>
              <div className="flex items-center justify-between gap-2 text-xs font-bold">
                <span className="text-muted-foreground">{orden(e)?.codigo}</span>
                <span className="flex gap-1">
                  {atrasado(e) && <span className="rounded-full bg-red-600 px-2 py-1 text-white">RETRASADO</span>}
                  {e.prioridad && <span className="rounded-full border border-border px-2 py-1">{e.prioridad}</span>}
                </span>
              </div>
              <h3 className="text-xl font-black">{e.nombre}</h3>
              <p className="text-sm">Cliente: <b>{orden(e)?.cliente}</b></p>
              <p className="text-sm">Responsable: <b>{e.persona_a_cargo ?? 'Sin asignar'}</b></p>
              <p className="text-sm text-muted-foreground">
                Inicio: {fecha(e.fecha_inicio)} · <span className={atrasado(e) ? 'font-bold text-red-600' : ''}>Entrega: {fecha(e.fecha_entrega)}</span>
              </p>
              <div className="flex justify-between text-sm font-bold"><span>Avance</span><span>{e.avance_general}%</span></div>
              <div className="h-2 overflow-hidden rounded-full border border-border">
                <div className="h-full bg-primary" style={{ width: `${e.avance_general}%` }} />
              </div>
              <div className="flex flex-wrap gap-1">
                {piezas.map((p) => (
                  <span key={p.id} className={`rounded-lg border border-border px-2 py-1 text-xs font-semibold ${p.avance === 100 ? 'bg-green-200 text-green-900' : p.avance > 0 ? 'bg-blue-200 text-blue-900' : ''}`}>
                    {p.titulo ?? p.estacion} {p.avance}%
                  </span>
                ))}
              </div>
              {piezas.filter((p) => p.observaciones).map((p) => (
                <p key={p.id} className="text-xs">⚠ <b>{p.estacion}:</b> {p.observaciones}</p>
              ))}
              <button className={`${botonSuave} mt-auto`} onClick={() => abrir(e.id)}>Asignar o editar</button>
            </article>
          );
        })}
      </div>
    </div>
  );
}