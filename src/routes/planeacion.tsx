// Pantalla del ingeniero: "¿Qué se hace hoy?"
// La página (abajo) y su servidor (POST) viven en este mismo archivo.
// El navegador nunca recibe las llaves: todo pasa por el servidor.
import { useEffect, useState } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import {
  ESTACIONES, Comentarios, Encabezado, FondoFrozz, caja, campo, boton, botonSuave, color, crearCliente,
  fecha, fechaHora, diaCorto, etiqueta, hoyBogota, type Comentario,
} from '@/lib/frozz';

type Orden = { id: string; codigo: string; cliente: string };
type Equipo = {
  id: string; ot_id: string; nombre: string; persona_a_cargo: string | null;
  prioridad: string | null; fecha_inicio: string | null; fecha_entrega: string | null; avance_general: number;
};
type Pieza = {
  id: string; equipo_id: string; estacion: string; titulo: string | null; es_adicional: boolean;
  aplica: boolean; avance: number; fecha_programada: string | null; pendiente_desde: string | null; link_planos: string | null;
  iniciada_en: string | null; terminada_en: string | null; reportado_por: string | null; reportado_en: string | null;
};
type Datos = { ordenes: Orden[]; equipos: Equipo[]; piezas: Pieza[]; comentarios: Comentario[] };

// ---------- Servidor ----------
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
    const [ordenes, equipos, piezas, comentarios] = await Promise.all([
      leerTodo(db, 'ordenes_trabajo', 'codigo'),
      leerTodo(db, 'equipos_avance', 'nombre'),
      leerTodo(db, 'piezas', 'creada_en'),
      leerTodo(db, 'comentarios', 'creado_en'),
    ]);
    return Response.json({ ordenes, equipos, piezas: piezas.filter((p) => ESTACIONES.includes(p.estacion)), comentarios });
  }

  if (body.accion === 'guardar') {
    const c = body.cambios ?? {};
    const cambios: Record<string, unknown> = {};
    if (typeof c.aplica === 'boolean') cambios.aplica = c.aplica;
    if (c.fecha_programada === null || /^\d{4}-\d{2}-\d{2}$/.test(c.fecha_programada ?? '')) {
      cambios.fecha_programada = c.fecha_programada;
    }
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

  if (body.accion === 'comentar') {
    const texto = String(body.texto ?? '').trim().slice(0, 1000);
    if (!texto) return Response.json({ error: 'Escribe el comentario' }, { status: 400 });
    const autor = usuario!.data.user!.email?.split('@')[0] ?? 'Ingeniería';
    const { error } = await db.from('comentarios').insert({ pieza_id: body.id, autor, rol: 'Ingeniería', texto });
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
function Planeacion() {
  const [token, setToken] = useState<string | null>(null);
  const [datos, setDatos] = useState<Datos | null>(null);
  const [pestana, setPestana] = useState<'equipos' | 'hoy' | 'resultados'>('equipos');
  const [buscar, setBuscar] = useState('');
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

  useEffect(() => {
    if (!token) return;
    const id = setInterval(() => cargar(token).catch(() => {}), 30000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  if (!token) {
    return (
      <FondoFrozz>
        <form
          className={`${caja} w-full max-w-sm space-y-3 !p-6 shadow-2xl`}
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
          <div className="text-3xl font-black italic tracking-tight text-[#0d5ca8]">FROZZ</div>
          <h1 className="text-lg font-semibold">Ingeniería y Gerencia</h1>
          <input name="correo" type="email" required placeholder="Correo" className={campo} />
          <input name="clave" type="password" required placeholder="Clave" className={campo} />
          {error && <p className="text-sm font-semibold text-red-600">{error}</p>}
          <button className={`${boton} w-full`} disabled={ocupado}>Entrar</button>
        </form>
      </FondoFrozz>
    );
  }

  const hoy = hoyBogota();
  const abrir = (id: string) => {
    setEquipoId(id);
    setBuscar('');
    setPestana('hoy');
    // Espera a que se pinte la pestaña y baja hasta el equipo elegido.
    setTimeout(() => document.getElementById('detalle-equipo')?.scrollIntoView({ behavior: 'smooth' }), 50);
  };
  const equipo = datos?.equipos.find((e) => e.id === equipoId) ??
    datos?.equipos.find((e) => e.ot_id === datos.ordenes[0]?.id);
  const orden = (e: Equipo) => datos?.ordenes.find((o) => o.id === e.ot_id);
  // Lo de días anteriores no llega a la estación hasta que el ingeniero lo confirme.
  const paraHoy = (p: Pieza) => p.aplica && p.avance < 100 && p.fecha_programada === hoy;
  const sinConfirmar = (p: Pieza) => p.aplica && p.avance < 100 && !!p.fecha_programada && p.fecha_programada < hoy;
  const porConfirmar = datos?.piezas.filter(sinConfirmar) ?? [];
  const programar = (id: string, dia: string | null, mensaje: string) =>
    hacer(async () => {
      await pedir({ accion: 'guardar', id, cambios: { fecha_programada: dia } });
      await cargar();
      setAviso(mensaje);
    });

  return (
    <main className="min-h-screen bg-background text-foreground">
      <Encabezado titulo="Ingeniería y Gerencia">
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
            <a href="/" className={botonSuave}>Inicio</a>
            <button className={botonSuave} onClick={salir}>Salir</button>
      </Encabezado>
      <div className="mx-auto max-w-7xl space-y-5 p-4 lg:p-6">

        {error && <p className="font-semibold text-red-600">{error}</p>}
        {aviso && <p className="font-semibold text-green-600">{aviso}</p>}
        {!datos && !error && <p>Cargando...</p>}

        <div role="tablist" className="flex flex-wrap gap-2">
          {([['equipos', 'Equipos'], ['hoy', 'Asignaciones del día'], ['resultados', 'Resultados']] as const).map(([id, nombre]) => (
            <button
              key={id}
              role="tab"
              aria-selected={pestana === id}
              onClick={() => setPestana(id)}
              className={`${pestana === id ? `${boton} border border-transparent` : botonSuave} !rounded-xl !px-5 !py-3 !text-base`}
            >
              {nombre}
              {id === 'hoy' && porConfirmar.length > 0 && (
                <span className="ml-2 rounded-full bg-amber-400 px-2 py-0.5 text-xs font-bold text-slate-900">{porConfirmar.length}</span>
              )}
            </button>
          ))}
        </div>

        {datos && pestana === 'equipos' && <Fichas datos={datos} hoy={hoy} abrir={abrir} />}

        {datos && pestana === 'resultados' && (
          <Resultados datos={datos} hoy={hoy} abrir={abrir} />
        )}

        {datos && pestana === 'hoy' && (
          <>
            {porConfirmar.length > 0 && (
              <section className="rounded-xl border border-amber-300 bg-amber-50 p-5">
                <h2 className="text-lg font-semibold">Pendientes por confirmar ({porConfirmar.length})</h2>
                <p className="mb-2 text-sm text-slate-700">No se terminaron. La estación no las ve hasta que las confirmes.</p>
                <ul className="divide-y divide-amber-200">
                  {porConfirmar.map((p) => {
                    const e = datos.equipos.find((x) => x.id === p.equipo_id)!;
                    return (
                      <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                        <div>
                          <div className="font-bold">{orden(e)?.codigo}</div>
                          <div className="text-sm">{e.nombre}, {etiqueta(p.estacion, p.titulo)} ({p.avance}%)</div>
                          <div className="text-xs font-semibold text-amber-800">Pendiente desde el {diaCorto(p.pendiente_desde ?? p.fecha_programada!)}</div>
                        </div>
                        <div className="flex gap-2">
                          <button className={boton} disabled={ocupado} onClick={() => programar(p.id, hoy, 'Confirmada para hoy')}>Confirmar para hoy</button>
                          <button className={botonSuave} disabled={ocupado} onClick={() => programar(p.id, null, 'Tarea retirada')}>Quitar</button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            <section className="rounded-xl border border-slate-200 bg-white">
              <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
                <h2 className="text-lg font-semibold">Programado para hoy</h2>
                <span className="rounded-full bg-blue-50 px-3 py-1 text-sm font-semibold text-blue-800">Tareas: {datos.piezas.filter(paraHoy).length}</span>
              </div>
              {!datos.piezas.some(paraHoy) && (
                <p className="px-5 py-4 text-sm text-slate-500">Nada todavía. Elige un equipo y asigna sus estaciones.</p>
              )}
              <div className="grid items-start gap-3 p-4 md:grid-cols-2 lg:grid-cols-3">
                {datos.equipos.filter((e) => datos.piezas.some((p) => p.equipo_id === e.id && paraHoy(p))).map((e) => {
                  const suyas = datos.piezas.filter((p) => p.equipo_id === e.id && p.aplica);
                  const deHoy = suyas.filter(paraHoy).sort((a, b) => ESTACIONES.indexOf(a.estacion) - ESTACIONES.indexOf(b.estacion));
                  const normales = deHoy.filter((p) => !p.es_adicional);
                  const extras = deHoy.filter((p) => p.es_adicional);
                  const estaciones = suyas.filter((p) => !p.es_adicional);
                  const listas = estaciones.filter((p) => p.avance === 100).length;
                  const ultimo = suyas.filter((p) => p.reportado_en).sort((a, b) => b.reportado_en!.localeCompare(a.reportado_en!))[0];
                  const dias = e.fecha_entrega ? Math.round((Date.parse(e.fecha_entrega) - Date.parse(hoy)) / 86400000) : null;
                  const tarde = dias !== null && dias < 0 && e.avance_general < 100;
                  const plazo = dias === null ? 'Sin fecha de entrega'
                    : dias === 0 ? 'Se entrega hoy'
                    : dias > 0 ? `${dias === 1 ? 'Falta 1 día' : `Faltan ${dias} días`}`
                    : `Vencido hace ${-dias === 1 ? '1 día' : `${-dias} días`}`;
                  return (
                    <button key={e.id} onClick={() => abrir(e.id)} className={`block w-full rounded-xl bg-white px-4 py-3 text-left text-sm transition hover:shadow-md ${tarde ? 'border-2 border-red-500' : e.id === equipo?.id ? 'border-2 border-blue-600' : 'border border-slate-300'}`}>
                      <span className="flex items-start justify-between gap-2">
                        <span className="text-base font-bold">{orden(e)?.codigo} · {e.nombre}</span>
                        <span className={`shrink-0 rounded-lg px-2 py-0.5 text-xs font-semibold ${tarde ? 'bg-red-600 text-white' : 'bg-amber-100 text-amber-900'}`}>{plazo}</span>
                      </span>
                      <span className="block text-xs text-slate-500">{orden(e)?.cliente} · Responsable: {e.persona_a_cargo ?? 'Sin asignar'}</span>
                      <span className="my-2 flex items-center gap-2">
                        <span className="block h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200">
                          <span className="block h-full rounded-full bg-blue-700" style={{ width: `${e.avance_general}%` }} />
                        </span>
                        <span className="text-xs text-slate-600">{e.avance_general}% · {listas} de {estaciones.length} listas</span>
                      </span>
                      {normales.length > 0 && (
                        <span className="block space-y-1 border-t border-slate-100 pt-2">
                          {normales.map((p) => (
                            <span key={p.id} className="grid grid-cols-[0.5rem_1fr_4rem_2.25rem] items-center gap-2">
                              <span className="size-2 rounded-full" style={{ background: color(p.estacion) }} />
                              <span className="font-semibold">{p.estacion}</span>
                              <span className="block h-1.5 overflow-hidden rounded-full bg-slate-200">
                                <span className="block h-full rounded-full" style={{ width: `${p.avance}%`, background: color(p.estacion) }} />
                              </span>
                              <span className="text-right text-xs text-slate-600">{p.avance}%</span>
                            </span>
                          ))}
                        </span>
                      )}
                      {extras.map((p) => (
                        <span key={p.id} className="mt-2 block rounded-lg border border-dashed border-amber-400 px-3 py-1.5">
                          <span className="flex justify-between gap-2">
                            <span className="font-semibold text-amber-800">Tarea adicional · {p.estacion}</span>
                            <span className="text-xs text-slate-600">{p.avance}%</span>
                          </span>
                          <span className="block break-words">{p.titulo}</span>
                        </span>
                      ))}
                      <span className="mt-2 block border-t border-slate-100 pt-2 text-xs text-slate-500">
                        {ultimo ? `Último reporte: ${ultimo.reportado_por ?? 'sin nombre'}, ${fechaHora(ultimo.reportado_en!)}` : 'Sin reportes todavía'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            <div className="grid items-start gap-5 lg:grid-cols-[20rem_1fr]">
              <nav className="overflow-hidden rounded-xl border border-slate-200 bg-white lg:sticky lg:top-4">
                <div className="border-b border-slate-200 p-3">
                  <h2 className="mb-2 font-semibold">Proyectos</h2>
                  <input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar proyecto, cliente o equipo" className={`${campo} !text-sm`} />
                </div>
                <div className="max-h-[70vh] overflow-y-auto">
                  {datos.ordenes.map((o) => {
                    const lista = datos.equipos.filter((e) => e.ot_id === o.id && `${o.codigo} ${o.cliente} ${e.nombre}`.toLowerCase().includes(buscar.toLowerCase()));
                    if (!lista.length) return null;
                    return (
                      <div key={o.id} className="border-b border-slate-100 p-3">
                        <div className="font-bold">{o.codigo}</div>
                        <div className="mb-2 text-xs text-slate-500">{o.cliente}</div>
                        {lista.map((e) => (
                          <button key={e.id} onClick={() => setEquipoId(e.id)} className={`mb-1 block w-full rounded-lg border-l-4 px-3 py-2 text-left ${e.id === equipo?.id ? 'border-blue-700 bg-blue-50' : 'border-transparent hover:bg-slate-50'}`}>
                            <span className="flex justify-between text-sm font-semibold"><span>{e.nombre}</span><span className="text-slate-500">{e.avance_general}%</span></span>
                            <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-slate-200">
                              <span className="block h-full bg-blue-700" style={{ width: `${e.avance_general}%` }} />
                            </span>
                          </button>
                        ))}
                      </div>
                    );
                  })}
                </div>
              </nav>

              <section id="detalle-equipo" className="scroll-mt-4 space-y-3">
                {equipo && (
                  <>
                    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                      <div className="flex flex-wrap items-end justify-between gap-4 px-5 py-4">
                        <div>
                          <h2 className="text-3xl font-bold tracking-tight">{orden(equipo)?.codigo}</h2>
                          <p className="text-lg font-semibold text-slate-700">{equipo.nombre}</p>
                        </div>
                        <div className="text-right">
                          <div className="text-3xl font-bold text-blue-800">{equipo.avance_general}%</div>
                          <div className="text-xs text-slate-500">Avance general</div>
                        </div>
                      </div>
                      <div className="mx-5 h-3 overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-blue-700" style={{ width: `${equipo.avance_general}%` }} /></div>
                      <dl className="grid gap-3 px-5 py-4 text-sm sm:grid-cols-4">
                        {[
                          ['Cliente', orden(equipo)?.cliente],
                          ['Responsable', equipo.persona_a_cargo ?? 'Sin asignar'],
                          ['Entrega', fecha(equipo.fecha_entrega)],
                          ['Prioridad', equipo.prioridad ?? 'Sin prioridad'],
                        ].map(([nombre, valor]) => (
                          <div key={nombre}>
                            <dt className="text-xs text-slate-500">{nombre}</dt>
                            <dd className="font-semibold">{valor}</dd>
                          </div>
                        ))}
                      </dl>
                    </div>

                    <h3 className="pt-2 text-sm font-semibold text-slate-600">Estaciones del equipo</h3>
                    {datos.piezas
                      .filter((p) => p.equipo_id === equipo.id)
                      .sort((a, b) => ESTACIONES.indexOf(a.estacion) - ESTACIONES.indexOf(b.estacion))
                      .map((p) => (
                        <TarjetaPieza
                          key={p.id}
                          pieza={p}
                          comentarios={datos.comentarios.filter((c) => c.pieza_id === p.id)}
                          comentar={async (texto) => {
                            let ok = false;
                            await hacer(async () => {
                              await pedir({ accion: 'comentar', id: p.id, texto });
                              await cargar();
                              ok = true;
                              setAviso('Comentario agregado');
                            });
                            return ok;
                          }}
                          hoy={hoy}
                          ocupado={ocupado}
                          guardar={(cambios) =>
                            hacer(async () => {
                              await pedir({ accion: 'guardar', id: p.id, cambios });
                              await cargar();
                              setAviso(`${etiqueta(p.estacion, p.titulo)}: guardado`);
                            })
                          }
                        />
                      ))}

                    <form
                      className="flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-slate-300 bg-white p-4"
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
                      <span className="w-full text-sm font-semibold">Agregar tarea adicional (retrabajo o ajuste)</span>
                      <select name="estacion" className={`${campo} !w-auto`}>
                        {ESTACIONES.map((s) => <option key={s}>{s}</option>)}
                      </select>
                      <input name="titulo" required placeholder="Describe la tarea" className={`${campo} !w-auto flex-1`} />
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

function TarjetaPieza({ pieza, hoy, ocupado, guardar, comentarios, comentar }: {
  pieza: Pieza; hoy: string; ocupado: boolean; guardar: (cambios: object) => void;
  comentarios: Comentario[]; comentar: (texto: string) => Promise<boolean>;
}) {
  const [link, setLink] = useState<string | null>(null);
  const terminada = pieza.avance === 100;
  const programada = !terminada && pieza.fecha_programada === hoy;
  const atrasada = !terminada && !!pieza.fecha_programada && pieza.fecha_programada < hoy;

  const estado = !pieza.aplica ? ['No aplica', 'bg-slate-200 text-slate-600']
    : terminada ? ['Terminada', 'bg-green-100 text-green-800']
    : programada ? ['Asignada para hoy', 'bg-blue-700 text-white']
    : atrasada ? ['Por confirmar', 'bg-amber-200 text-amber-900']
    : ['Sin asignar', 'border border-slate-300 text-slate-600'];
  const opcion = (activa: boolean) =>
    `px-3 py-1.5 text-xs font-semibold ${activa ? 'bg-slate-800 text-white' : 'bg-white text-slate-600 hover:bg-slate-100'}`;

  return (
    <div
      className={`rounded-xl border border-l-4 ${pieza.es_adicional ? '!border-dashed !border-amber-400 ' : ''}${!pieza.aplica ? 'border-dashed border-slate-300 bg-slate-50' : programada ? 'border-blue-300 bg-blue-50/40' : 'border-slate-200 bg-white'}`}
      style={{ borderLeftColor: pieza.aplica ? color(pieza.estacion) : undefined }}
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4">
        <div className="min-w-48 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className={`text-lg font-semibold ${pieza.aplica ? '' : 'text-slate-500'}`}>
              {pieza.es_adicional ? `Tarea adicional · ${pieza.estacion}` : pieza.estacion}
            </h3>
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${estado[1]}`}>{estado[0]}</span>
          </div>
          {pieza.es_adicional && <p className="mt-1 break-words text-sm">{pieza.titulo}</p>}
          {pieza.aplica ? (
            <div className="mt-2 flex items-center gap-2">
              <div className="h-1.5 w-40 overflow-hidden rounded-full bg-slate-200">
                <div className="h-full" style={{ width: `${pieza.avance}%`, background: color(pieza.estacion) }} />
              </div>
              <span className="text-xs text-slate-500">{pieza.avance}% reportado</span>
            </div>
          ) : (
            <p className="text-sm text-slate-500">Este equipo no pasa por esta estación.</p>
          )}
        </div>

        <div role="group" aria-label={`¿${pieza.estacion} aplica para este equipo?`} className="flex overflow-hidden rounded-lg border border-slate-300">
          <button className={opcion(pieza.aplica)} aria-pressed={pieza.aplica} disabled={ocupado || pieza.aplica} onClick={() => guardar({ aplica: true })}>Aplica</button>
          <button className={opcion(!pieza.aplica)} aria-pressed={!pieza.aplica} disabled={ocupado || !pieza.aplica} onClick={() => guardar({ aplica: false, fecha_programada: null })}>No aplica</button>
        </div>

        <div className="flex w-48 justify-end">
          {pieza.aplica && !terminada && (programada ? (
            <button className="w-full rounded-lg border border-red-300 bg-white px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50" disabled={ocupado} onClick={() => guardar({ fecha_programada: null })}>
              Quitar de hoy
            </button>
          ) : (
            <button className={`${boton} w-full`} disabled={ocupado} onClick={() => guardar({ fecha_programada: hoy })}>
              {atrasada ? 'Confirmar para hoy' : 'Asignar para hoy'}
            </button>
          ))}
        </div>
      </div>

      {pieza.aplica && (
        <details className="group border-t border-slate-100">
          <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">
            <span>Planos y comentarios</span>
            <span className="flex items-center gap-3 text-xs font-medium text-slate-500">
              {pieza.link_planos ? 'Con planos' : 'Sin planos'} · Comentarios: {comentarios.length}
              <span aria-hidden className="transition group-open:rotate-180">▼</span>
            </span>
          </summary>
          <div className="space-y-4 px-4 pb-4 pt-2">
            <div>
              <label className="text-sm font-semibold">Enlace de los planos</label>
              <div className="mt-1 flex flex-wrap gap-2">
                <input value={link ?? pieza.link_planos ?? ''} onChange={(e) => setLink(e.target.value)} placeholder="https://..." className={`${campo} !w-auto min-w-48 flex-1 !text-sm`} />
                <button className={boton} disabled={ocupado || link === null} onClick={() => { guardar({ link_planos: link }); setLink(null); }}>Guardar</button>
                {pieza.link_planos && (
                  <a href={pieza.link_planos} target="_blank" rel="noreferrer" className={botonSuave}>Abrir planos</a>
                )}
              </div>
            </div>
            {pieza.reportado_en && <p className="text-sm text-slate-600">Último reporte: {pieza.reportado_por}, {fechaHora(pieza.reportado_en)}</p>}
            <Comentarios lista={comentarios} agregar={comentar} />
          </div>
        </details>
      )}
    </div>
  );
}

function Kpi({ titulo, valor, detalle, acento, activo, onClick }: {
  titulo: string; valor: string | number; detalle: string; acento: string; activo: boolean; onClick: () => void;
}) {
  return (
    <button onClick={onClick} aria-expanded={activo} className={`rounded-xl border border-l-4 bg-white p-4 text-left transition hover:bg-slate-50 ${activo ? 'border-blue-600 ring-2 ring-blue-200' : 'border-slate-200'}`} style={{ borderLeftColor: acento }}>
      <div className="text-sm font-medium text-slate-500">{titulo}</div>
      <div className="text-3xl font-semibold text-slate-900">{valor}</div>
      <div className="text-sm text-slate-500">{detalle}</div>
      <div className="mt-2 text-xs font-semibold text-blue-700">{activo ? 'Ocultar detalle' : 'Ver detalle'}</div>
    </button>
  );
}

const COLOR_PRIORIDAD = (p: string) =>
  /urgente/i.test(p) ? '#f87171' : /alta/i.test(p) ? '#fbbf24' : /media/i.test(p) ? '#60a5fa' : /baja/i.test(p) ? '#34d399' : '#cbd5e1';

// Gráfico circular con el porcentaje dentro de cada porción.
function Pastel({ datos }: { datos: { nombre: string; cantidad: number }[] }) {
  const total = datos.reduce((a, d) => a + d.cantidad, 0);
  if (!total) return <p className="text-sm text-slate-500">Sin equipos activos.</p>;
  let inicio = 0;
  const punto = (f: number, r: number) =>
    [100 + r * Math.sin(2 * Math.PI * f), 100 - r * Math.cos(2 * Math.PI * f)];
  return (
    <>
      <svg viewBox="0 0 200 200" className="mx-auto h-48 w-48" role="img" aria-label="Distribución de prioridades">
        {datos.map((d) => {
          const parte = d.cantidad / total;
          const desde = inicio;
          inicio += parte;
          const [x1, y1] = punto(desde, 95);
          const [x2, y2] = punto(inicio, 95);
          const [tx, ty] = punto(desde + parte / 2, parte === 1 ? 0 : 62);
          return (
            <g key={d.nombre}>
              <title>{`${d.nombre}: ${d.cantidad} (${Math.round(parte * 100)}%)`}</title>
              {parte === 1
                ? <circle cx="100" cy="100" r="95" fill={COLOR_PRIORIDAD(d.nombre)} />
                : <path d={`M100 100 L${x1} ${y1} A95 95 0 ${parte > 0.5 ? 1 : 0} 1 ${x2} ${y2} Z`} fill={COLOR_PRIORIDAD(d.nombre)} stroke="#fff" strokeWidth="2" />}
              {parte >= 0.06 && (
                <text x={tx} y={ty + 5} textAnchor="middle" fontSize="14" fontWeight="700" fill="#0f172a">{Math.round(parte * 100)}%</text>
              )}
            </g>
          );
        })}
      </svg>
      <ul className="mt-3 space-y-1">
        {datos.map((d) => (
          <li key={d.nombre} className="flex items-center gap-2 text-sm">
            <span className="h-3 w-3 rounded-full" style={{ background: COLOR_PRIORIDAD(d.nombre) }} />
            <span className="flex-1 font-medium">{d.nombre}</span>
            <span className="text-slate-600">{d.cantidad} · {Math.round((d.cantidad / total) * 100)}%</span>
          </li>
        ))}
      </ul>
    </>
  );
}

function Resultados({ datos, hoy, abrir }: { datos: Datos; hoy: string; abrir: (id: string) => void }) {
  const [detalle, setDetalle] = useState<string | null>(null);
  const orden = (e: Equipo) => datos.ordenes.find((o) => o.id === e.ot_id);
  const piezasDe = (e: Equipo) =>
    datos.piezas.filter((p) => p.equipo_id === e.id && p.aplica)
      .sort((a, b) => ESTACIONES.indexOf(a.estacion) - ESTACIONES.indexOf(b.estacion));
  const terminado = (e: Equipo) => { const p = piezasDe(e); return p.length > 0 && p.every((x) => x.avance === 100); };
  const diaDe = (t: string) => hoyBogota(new Date(t));

  const activos = datos.equipos.filter((e) => !terminado(e));
  const ordenesActivas = new Set(activos.map((e) => e.ot_id)).size;
  const atrasado = (e: Equipo) => !terminado(e) && !!e.fecha_entrega && e.fecha_entrega < hoy;
  const limite = hoyBogota(new Date(Date.now() + 15 * 86400000));
  const enRiesgo = (e: Equipo) =>
    !terminado(e) && !atrasado(e) && !!e.fecha_entrega && e.fecha_entrega <= limite && e.avance_general < 50;
  const finalizadosHoy = datos.equipos.filter(
    (e) => terminado(e) && piezasDe(e).some((p) => p.terminada_en && diaDe(p.terminada_en) === hoy),
  );

  // Cumplimiento: de lo programado, cuánto se terminó hoy.
  const delDia = datos.piezas.filter(
    (p) => p.aplica && p.fecha_programada === hoy &&
      (p.avance < 100 || (p.terminada_en && diaDe(p.terminada_en) === hoy)),
  );
  const hechas = delDia.filter((p) => p.avance === 100).length;

  const porEstacion = ESTACIONES.map((estacion) => {
    const todas = datos.piezas.filter((p) => p.aplica && p.estacion === estacion);
    const horas = todas
      .filter((p) => p.iniciada_en && p.terminada_en)
      .map((p) => (Date.parse(p.terminada_en!) - Date.parse(p.iniciada_en!)) / 3600000)
      .filter((h) => h >= 1 / 60);
    const abiertas = todas.filter((p) => p.fecha_programada && p.avance < 100);
    return {
      estacion,
      nuevas: abiertas.filter((p) => (p.pendiente_desde ?? hoy) >= hoy).length,
      atrasadas: abiertas.filter((p) => (p.pendiente_desde ?? hoy) < hoy).length,
      promedio: horas.length ? horas.reduce((a, b) => a + b, 0) / horas.length : null,
    };
  });
  const carga = (x: { nuevas: number; atrasadas: number }) => x.nuevas + x.atrasadas;
  const mayor = porEstacion.reduce((a, b) => (carga(b) > carga(a) ? b : a));
  const maxCarga = Math.max(1, carga(mayor));
  const maxHoras = Math.max(0.1, ...porEstacion.map((e) => e.promedio ?? 0));

  const prioridades = [...new Set(activos.map((e) => e.prioridad ?? 'Sin prioridad'))].map((p) => ({
    nombre: p, cantidad: activos.filter((e) => (e.prioridad ?? 'Sin prioridad') === p).length,
  }));
  // Filas que se muestran al pulsar un indicador.
  const fila = (e: Equipo, estado: string) => ({ id: e.id, clave: e.id, equipo: e, nombre: e.nombre, estado });
  const tarea = (p: Pieza) => {
    const e = datos.equipos.find((x) => x.id === p.equipo_id)!;
    const desde = p.pendiente_desde && p.pendiente_desde < hoy ? `, pendiente desde el ${diaCorto(p.pendiente_desde)}` : '';
    const confirmar = p.fecha_programada && p.fecha_programada < hoy && p.avance < 100 ? ', sin confirmar hoy' : '';
    const estado = p.avance === 100 ? 'Terminada' : `Avance ${p.avance}%${desde}${confirmar}`;
    return { id: e.id, clave: p.id, equipo: e, nombre: `${e.nombre} · ${etiqueta(p.estacion, p.titulo)}`, estado };
  };
  const indicadores = [
    { id: 'activos', titulo: 'Equipos activos', valor: activos.length, detalle: `Órdenes activas: ${ordenesActivas}`, acento: '#3b82f6',
      filas: activos.map((e) => fila(e, `Avance ${e.avance_general}%`)) },
    { id: 'dia', titulo: 'Cumplimiento del día', valor: delDia.length ? `${Math.round((hechas / delDia.length) * 100)}%` : '—', detalle: delDia.length ? `Terminadas ${hechas} de ${delDia.length} programadas` : 'Nada programado', acento: '#14b8a6',
      filas: delDia.map(tarea) },
    { id: 'hoy', titulo: 'Finalizados hoy', valor: finalizadosHoy.length, detalle: 'Equipos completos', acento: '#22c55e',
      filas: finalizadosHoy.map((e) => fila(e, 'Terminado')) },
    { id: 'retrasados', titulo: 'Retrasados', valor: datos.equipos.filter(atrasado).length, detalle: 'Pasaron su fecha de entrega', acento: '#ef4444',
      filas: datos.equipos.filter(atrasado).map((e) => fila(e, `Entrega ${fecha(e.fecha_entrega)}, avance ${e.avance_general}%`)) },
    { id: 'riesgo', titulo: 'Entregas en riesgo', valor: datos.equipos.filter(enRiesgo).length, detalle: '15 días o menos y bajo 50%', acento: '#fbbf24',
      filas: datos.equipos.filter(enRiesgo).map((e) => fila(e, `Entrega ${fecha(e.fecha_entrega)}, avance ${e.avance_general}%`)) },
    { id: 'carga', titulo: 'Estación con más trabajo acumulado', valor: carga(mayor) ? mayor.estacion : '—', detalle: `Tareas asignadas sin terminar: ${carga(mayor)}`, acento: '#a78bfa',
      filas: datos.piezas.filter((p) => p.aplica && p.estacion === mayor.estacion && p.fecha_programada && p.avance < 100).map(tarea) },
  ];
  const abierto = indicadores.find((i) => i.id === detalle);

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {indicadores.map(({ id, filas, ...k }) => (
          <Kpi key={id} {...k} activo={detalle === id} onClick={() => setDetalle(detalle === id ? null : id)} />
        ))}
      </div>

      {abierto && (
        <section className={caja}>
          <h2 className="mb-2 text-lg font-semibold">{abierto.titulo}</h2>
          {!abierto.filas.length && <p className="text-sm text-slate-500">No hay equipos en este indicador.</p>}
          <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
            {abierto.filas.map((f) => (
              <li key={f.clave}>
                <button onClick={() => abrir(f.id)} className="grid w-full gap-1 py-2 text-left text-sm hover:bg-slate-50 sm:grid-cols-[7rem_1fr_1fr]">
                  <span className="font-semibold text-slate-500">{orden(f.equipo)?.codigo}</span>
                  <span className="font-semibold">{f.nombre}</span>
                  <span className="text-slate-600">{f.estado}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <section className={`${caja} lg:col-span-2`}>
          <h2 className="text-lg font-semibold">Trabajo acumulado por estación</h2>
          <p className="mb-3 text-sm text-slate-500">Tareas asignadas que siguen sin terminar.</p>
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-slate-500">
            <span className="w-28 shrink-0">Estación</span>
            <span className="flex flex-1 gap-4">
              <span className="flex items-center gap-1"><i className="h-3 w-3 rounded-sm bg-blue-600" />Nuevas de hoy</span>
              <span className="flex items-center gap-1"><i className="h-3 w-3 rounded-sm bg-amber-500" />De días anteriores</span>
            </span>
            <span className="w-16 text-right">Nuevas</span>
            <span className="w-20 text-right">Anteriores</span>
          </div>
          {porEstacion.map((e) => (
            <div key={e.estacion} className="flex items-center gap-2 border-t border-slate-100 py-2 text-sm">
              <span className="w-28 shrink-0 font-semibold">{e.estacion}</span>
              <div className="flex h-4 flex-1 gap-0.5">
                <div className="rounded-sm bg-blue-600" style={{ width: `${(e.nuevas / maxCarga) * 100}%` }} />
                <div className="rounded-sm bg-amber-500" style={{ width: `${(e.atrasadas / maxCarga) * 100}%` }} />
              </div>
              <span className="w-16 text-right font-semibold text-blue-700">{e.nuevas}</span>
              <span className="w-20 text-right font-semibold text-amber-700">{e.atrasadas}</span>
            </div>
          ))}
        </section>

        <section className={caja}>
          <h2 className="mb-3 text-lg font-semibold">Prioridades</h2>
          <Pastel datos={prioridades} />
        </section>
      </div>

      <section className={caja}>
        <h2 className="text-lg font-semibold">Tiempo promedio por estación</h2>
        <p className="mb-3 text-sm text-slate-600">Horas corridas (incluye noches) entre el primer avance y el término de cada tarea.</p>
        <div className="flex gap-2 overflow-x-auto">
          {porEstacion.map((e) => (
            <div key={e.estacion} className="flex min-w-24 flex-1 flex-col items-center gap-1">
              <div className="flex h-32 w-full items-end">
                <div className="w-full rounded-t" style={{ height: e.promedio === null ? 2 : `${(e.promedio / maxHoras) * 100}%`, background: color(e.estacion) }} />
              </div>
              <b className="text-sm">{e.promedio === null ? 'Sin datos' : `${e.promedio.toFixed(1)} h`}</b>
              <span className="text-xs">{e.estacion}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

const SIN_FILTROS = { texto: '', orden: '', prioridad: '', responsable: '', estado: '' };

function Fichas({ datos, hoy, abrir }: { datos: Datos; hoy: string; abrir: (id: string) => void }) {
  const [filtro, setFiltro] = useState(SIN_FILTROS);
  const orden = (e: Equipo) => datos.ordenes.find((o) => o.id === e.ot_id);
  const piezasDe = (e: Equipo) =>
    datos.piezas.filter((p) => p.equipo_id === e.id && p.aplica)
      .sort((a, b) => ESTACIONES.indexOf(a.estacion) - ESTACIONES.indexOf(b.estacion));
  const terminado = (e: Equipo) => { const p = piezasDe(e); return p.length > 0 && p.every((x) => x.avance === 100); };
  const atrasado = (e: Equipo) => !terminado(e) && !!e.fecha_entrega && e.fecha_entrega < hoy;
  const limite = hoyBogota(new Date(Date.now() + 15 * 86400000));
  const enRiesgo = (e: Equipo) =>
    !terminado(e) && !atrasado(e) && !!e.fecha_entrega && e.fecha_entrega <= limite && e.avance_general < 50;
  const estadoDe = (e: Equipo) =>
    terminado(e) ? 'Terminado' : atrasado(e) ? 'Retrasado' : enRiesgo(e) ? 'En riesgo' : 'A tiempo';
  const unicos = (valores: (string | null | undefined)[]) => [...new Set(valores.filter(Boolean) as string[])].sort();

  const visibles = datos.equipos
    .filter((e) =>
      `${orden(e)?.codigo} ${orden(e)?.cliente} ${e.nombre}`.toLowerCase().includes(filtro.texto.toLowerCase()) &&
      (!filtro.orden || orden(e)?.codigo === filtro.orden) &&
      (!filtro.prioridad || e.prioridad === filtro.prioridad) &&
      (!filtro.responsable || e.persona_a_cargo === filtro.responsable) &&
      (!filtro.estado || estadoDe(e) === filtro.estado))
    .sort((a, b) => Number(atrasado(b)) - Number(atrasado(a)) || (a.fecha_entrega ?? '9').localeCompare(b.fecha_entrega ?? '9'));

  const listas: [keyof typeof SIN_FILTROS, string, string[]][] = [
    ['orden', 'Orden de trabajo', unicos(datos.ordenes.map((o) => o.codigo))],
    ['prioridad', 'Prioridad', unicos(datos.equipos.map((e) => e.prioridad))],
    ['responsable', 'Responsable', unicos(datos.equipos.map((e) => e.persona_a_cargo))],
    ['estado', 'Estado', ['Retrasado', 'En riesgo', 'A tiempo', 'Terminado']],
  ];

  return (
    <div className="space-y-5">
      <section className={caja}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <label className="text-xs font-semibold text-slate-500">
            Buscar
            <input value={filtro.texto} onChange={(e) => setFiltro({ ...filtro, texto: e.target.value })} placeholder="Código, cliente o equipo" className={`${campo} mt-1 !text-sm text-slate-900`} />
          </label>
          {listas.map(([clave, nombre, opciones]) => (
            <label key={clave} className="text-xs font-semibold text-slate-500">
              {nombre}
              <select value={filtro[clave]} onChange={(e) => setFiltro({ ...filtro, [clave]: e.target.value })} className={`${campo} mt-1 !text-sm text-slate-900`}>
                <option value="">Todos</option>
                {opciones.map((o) => <option key={o}>{o}</option>)}
              </select>
            </label>
          ))}
        </div>
        <div className="mt-3 flex items-center justify-between text-sm text-slate-600">
          <span>Equipos: {visibles.length} de {datos.equipos.length}</span>
          <button className="font-semibold text-blue-700" onClick={() => setFiltro(SIN_FILTROS)}>Limpiar filtros</button>
        </div>
      </section>
      {!visibles.length && <p className="text-slate-500">Ningún equipo coincide con los filtros.</p>}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {visibles.map((e) => {
          const piezas = piezasDe(e);
          const notas = datos.comentarios.filter((c) => piezas.some((p) => p.id === c.pieza_id));
          return (
            <article key={e.id} className={`relative flex flex-col rounded-xl bg-white ${atrasado(e) ? 'border-2 border-red-500' : 'border border-slate-200'}`}>
              {atrasado(e) && (
                <span className="absolute -top-3 right-4 rounded-full bg-red-600 px-3 py-1 text-xs font-bold text-white shadow">⚠ RETRASADO</span>
              )}
              <div className="border-b border-slate-100 px-4 py-3">
                <div className="flex justify-between gap-2 text-sm font-bold">
                  <span>{orden(e)?.codigo}</span>
                  <span className="text-amber-700">{enRiesgo(e) ? 'EN RIESGO' : terminado(e) ? 'TERMINADO' : ''}</span>
                </div>
                <h3 className="text-2xl font-semibold">{e.nombre}</h3>
              </div>
              <div className="flex flex-1 flex-col gap-2 p-4">
                {e.prioridad && (
                  <span className="self-start rounded-full px-3 py-1 text-xs font-semibold text-slate-900" style={{ background: COLOR_PRIORIDAD(e.prioridad) }}>{e.prioridad}</span>
                )}
                <p>Cliente: <b>{orden(e)?.cliente}</b></p>
                <p>Responsable: <b>{e.persona_a_cargo ?? 'Sin asignar'}</b></p>
                <p className="text-sm text-slate-600">
                  Inicio: {fecha(e.fecha_inicio)} · <span className={atrasado(e) ? 'font-bold text-red-700' : ''}>Entrega: {fecha(e.fecha_entrega)}</span>
                </p>
                <div className="flex justify-between font-semibold"><span>Avance</span><span>{e.avance_general}%</span></div>
                <div className="h-3 overflow-hidden rounded-full bg-slate-200">
                  <div className="h-full bg-primary" style={{ width: `${e.avance_general}%` }} />
                </div>
                <div className="flex flex-wrap gap-1">
                  {piezas.map((p) => (
                    <span key={p.id} className="rounded-lg border-l-4 bg-slate-100 px-2 py-1 text-xs font-bold" style={{ borderColor: color(p.estacion) }}>
                      {etiqueta(p.estacion, p.titulo)} {p.avance}%
                    </span>
                  ))}
                </div>
                {notas.length > 0 && (
                  <details>
                    <summary className="cursor-pointer font-bold">Comentarios ({notas.length})</summary>
                    {notas.map((c) => (
                      <div key={c.id} className="mt-2 rounded-lg bg-slate-100 p-2">
                        <div className="text-xs font-bold text-slate-600">
                          {piezas.find((p) => p.id === c.pieza_id)?.estacion} · {c.autor} · {fechaHora(c.creado_en)}
                        </div>
                        <p className="text-sm">{c.texto}</p>
                      </div>
                    ))}
                  </details>
                )}
                <button className={`${botonSuave} mt-auto`} onClick={() => abrir(e.id)}>Asignar o editar</button>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
