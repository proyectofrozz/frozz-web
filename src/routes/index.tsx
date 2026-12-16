import { createFileRoute } from '@tanstack/react-router';
import { ArrowRight, HardHat, LayoutDashboard, Lock } from 'lucide-react';

export const Route = createFileRoute('/')({
  head: () => ({ meta: [{ title: 'FROZZ MES — Producción' }] }),
  component: Inicio,
});

const ENTRADAS = [
  {
    href: '/estacion', titulo: 'Operarios', enfoque: 'Piso de planta', texto: 'Trabajo asignado a tu estación, planos y reporte de avance.',
    etiqueta: 'Acceso directo', Icono: HardHat,
    borde: 'border-t-orange-500 hover:border-orange-300', icono: 'bg-orange-50 text-orange-700',
  },
  {
    href: '/planeacion', titulo: 'Ingeniería y Gerencia', enfoque: 'Planeación y métricas', texto: 'Asignaciones del día, resultados e indicadores de producción.',
    etiqueta: 'Requiere clave', Icono: LayoutDashboard,
    borde: 'border-t-blue-700 hover:border-blue-300', icono: 'bg-blue-50 text-blue-800',
  },
];

function Inicio() {
  return (
    <main className="relative flex min-h-screen flex-col items-center overflow-hidden p-6 text-slate-900" style={{ background: 'linear-gradient(135deg, #08396b 0%, #0d5ca8 60%, #1b7fc4 100%)' }}>
      {/* Franjas inclinadas, inspiradas en los trazos de la marca */}
      <div aria-hidden className="pointer-events-none absolute -left-1/4 bottom-[14%] h-28 w-[150%] -rotate-[9deg] bg-[#6ec1e4]/25" />
      <div aria-hidden className="pointer-events-none absolute -left-1/4 bottom-[4%] h-10 w-[150%] -rotate-[9deg] bg-white/15" />
      <div className="relative flex w-full flex-1 items-center justify-center">
        <div className="w-full max-w-3xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
          <header className="flex items-center gap-4 border-b border-slate-200 px-8 py-7">
            <div className="border-r border-slate-200 pr-5">
              <div className="text-3xl font-black italic tracking-tight text-[#0d5ca8]">FROZZ</div>
              <div className="text-[10px] font-semibold uppercase tracking-[0.45em] text-slate-500">Colombia</div>
            </div>
            <h1 className="text-2xl font-semibold tracking-tight">Seguimiento de producción</h1>
          </header>

          <div className="px-8 py-7">
            <p className="text-slate-600">Seleccione su perfil para continuar.</p>
            <nav className="mt-4 grid gap-4 sm:grid-cols-2">
              {ENTRADAS.map(({ href, titulo, enfoque, texto, etiqueta, Icono, borde, icono }) => (
                <a key={href} href={href} className={`group flex flex-col rounded-xl border border-t-4 border-slate-200 bg-white p-5 transition hover:-translate-y-0.5 hover:shadow-lg ${borde}`}>
                  <span className={`grid h-11 w-11 place-items-center rounded-lg ${icono}`}>
                    <Icono className="h-6 w-6" strokeWidth={1.75} />
                  </span>
                  <span className="mt-4 text-xs font-semibold uppercase tracking-wider text-slate-500">{enfoque}</span>
                  <span className="text-lg font-semibold">{titulo}</span>
                  <span className="mt-1 flex-1 text-sm text-slate-600">{texto}</span>
                  <span className="mt-5 flex items-center justify-between border-t border-slate-100 pt-3 text-sm font-semibold text-slate-700">
                    <span className="flex items-center gap-1.5">
                      {href === '/planeacion' && <Lock className="h-3.5 w-3.5" />}
                      {etiqueta}
                    </span>
                    <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" />
                  </span>
                </a>
              ))}
            </nav>
          </div>
        </div>
      </div>
      <footer className="relative pt-6 text-xs text-white/80">FROZZ Colombia S.A.S. · Sistema de ejecución de manufactura</footer>
    </main>
  );
}
