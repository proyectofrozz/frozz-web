import { createFileRoute } from '@tanstack/react-router';
import { ChevronRight, ClipboardList, HardHat } from 'lucide-react';

export const Route = createFileRoute('/')({
  head: () => ({ meta: [{ title: 'FROZZ MES — Producción' }] }),
  component: Inicio,
});

const ENTRADAS = [
  { href: '/estacion', titulo: 'Operarios', texto: 'Trabajo asignado por estación y reporte de avance', Icono: HardHat },
  { href: '/planeacion', titulo: 'Ingeniería y Gerencia', texto: 'Planeación del día y resultados. Acceso con clave', Icono: ClipboardList },
];

function Inicio() {
  return (
    <main className="grid min-h-screen place-items-center bg-slate-50 p-6 text-slate-900">
      <div className="w-full max-w-md">
        <div className="text-sm font-semibold uppercase tracking-[0.35em] text-blue-800">Frozz</div>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">Seguimiento de producción</h1>
        <p className="mt-1 text-slate-500">Seleccione su perfil para continuar.</p>
        <nav className="mt-8 divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white">
          {ENTRADAS.map(({ href, titulo, texto, Icono }) => (
            <a key={href} href={href} className="group flex items-center gap-4 px-5 py-5 transition hover:bg-slate-50">
              <Icono className="h-6 w-6 shrink-0 text-blue-800" strokeWidth={1.5} />
              <span className="flex-1">
                <span className="block text-lg font-semibold">{titulo}</span>
                <span className="block text-sm text-slate-500">{texto}</span>
              </span>
              <ChevronRight className="h-5 w-5 text-slate-400 group-hover:text-blue-800" />
            </a>
          ))}
        </nav>
      </div>
    </main>
  );
}
