// Lo que comparten las pantallas: estaciones, colores, fechas y comentarios.
import { useState, type ReactNode } from 'react';
import { createClient } from '@supabase/supabase-js';

export const ESTACIONES = ['Corte', 'Doblez', 'Soldadura', 'Pintura', 'Ensamblaje', 'Eléctrica'];

const VARIABLE: Record<string, string> = {
  'Diseño': 'design', 'Corte': 'cutting', 'Doblez': 'bending', 'Soldadura': 'welding',
  'Pintura': 'painting', 'Ensamblaje': 'assembly', 'Refrigeración': 'refrigeration', 'Eléctrica': 'electrical',
};
export const color = (estacion: string) => `var(--stage-${VARIABLE[estacion]})`;
// Versión oscura, para que el texto blanco se lea bien.
export const colorFuerte = (estacion: string) => `color-mix(in oklab, ${color(estacion)} 72%, black)`;

export type Comentario = {
  id: number; pieza_id: string; autor: string; rol: string; texto: string; creado_en: string;
};

export const hoyBogota = (d: Date = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(d);
// Las fechas sin hora se muestran tal cual, sin correrse un día.
export const fecha = (f: string | null) =>
  f ? new Date(`${f}T00:00:00Z`).toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : 'Sin fecha';
export const diaCorto = (f: string) =>
  new Date(`${f}T00:00:00Z`).toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' });
export const fechaHora = (f: string) =>
  new Date(f).toLocaleString('es-CO', { day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/Bogota' });

// Solo para el servidor.
export function crearCliente() {
  const url = process.env.FROZZ_SUPABASE_URL;
  const key = process.env.FROZZ_SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error('Faltan las variables de Supabase en Vercel');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

// Las tareas con título son extras (retrabajo o ajuste) y se anuncian como tales.
export const etiqueta = (estacion: string, titulo: string | null) =>
  titulo ? `${estacion} · Tarea adicional: ${titulo}` : estacion;
export const caja = 'rounded-xl border border-slate-200 bg-white p-4';
export const campo = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base';
export const boton = 'rounded-lg bg-primary px-4 py-2 text-sm font-bold text-primary-foreground disabled:opacity-50';
export const botonSuave = 'rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-800 disabled:opacity-50';

export function FondoFrozz({ children }: { children: ReactNode }) {
  return (
    <main className="relative flex min-h-screen flex-col items-center overflow-hidden p-6 text-slate-900" style={{ background: 'linear-gradient(135deg, #08396b 0%, #0d5ca8 60%, #1b7fc4 100%)' }}>
      {/* Franjas inclinadas, inspiradas en los trazos de la marca */}
      <div aria-hidden className="pointer-events-none absolute -left-1/4 bottom-[14%] h-28 w-[150%] -rotate-[9deg] bg-[#6ec1e4]/25" />
      <div aria-hidden className="pointer-events-none absolute -left-1/4 bottom-[4%] h-10 w-[150%] -rotate-[9deg] bg-white/15" />
      <div className="relative flex w-full flex-1 items-center justify-center">{children}</div>
      <footer className="relative pt-6 text-xs text-white/80">FROZZ Colombia S.A.S. · Sistema de ejecución de manufactura</footer>
    </main>
  );
}

export function Encabezado({ titulo, children }: { titulo: string; children?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-3 border-b-4 bg-white px-6 py-4" style={{ borderImage: 'linear-gradient(90deg, #0d5ca8 60%, #6ec1e4) 1' }}>
      <div>
        <div className="text-xs font-semibold uppercase tracking-[0.25em] text-blue-800">Frozz</div>
        <h1 className="text-xl font-semibold tracking-tight text-slate-900">{titulo}</h1>
      </div>
      <div className="flex flex-wrap gap-2">{children}</div>
    </header>
  );
}

export function Comentarios({ lista, agregar }: { lista: Comentario[]; agregar: (texto: string) => Promise<boolean> }) {
  const [texto, setTexto] = useState('');
  const [ocupado, setOcupado] = useState(false);
  return (
    <section className="rounded-lg border border-slate-200">
      <h4 className="border-b border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-700">
        Comentarios ({lista.length})
      </h4>
      {!lista.length && <p className="px-3 py-3 text-sm text-slate-500">Sin comentarios.</p>}
      <ul className="divide-y divide-slate-100">
        {lista.map((c) => (
          <li key={c.id} className="grid gap-1 px-3 py-3 sm:grid-cols-[11rem_1fr] sm:gap-4">
            <div className="text-xs text-slate-500">
              <div className="font-semibold text-slate-700">{c.autor}</div>
              <div>{c.rol}</div>
              <div>{fechaHora(c.creado_en)}</div>
            </div>
            <p className="whitespace-pre-wrap text-base text-slate-900">{c.texto}</p>
          </li>
        ))}
      </ul>
      <div className="flex flex-col gap-2 border-t border-slate-200 p-3 sm:flex-row sm:items-end">
        <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={2} maxLength={1000} placeholder="Escribe un comentario" className={campo} />
        <button
          className={boton}
          disabled={ocupado || !texto.trim()}
          onClick={async () => {
            setOcupado(true);
            if (await agregar(texto.trim())) setTexto('');
            setOcupado(false);
          }}
        >
          Agregar comentario
        </button>
      </div>
    </section>
  );
}
