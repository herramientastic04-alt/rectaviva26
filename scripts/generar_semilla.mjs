// Genera la migración con el contenido inicial a partir de public/js/semilla.js.
// Uso: npm run semilla  (solo antes del primer despliegue; no modifiques migraciones ya aplicadas).
import { writeFileSync } from 'node:fs';
import semilla from '../public/js/semilla.js';

const lit = (t) => `$rv$${String(t)}$rv$`;
const filas = semilla.map((p) =>
  `(${p.id}, ${lit(p.titulo)}, ${lit(p.sesion)}, ${lit(p.resumen)}, ${lit(p.portada)}, ${lit(p.color)}, ${p.orden}, ${lit(JSON.stringify(p.bloques))}::jsonb, TRUE)`,
);
const sql = `-- Contenido inicial del aula virtual Recta Viva (5 sesiones).
INSERT INTO publicaciones (id, titulo, sesion, resumen, portada, color, orden, bloques, publicada) VALUES
${filas.join(',\n')}
ON CONFLICT (id) DO NOTHING;

SELECT setval(pg_get_serial_sequence('publicaciones', 'id'), GREATEST((SELECT MAX(id) FROM publicaciones), 1));
`;
writeFileSync(new URL('../netlify/database/migrations/0002_contenido_inicial.sql', import.meta.url), sql);
console.log('Migración generada con', semilla.length, 'publicaciones');
