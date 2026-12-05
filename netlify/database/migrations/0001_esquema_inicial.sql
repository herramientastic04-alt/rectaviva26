CREATE TABLE IF NOT EXISTS usuarios (
  id SERIAL PRIMARY KEY,
  nombre TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  rol TEXT NOT NULL DEFAULT 'estudiante',
  estado TEXT NOT NULL DEFAULT 'invitado',
  grupo TEXT NOT NULL DEFAULT '9.01',
  clave_hash TEXT,
  google_sub TEXT,
  recuperar_hash TEXT,
  recuperar_vence TIMESTAMPTZ,
  intentos INTEGER NOT NULL DEFAULT 0,
  bloqueado_hasta TIMESTAMPTZ,
  avisos_correo BOOLEAN NOT NULL DEFAULT TRUE,
  creado TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ultimo_ingreso TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS publicaciones (
  id SERIAL PRIMARY KEY,
  titulo TEXT NOT NULL,
  sesion TEXT NOT NULL DEFAULT '',
  resumen TEXT NOT NULL DEFAULT '',
  portada TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT '#1d5842',
  orden INTEGER NOT NULL DEFAULT 0,
  bloques JSONB NOT NULL DEFAULT '[]'::jsonb,
  publicada BOOLEAN NOT NULL DEFAULT TRUE,
  autor_id INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  creada TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actualizada TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS respuestas (
  id SERIAL PRIMARY KEY,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  publicacion_id INTEGER NOT NULL REFERENCES publicaciones(id) ON DELETE CASCADE,
  bloque TEXT NOT NULL,
  puntaje NUMERIC NOT NULL DEFAULT 0,
  total NUMERIC NOT NULL DEFAULT 0,
  detalle JSONB,
  actualizada TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (usuario_id, publicacion_id, bloque)
);

CREATE TABLE IF NOT EXISTS entregas (
  id SERIAL PRIMARY KEY,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  publicacion_id INTEGER NOT NULL REFERENCES publicaciones(id) ON DELETE CASCADE,
  bloque TEXT NOT NULL,
  texto TEXT NOT NULL DEFAULT '',
  archivo_clave TEXT,
  archivo_nombre TEXT,
  archivo_tipo TEXT,
  retro TEXT,
  valoracion TEXT,
  creada TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revisada TIMESTAMPTZ,
  UNIQUE (usuario_id, publicacion_id, bloque)
);

CREATE TABLE IF NOT EXISTS comentarios (
  id SERIAL PRIMARY KEY,
  publicacion_id INTEGER NOT NULL REFERENCES publicaciones(id) ON DELETE CASCADE,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  texto TEXT NOT NULL,
  creado TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notificaciones (
  id SERIAL PRIMARY KEY,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  texto TEXT NOT NULL,
  enlace TEXT NOT NULL DEFAULT '',
  leida BOOLEAN NOT NULL DEFAULT FALSE,
  creada TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ajustes (
  clave TEXT PRIMARY KEY,
  valor TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_publicaciones_orden ON publicaciones (publicada, orden, id);
CREATE INDEX IF NOT EXISTS idx_respuestas_usuario ON respuestas (usuario_id);
CREATE INDEX IF NOT EXISTS idx_entregas_publicacion ON entregas (publicacion_id);
CREATE INDEX IF NOT EXISTS idx_entregas_revisada ON entregas (revisada);
CREATE INDEX IF NOT EXISTS idx_comentarios_publicacion ON comentarios (publicacion_id, creado DESC);
CREATE INDEX IF NOT EXISTS idx_notificaciones_usuario ON notificaciones (usuario_id, creada DESC);
CREATE INDEX IF NOT EXISTS idx_usuarios_rol ON usuarios (rol);

INSERT INTO ajustes (clave, valor) VALUES
  ('codigo_clase', 'RECTAVIVA901'),
  ('registro_abierto', 'si'),
  ('nombre_curso', 'Matemáticas 9.01, Función lineal')
ON CONFLICT (clave) DO NOTHING;
