import { createFileRoute } from '@tanstack/react-router';
import { ClipboardList, HardHat } from 'lucide-react';
import { AZUL, Encabezado } from '@/lib/frozz';

export const Route = createFileRoute('/')({
  head: () => ({ meta: [{ title: 'FROZZ MES — Producción' }] }),
  component: Inicio,
});

const ENTRADAS = [
  { href: '/estacion', titulo: 'Operarios', texto: 'Consulta el trabajo asignado a tu estación y reporta el avance.', Icono: HardHat, fondo: 'linear-gradient(135deg, #9a3412, #ea580c)' },
  { href: '/planeacion', titulo: 'Ingeniería y Gerencia', texto: 'Asigna el trabajo del día y revisa los resultados. Requiere clave.', Icono: ClipboardList, fondo: AZUL },
];

function Inicio() {
  return (
    <main className="min-h-screen bg-background text-foreground">
      <Encabezado titulo="Seguimiento de Producción" />
      <div className="mx-auto grid max-w-4xl gap-6 p-6 md:grid-cols-2 md:pt-16">
        {ENTRADAS.map(({ href, titulo, texto, Icono, fondo }) => (
          <a key={href} href={href} className="rounded-3xl p-8 text-white shadow-lg transition hover:-translate-y-1" style={{ background: fondo }}>
            <Icono className="h-12 w-12" />
            <h2 className="mt-6 text-3xl font-black">{titulo}</h2>
            <p className="mt-2 text-base text-white/90">{texto}</p>
          </a>
        ))}
      </div>
    </main>
  );
}
