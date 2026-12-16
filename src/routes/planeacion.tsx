// Pantalla del ingeniero: "¿Qué se hace hoy?"
// La página (abajo) y su servidor (POST) viven en este mismo archivo.
// El navegador nunca recibe las llaves: todo pasa por el servidor.
import { useEffect, useState } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import {
  ESTACIONES, Comentarios, Encabezado, caja, campo, boton, botonSuave, color, crearCliente,
  fecha, fechaHora, diaCorto, hoyBogota, type Comentario,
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
    return Response.json({ ordenes, equipos, piezas, comentarios });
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

  useEffect(() => {
    if (!token) return;
    const id = setInterval(() => cargar(token).catch(() => {}), 30000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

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
          <h1 className="text-xl font-semibold">FROZZ · Planeación</h1>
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
      <div className="mx-auto max-w-6xl space-y-4 p-4">

        {error && <p className="font-semibold text-red-600">{error}</p>}
        {aviso && <p className="font-semibold text-green-600">{aviso}</p>}
        {!datos && !error && <p>Cargando...</p>}

        <div className="flex gap-2">
          <button className={pestana === 'hoy' ? boton : botonSuave} onClick={() => setPestana('hoy')}>Asignaciones del día</button>
          <button className={pestana === 'resultados' ? boton : botonSuave} onClick={() => setPestana('resultados')}>Resultados</button>
        </div>

        {datos && pestana === 'resultados' && (
          <Resultados datos={datos} hoy={hoy} abrir={(id) => { setEquipoId(id); setPestana('hoy'); }} />
        )}

        {datos && pestana === 'hoy' && (
          <>
            {porConfirmar.length > 0 && (
              <section className="rounded-xl border-2 border-amber-400 bg-amber-50 p-4">
                <h2 className="font-semibold">Pendientes por confirmar ({porConfirmar.length})</h2>
                <p className="mb-2 text-sm text-slate-700">No se terminaron. La estación no las ve hasta que las confirmes.</p>
                <ul className="divide-y divide-amber-200">
                  {porConfirmar.map((p) => {
                    const e = datos.equipos.find((x) => x.id === p.equipo_id)!;
                    return (
                      <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                        <div>
                          <div className="font-bold">{orden(e)?.codigo}</div>
                          <div className="text-sm">{e.nombre}, {p.titulo ?? p.estacion} ({p.avance}%)</div>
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

            <section className={caja}>
              <h2 className="mb-2 font-semibold">Programado para hoy</h2>
              {!datos.piezas.some(paraHoy) && (
                <p className="text-sm text-muted-foreground">Nada todavía. Elige un equipo y marca sus piezas.</p>
              )}
              <div className="flex flex-wrap gap-2">
                {datos.equipos.filter((e) => datos.piezas.some((p) => p.equipo_id === e.id && paraHoy(p))).map((e) => (
                  <button key={e.id} className={`${botonSuave} text-left`} onClick={() => setEquipoId(e.id)}>
                    <b className="block text-base">{orden(e)?.codigo}</b>
                    <span className="block">{e.nombre}</span>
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
                    <div className="text-base font-bold">{o.codigo}</div>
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
                      <h2 className="text-2xl font-bold">{orden(equipo)?.codigo}</h2>
                      <p className="text-lg font-semibold">{equipo.nombre}</p>
                      <p className="text-sm text-muted-foreground">
                        <span className="mr-6">Responsable: {equipo.persona_a_cargo ?? 'Sin asignar'}</span>
                        <span>Entrega: {fecha(equipo.fecha_entrega)}</span>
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

function TarjetaPieza({ pieza, hoy, ocupado, guardar, comentarios, comentar }: {
  pieza: Pieza; hoy: string; ocupado: boolean; guardar: (cambios: object) => void;
  comentarios: Comentario[]; comentar: (texto: string) => Promise<boolean>;
}) {
  // null = sin tocar, para no pisar lo que reporte un operario mientras tanto.
  const [link, setLink] = useState<string | null>(null);
  const programada = pieza.fecha_programada === hoy && pieza.avance < 100;
  const atrasada = !!pieza.fecha_programada && pieza.fecha_programada < hoy && pieza.avance < 100;

  return (
    <div className={`overflow-hidden rounded-xl border border-slate-200 border-l-4 bg-white ${pieza.aplica ? '' : 'opacity-50'}`} style={{ borderLeftColor: color(pieza.estacion) }}>
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <h3 className="text-lg font-semibold">
          {pieza.estacion}{pieza.es_adicional ? ` · ${pieza.titulo}` : ''}
          <span className="ml-3 text-sm font-medium text-slate-500">Avance reportado: {pieza.avance}%</span>
        </h3>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-1 text-sm font-bold">
            <input type="checkbox" checked={pieza.aplica} disabled={ocupado} onChange={(e) => guardar({ aplica: e.target.checked })} />
            Aplica
          </label>
          {pieza.aplica && pieza.avance < 100 && (
            <button className={programada ? boton : botonSuave} disabled={ocupado} onClick={() => guardar({ fecha_programada: programada ? null : hoy })}>
              {programada ? 'Programada para hoy' : atrasada ? 'Confirmar para hoy' : 'Hacer hoy'}
            </button>
          )}
        </div>
      </div>

      {pieza.aplica && (
        <details className="p-4">
          <summary className="cursor-pointer text-base font-bold">Planos y comentarios ({comentarios.length})</summary>
          <div className="mt-3 space-y-3">
            <input value={link ?? pieza.link_planos ?? ''} onChange={(e) => setLink(e.target.value)} placeholder="Enlace de los planos (https://...)" className={campo} />
            {pieza.reportado_en && <p className="text-sm text-slate-600">Último reporte: {pieza.reportado_por}, {fechaHora(pieza.reportado_en)}</p>}
            <div className="flex flex-wrap items-center gap-3">
            <button
              className={boton}
              disabled={ocupado || link === null}
              onClick={() => {
                guardar({ link_planos: link });
                setLink(null);
              }}
            >
              Guardar planos
            </button>
              {pieza.link_planos && (
                <a href={pieza.link_planos} target="_blank" rel="noreferrer" className={botonSuave}>Abrir planos</a>
              )}
            </div>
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
  const [buscar, setBuscar] = useState('');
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
    return { id: e.id, clave: p.id, equipo: e, nombre: `${e.nombre} · ${p.titulo ?? p.estacion}`, estado };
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

  const visibles = datos.equipos
    .filter((e) => `${orden(e)?.codigo} ${orden(e)?.cliente} ${e.nombre}`.toLowerCase().includes(buscar.toLowerCase()))
    .sort((a, b) => Number(atrasado(b)) - Number(atrasado(a)) || (a.fecha_entrega ?? '9').localeCompare(b.fecha_entrega ?? '9'));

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

      <input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar código, cliente o equipo..." className={campo} />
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
                      {p.titulo ?? p.estacion} {p.avance}%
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
