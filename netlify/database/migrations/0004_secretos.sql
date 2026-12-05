-- Secretos internos del aula. La clave para firmar sesiones se genera sola la primera vez que se usa.
-- Esta tabla nunca se envía al navegador.
CREATE TABLE IF NOT EXISTS secretos (
  clave TEXT PRIMARY KEY,
  valor TEXT NOT NULL,
  creado TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
