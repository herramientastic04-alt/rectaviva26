-- Usuarios con nombre de usuario (sin correo obligatorio), administradores y aviso de clave temporal.
ALTER TABLE usuarios ALTER COLUMN email DROP NOT NULL;
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS usuario TEXT UNIQUE;
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS es_admin BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS cambiar_clave BOOLEAN NOT NULL DEFAULT FALSE;

-- Docente administrador inicial. Usuario: docenteadmin. Clave inicial: recta12345 (se guarda solo su huella cifrada).
INSERT INTO usuarios (nombre, usuario, rol, estado, es_admin, cambiar_clave, clave_hash)
VALUES ('Docente administrador', 'docenteadmin', 'docente', 'activo', TRUE, TRUE,
  'scrypt$LGrfYZ8cQdU7Dq0HdfnFBQ==$1GEwXGpVTqUhsxx1Q5AWi1xON8XysQoZQFfk+uUzn6OGAEDWs1nsd/utHSfovSLu1mh77eF7vUKNeW6OEDTEqA==')
ON CONFLICT (usuario) DO NOTHING;
