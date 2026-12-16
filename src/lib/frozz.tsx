// Lo que comparten las pantallas: estaciones, colores, fechas y comentarios.
import { useState, type ReactNode } from 'react';
import { createClient } from '@supabase/supabase-js';

export const ESTACIONES = [
  'Diseño', 'Corte', 'Doblez', 'Soldadura', 'Pintura', 'Ensamblaje', 'Refrigeración', 'Eléctrica',
];

const VARIABLE: Record<string, string> = {
  'Diseño': 'design', 'Corte': 'cutting', 'Doblez': 'bending', 'Soldadura': 'welding',
  'Pintura': 'painting', 'Ensamblaje': 'assembly', 'Refrigeración': 'refrigeration', 'Eléctrica': 'electrical',
};
export const color = (estacion: string) => `var(--stage-${VARIABLE[estacion]})`;
// Versión oscura, para que el texto blanco se lea bien.
export const colorFuerte = (estacion: string) => `color-mix(in oklab, ${color(estacion)} 72%, black)`;
export const AZUL = 'linear-gradient(135deg, #0b2a5b, #1d4ed8)';

export type Comentario = {
  id: number; pieza_id: string; autor: string; rol: string; texto: string; creado_en: string;
};

export const hoyBogota = (d: Date = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(d);
// Las fechas sin hora se muestran tal cual, sin correrse un día.
export const fecha = (f: string | null) =>
  f ? new Date(`${f}T00:00:00Z`).toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : 'Sin fecha';
export const fechaHora = (f: string) =>
  new Date(f).toLocaleString('es-CO', { day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/Bogota' });

// Solo para el servidor.
export function crearCliente() {
  const url = process.env.FROZZ_SUPABASE_URL;
  const key = process.env.FROZZ_SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error('Faltan las variables de Supabase en Vercel');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export const caja = 'rounded-2xl border border-slate-200 bg-card p-4 shadow-sm';
export const campo = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base';
export const boton = 'rounded-lg bg-primary px-4 py-2 text-sm font-bold text-primary-foreground disabled:opacity-50';
export const botonSuave = 'rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-800 disabled:opacity-50';

export function Encabezado({ titulo, children }: { titulo: string; children?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 text-white" style={{ background: AZUL }}>
      <div>
        <div className="text-xs font-bold uppercase tracking-widest text-blue-200">FROZZ · Ejecución de manufactura</div>
        <h1 className="text-2xl font-black">{titulo}</h1>
      </div>
      <div className="flex flex-wrap gap-2">{children}</div>
    </header>
  );
}

export function Comentarios({ lista, agregar }: { lista: Comentario[]; agregar: (texto: string) => Promise<boolean> }) {
  const [texto, setTexto] = useState('');
  const [ocupado, setOcupado] = useState(false);
  return (
    <div className="space-y-2">
      <h4 className="text-sm font-black uppercase tracking-wide text-slate-700">Comentarios ({lista.length})</h4>
      {lista.map((c) => (
        <div key={c.id} className={`rounded-lg border-l-4 p-3 ${c.rol === 'Ingeniería' ? 'border-blue-700 bg-blue-50' : 'border-amber-500 bg-amber-50'}`}>
          <div className="text-xs font-bold text-slate-600">
            {c.rol === 'Ingeniería' ? `Ingeniería · ${c.autor}` : `Operario · ${c.autor}`} · {fechaHora(c.creado_en)}
          </div>
          <p className="whitespace-pre-wrap text-base font-medium text-slate-900">{c.texto}</p>
        </div>
      ))}
      <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={2} maxLength={1000} placeholder="Escribe un comentario" className={campo} />
      <button
        className={botonSuave}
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
  );
}
