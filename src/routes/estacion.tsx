// Pantalla de los operarios. Sin usuario: cada quien elige su nombre.
import { useEffect, useState } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import {
  ESTACIONES, Comentarios, Encabezado, diaCorto, caja, boton, botonSuave, color, crearCliente, fechaHora, hoyBogota,
  type Comentario,
} from '@/lib/frozz';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';

type Tarea = {
  id: string; titulo: string | null; avance: number; link_planos: string | null;
  pendiente_desde: string | null; reportado_por: string | null; reportado_en: string | null; comentarios: Comentario[];
  equipos: { nombre: string; ordenes_trabajo: { codigo: string } };
};

// ---------- Servidor ----------
async function atender(request: Request) {
  const db = crearCliente();
  const body: any = await request.json().catch(() => ({}));
  if (!ESTACIONES.includes(body.estacion)) return Response.json({ error: 'Estación desconocida' }, { status: 400 });

  // Solo lo asignado o confirmado hoy, y sin terminar.
  const columnas = 'id, titulo, avance, link_planos, pendiente_desde, reportado_por, reportado_en, comentarios(*), equipos(nombre, ordenes_trabajo(codigo))';

  if (body.accion === 'lista') {
    const [tareas, operarios] = await Promise.all([
      db.from('piezas').select(columnas)
        .eq('estacion', body.estacion).eq('aplica', true).lt('avance', 100).eq('fecha_programada', hoyBogota())
        .order('pendiente_desde').order('creada_en')
        .order('creado_en', { referencedTable: 'comentarios' }),
      db.from('operarios').select('nombre').eq('estacion', body.estacion).eq('activo', true).order('nombre'),
    ]);
    if (tareas.error || operarios.error) throw new Error((tareas.error ?? operarios.error)!.message);
    return Response.json({ tareas: tareas.data, operarios: operarios.data.map((o) => o.nombre) });
  }

  const autor = await db.from('operarios').select('nombre')
    .eq('estacion', body.estacion).eq('nombre', String(body.autor ?? '')).eq('activo', true);
  if (autor.error) throw new Error(autor.error.message);
  if (!autor.data.length) return Response.json({ error: 'Elige tu nombre' }, { status: 400 });

  const vigente = await db.from('piezas').select('id')
    .eq('id', body.id).eq('estacion', body.estacion).eq('aplica', true).lt('avance', 100).eq('fecha_programada', hoyBogota());
  if (vigente.error) throw new Error(vigente.error.message);
  if (!vigente.data.length) return Response.json({ error: 'Esta tarea ya no está en la lista' }, { status: 409 });

  if (body.accion === 'comentar') {
    const texto = String(body.texto ?? '').trim().slice(0, 1000);
    if (!texto) return Response.json({ error: 'Escribe el comentario' }, { status: 400 });
    const { error } = await db.from('comentarios').insert({ pieza_id: body.id, autor: body.autor, rol: 'Operario', texto });
    if (error) throw new Error(error.message);
    return Response.json({ ok: true });
  }

  if (body.accion === 'reportar') {
    if (!Number.isInteger(body.avance) || body.avance < 0 || body.avance > 100) {
      return Response.json({ error: 'El avance debe estar entre 0 y 100' }, { status: 400 });
    }
    const { error } = await db.from('piezas')
      .update({ avance: body.avance, reportado_por: body.autor, reportado_en: new Date().toISOString() })
      .eq('id', body.id);
    if (error) throw new Error(error.message);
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

// Cada tableta recuerda su estación y el último nombre.
const leer = (k: string) => { try { return localStorage.getItem(k) ?? ''; } catch { return ''; } };
const guardarLocal = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* sin almacenamiento */ } };

function Estacion() {
  const [estacion, setEstacion] = useState('');
  const [nombre, setNombre] = useState('');
  const [operarios, setOperarios] = useState<string[]>([]);
  const [tareas, setTareas] = useState<Tarea[] | null>(null);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');

  async function cargar(e: string) {
    try {
      const r = await pedir({ accion: 'lista', estacion: e });
      setTareas(r.tareas);
      setOperarios(r.operarios);
      setError('');
    } catch (err: any) {
      setError(err.message);
    }
  }

  useEffect(() => {
    const e = leer('frozz-estacion');
    if (ESTACIONES.includes(e)) {
      setEstacion(e);
      setNombre(leer('frozz-operario'));
    }
  }, []);

  useEffect(() => {
    if (!estacion) return;
    setTareas(null);
    cargar(estacion);
    const id = setInterval(() => cargar(estacion), 30000);
    return () => clearInterval(id);
  }, [estacion]);

  function elegirEstacion(e: string) {
    setEstacion(e);
    setNombre('');
    setAviso('');
    setError('');
    guardarLocal('frozz-estacion', e);
    guardarLocal('frozz-operario', '');
  }

  function elegirNombre(n: string) {
    setNombre(n);
    guardarLocal('frozz-operario', n);
  }

  async function enviar(cuerpo: object, listo: string) {
    setAviso('');
    setError('');
    try {
      await pedir({ ...cuerpo, estacion, autor: nombre });
      await cargar(estacion);
      setAviso(listo);
      return true;
    } catch (err: any) {
      setError(err.message);
      return false;
    }
  }

  return (
    <main className="min-h-screen bg-background text-foreground">
      <Encabezado titulo={estacion ? `Estación ${estacion}` : 'Operarios'}>
        {estacion && <button className={botonSuave} onClick={() => elegirEstacion('')}>Cambiar estación</button>}
        <a href="/" className={botonSuave}>Inicio</a>
      </Encabezado>

      <div className="mx-auto max-w-3xl space-y-4 p-4">
        {!estacion && (
          <>
            <h2 className="text-xl font-semibold">¿En qué estación estás?</h2>
            <div className="grid grid-cols-2 gap-3">
              {ESTACIONES.map((e) => (
                <button key={e} className="rounded-xl border border-slate-200 border-t-4 bg-white py-8 text-xl font-semibold text-slate-900" style={{ borderTopColor: color(e) }} onClick={() => elegirEstacion(e)}>
                  {e}
                </button>
              ))}
            </div>
          </>
        )}

        {estacion && (
          <label className={`${caja} flex flex-wrap items-center gap-3 text-lg font-bold`}>
            Operario:
            <select value={operarios.includes(nombre) ? nombre : ''} onChange={(e) => elegirNombre(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2">
              <option value="">Elige tu nombre</option>
              {operarios.map((n) => <option key={n}>{n}</option>)}
            </select>
          </label>
        )}

        {error && <p className="rounded-lg bg-red-50 p-3 font-semibold text-red-700">{error}</p>}
        {aviso && <p className="rounded-lg bg-green-50 p-3 font-semibold text-green-700">{aviso}</p>}
        {estacion && !tareas && !error && <p>Cargando...</p>}
        {estacion && tareas?.length === 0 && <p className={caja}>No hay tareas programadas para hoy.</p>}

        {estacion && tareas?.map((t) => <Ficha key={t.id} tarea={t} estacion={estacion} puede={operarios.includes(nombre)} enviar={enviar} />)}
      </div>
    </main>
  );
}

function Ficha({ tarea, estacion, puede, enviar }: {
  tarea: Tarea; estacion: string; puede: boolean; enviar: (cuerpo: object, listo: string) => Promise<boolean>;
}) {
  const [cambio, setCambio] = useState<number | null>(null);
  const [confirmar, setConfirmar] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const avance = cambio ?? tarea.avance;

  async function reportar(valor: number) {
    setOcupado(true);
    if (await enviar({ accion: 'reportar', id: tarea.id, avance: valor }, valor === 100 ? 'Tarea terminada' : 'Avance guardado')) setCambio(null);
    setOcupado(false);
    setConfirmar(false);
  }

  return (
    <article className="overflow-hidden rounded-xl border border-slate-200 border-t-4 bg-white" style={{ borderTopColor: color(estacion) }}>
      <div className="border-b border-slate-100 px-4 py-3">
        <div className="text-sm font-semibold text-slate-500">{tarea.equipos.ordenes_trabajo.codigo}</div>
        <h2 className="text-2xl font-semibold">{tarea.equipos.nombre}</h2>
        {tarea.titulo && <p className="rounded-lg bg-amber-100 px-3 py-2 font-semibold text-amber-900">Tarea adicional: {tarea.titulo}</p>}
      </div>
      <div className="space-y-4 p-4">
        {tarea.pendiente_desde && tarea.pendiente_desde < hoyBogota() && (
          <p className="rounded-lg bg-amber-100 px-3 py-2 text-sm font-semibold text-amber-900">Pendiente desde el {diaCorto(tarea.pendiente_desde)}</p>
        )}
        {tarea.link_planos && (
          <a href={tarea.link_planos} target="_blank" rel="noreferrer" className={`${boton} inline-block`}>Abrir planos</a>
        )}
        <label className="block text-lg font-semibold">
          Avance: {avance}%
          <input type="range" min={0} max={95} step={5} value={avance} onChange={(e) => setCambio(Number(e.target.value))} className="w-full" />
        </label>
        {tarea.reportado_en && (
          <p className="text-sm text-slate-600">Último reporte: {tarea.reportado_por}, {fechaHora(tarea.reportado_en)}</p>
        )}
        {!puede && <p className="text-sm font-bold text-amber-700">Elige tu nombre arriba para reportar o comentar.</p>}
        <div className="flex flex-wrap gap-2">
          <button className={botonSuave} disabled={!puede || ocupado} onClick={() => reportar(avance)}>Guardar avance</button>
          <button className="rounded-lg bg-green-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50" disabled={!puede || ocupado} onClick={() => setConfirmar(true)}>
            Marcar como terminada
          </button>
        </div>
        <AlertDialog open={confirmar} onOpenChange={setConfirmar}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>¿La tarea está terminada por completo?</AlertDialogTitle>
              <AlertDialogDescription className="text-base">
                {estacion} de <b>{tarea.equipos.nombre}</b> ({tarea.equipos.ordenes_trabajo.codigo}) quedará en 100% y saldrá de tu lista.
                Si todavía falta algo, cancela y guarda el avance.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancelar</AlertDialogCancel>
              <AlertDialogAction className="bg-green-700 hover:bg-green-800" onClick={() => reportar(100)}>Sí, está terminada</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
        <Comentarios
          lista={tarea.comentarios}
          agregar={async (texto) => (puede ? enviar({ accion: 'comentar', id: tarea.id, texto }, 'Comentario agregado') : false)}
        />
      </div>
    </article>
  );
}
