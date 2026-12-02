/**
 * ESLint del paquete backend-node.
 *
 * Alcance: TypeScript de la API en src/. Quedan fuera, de forma acotada:
 * - dist/: salida de tsc.
 * - test/: dobles de prueba con `any` y estilo propio de los tests.
 * - db/ y scripts/: JavaScript de Node (migraciones, demo) sin tsconfig de la API.
 *
 * No se activan las reglas type-checked de typescript-eslint. El paquete ya
 * ejecuta TypeScript estricto con `npm run typecheck`. Esas reglas marcarían
 * `req.body` de Express (`any`) en casi todas las rutas sin añadir seguridad.
 *
 * Excepción de regla: `no-empty` permite `catch` vacíos. En las transacciones
 * MySQL (almacenes, rate limits y disponibilidad pública) se ignora un rollback
 * fallido para re-lanzar el error original de la transacción.
 */
import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: ['dist/**', 'node_modules/**', 'test/**', 'db/**', 'scripts/**'],
  },
  {
    files: ['src/**/*.ts'],
    extends: [eslint.configs.recommended, ...tseslint.configs.recommended],
    rules: {
      'no-empty': ['error', { allowEmptyCatch: true }],
    },
  },
);
