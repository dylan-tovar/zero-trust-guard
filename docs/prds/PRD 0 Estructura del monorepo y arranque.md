# PRD 0: Estructura del monorepo y arranque

Dec 5, 2026 · @Dylan

Explica cómo se arma el repositorio y en qué orden se construye todo, antes de escribir la primera línea del SDK. Es la base de los PRD 1 a 6 y deriva de Doc.

## Un repositorio, varios entregables

Todo el proyecto vive en un solo repositorio (monorepo). No son proyectos sueltos: son carpetas de un mismo repo que se construyen y prueban juntas, y de las que salen entregables distintos.

| Carpeta | Qué es | Cómo se distribuye |
| --- | --- | --- |
| `packages/guard-sdk` | El SDK de NestJS | Se publica en npm |
| `packages/guard-cli` | Comando `init` que instala y configura el SDK | Se publica en npm |
| `packages/contracts` | Tipos y esquemas compartidos: evento NDJSON y API interna | Interno al repo; se incluye al compilar el SDK |
| `packages/purple-bench` | Banco de pruebas | Se ejecuta desde el repo |
| `apps/demo-api` | API de ejemplo que el SDK protege | Imagen Docker |
| `apps/risk-engine` | Motor de riesgo y auditoría | Imagen Docker |
| `apps/console` | Consola en Next.js | Imagen Docker |
| `infra/terraform` | Infraestructura en AWS | No se distribuye; se aplica |
| `docs/` | Modelo de amenazas y decisiones | Vive en el repo |

Regla para ubicar algo: en `packages/` va código que otros importan; en `apps/` van programas que se ejecutan.

### Stack

| Necesidad | Herramienta |
| --- | --- |
| Gestor de paquetes y workspaces | pnpm |
| Orquestar build, test y lint | Turborepo |
| Lenguaje | TypeScript en todo el repo |
| SDK, demo y motor | NestJS |
| Consola | Next.js (App Router) y Tailwind v4 |
| Estado y datos | Redis y PostgreSQL |
| Entorno local | Docker Compose |
| Infraestructura | Terraform |
| Integración continua | GitHub Actions |

## Estructura de carpetas

El nombre del repositorio es una propuesta: `zero-trust-guard`.

```text
zero-trust-guard/
├── packages/
│   ├── contracts/        # tipos y esquemas compartidos
│   ├── guard-sdk/        # paquete npm: el SDK
│   ├── guard-cli/        # paquete npm: comando init
│   └── purple-bench/     # banco de pruebas
├── apps/
│   ├── demo-api/         # API NestJS que se protege
│   ├── risk-engine/      # motor de riesgo y auditoría
│   └── console/          # consola Next.js
├── infra/
│   └── terraform/
├── docs/
│   ├── THREAT-MODEL.md
│   └── DECISIONS.md
├── docker-compose.yml
├── pnpm-workspace.yaml
├── turbo.json
├── tsconfig.base.json
└── package.json
```

Cada paquete o app tiene su propio `package.json`, `tsconfig.json`, `src/`, `test/` y `README.md`. Cada app añade un `Dockerfile`.

Los PRD 1 a 6 describen qué va dentro de cada carpeta.

## Cómo dependen los paquetes

&#91;embedded content: dependencias entre paquetes · 6 carpetas\]

Las flechas muestran dependencias de código: quién importa a quién. La demo instala el SDK como lo haría un tercero. `purple-bench` y la consola no importan a la demo ni al motor: hablan con ellos por HTTP.

## Configuración raíz

Los archivos de la raíz hacen que las carpetas funcionen como un solo proyecto. Los valores son una propuesta.

**`pnpm-workspace.yaml`** declara qué carpetas son paquetes:

```yaml
packages:
  - 'packages/*'
  - 'apps/*'
```

**`turbo.json`** define las tareas y su orden. Con `dependsOn: ["^build"]`, Turborepo compila primero los paquetes de los que depende cada uno (en Turborepo 2 la clave es `tasks`; en versiones anteriores, `pipeline`):

```json
{
  "$schema": "https://turbo.build/schema.json",
  "tasks": {
    "build": { "dependsOn": ["^build"], "outputs": ["dist/**", ".next/**"] },
    "test": { "dependsOn": ["^build"] },
    "lint": {},
    "dev": { "cache": false, "persistent": true }
  }
}
```

**`package.json` raíz** es privado y solo tiene scripts que delegan en Turborepo:

```json
{
  "private": true,
  "scripts": {
    "build": "turbo run build",
    "test": "turbo run test",
    "lint": "turbo run lint",
    "dev": "turbo run dev",
    "up": "docker compose up -d redis postgres",
    "bench": "pnpm --filter purple-bench start"
  }
}
```

**`tsconfig.base.json`** fija el modo estricto (`strict: true`); cada paquete lo extiende con su propio `tsconfig.json`.

### Nombres de paquete

| Carpeta | Nombre en `package.json` | Publicado |
| --- | --- | --- |
| `packages/guard-sdk` | `@dylantovar/zero-trust-guard` | Sí, en npm |
| `packages/guard-cli` | `@dylantovar/zero-trust-guard-cli` | Sí, en npm |
| `packages/contracts` | `@dylantovar/contracts` | No, `private` |
| `packages/purple-bench` | `purple-bench` | No, `private` |
| `apps/*` | `demo-api`, `risk-engine`, `console` | No, `private` |

Un paquete usa a otro con `"@dylantovar/contracts": "workspace:*"` en sus dependencias, nunca con rutas relativas.

### Docker Compose y puertos

| Servicio | Puerto propuesto | Para qué |
| --- | --- | --- |
| `redis` | 6379 | Estado rápido |
| `postgres` | 5432 | Motor y demo, en esquemas separados |
| `demo-api` | 3000 | API que protege el SDK |
| `console` | 3001 | Consola |
| `risk-engine` | 4000 | Ingesta y API interna |

Durante el desarrollo, Compose levanta solo `redis` y `postgres`, y las apps corren con `pnpm dev`. Para una demo completa se levanta todo con el perfil `full`.

### Variables de entorno

Un `.env.example` en la raíz las documenta; `.env` nunca se sube al repositorio.

| Variable | La usan |
| --- | --- |
| `REDIS_URL` | demo-api (SDK), risk-engine |
| `DATABASE_URL` | demo-api, risk-engine |
| `ENGINE_URL`, `ENGINE_KEY` | demo-api (SDK), console |
| `PUBLIC_ORIGIN` | demo-api (SDK) |
| `WEBHOOK_URL`, `WEBHOOK_SECRET` | risk-engine |

## Arranque paso a paso (fase 0)

La fase 0 termina cuando existe un esqueleto que compila, con el SDK vacío instalado en la demo y un pipeline verde. Todavía no se escribe lógica de seguridad.

1. Crear el repositorio y el workspace de pnpm.
2. Añadir Turborepo, TypeScript y los archivos de la raíz.
3. Crear `packages/contracts` con un primer tipo, el del evento NDJSON.
4. Crear `packages/guard-sdk` con un módulo vacío que exporta `ZeroTrustModule` y `ZeroTrustGuard`.
5. Crear `apps/demo-api` con Nest CLI y enlazarla al SDK por el workspace.
6. Escribir `docker-compose.yml` con Redis y PostgreSQL.
7. Hacer que la demo arranque con el SDK cargado en modo `observe`, sin rechazar nada.
8. Añadir un workflow de GitHub Actions que instale, compile, pruebe y revise el código.
9. Dejar un test que pase y etiquetar el commit como fase 0.

Comandos de referencia. Antes del paso 5, cada carpeta necesita su `package.json` con el nombre de la tabla anterior; así `--workspace` encuentra el paquete.

```bash
mkdir zero-trust-guard && cd zero-trust-guard
git init && pnpm init
printf "packages:\n  - 'packages/*'\n  - 'apps/*'\n" > pnpm-workspace.yaml
pnpm add -Dw turbo typescript
mkdir -p packages/contracts/src packages/guard-sdk/src packages/purple-bench/src
mkdir -p apps infra/terraform docs

# después de crear los package.json de packages/*
(cd apps && pnpm dlx @nestjs/cli new demo-api --package-manager pnpm --skip-git)
pnpm add jose ioredis --filter ./packages/guard-sdk
pnpm add @dylantovar/zero-trust-guard --workspace --filter ./apps/demo-api

docker compose up -d redis postgres
pnpm install && pnpm build && pnpm test
```

### Cómo crear los `package.json`

Las carpetas de `packages/` no tienen generador: se crean a mano, una vez cada una. Las apps de NestJS ya traen el suyo cuando Nest CLI las crea. Cada paquete necesita tres archivos: `package.json`, `tsconfig.json` y `src/index.ts`.

`packages/guard-sdk/package.json`:

```json
{
  "name": "@dylantovar/zero-trust-guard",
  "version": "0.0.0",
  "main": "dist/index.js",
  "types": "dist/index.d.ts",
  "files": ["dist"],
  "scripts": {
    "build": "tsc -p tsconfig.json",
    "test": "echo \"sin tests todavía\"",
    "lint": "echo \"sin lint todavía\""
  },
  "peerDependencies": {
    "@nestjs/common": "^10 || ^11 || ^12",
    "@nestjs/core": "^10 || ^11 || ^12"
  }
}
```

`packages/contracts/package.json` es igual de corto, pero privado y sin `peerDependencies`:

```json
{
  "name": "@dylantovar/contracts",
  "version": "0.0.0",
  "private": true,
  "main": "dist/index.js",
  "types": "dist/index.d.ts",
  "scripts": { "build": "tsc -p tsconfig.json" }
}
```

`packages/purple-bench/package.json` solo necesita nombre, `private: true` y un script `start` provisional (`"start": "echo pendiente"`).

`tsconfig.json` de cada paquete:

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": { "outDir": "dist", "rootDir": "src", "declaration": true },
  "include": ["src"]
}
```

Y `src/index.ts` con una sola línea, `export {};`, para que `tsc` tenga algo que compilar. Los scripts `test` y `lint` provisionales hacen que `pnpm test` pase desde la fase 0; se reemplazan cuando haya pruebas reales.

Orden de ejecución: crea estos archivos, luego corre `pnpm install` en la raíz para que pnpm registre los paquetes, y después los comandos de Nest y de `pnpm add` de arriba.

Los nombres de opciones de los comandos pueden cambiar entre versiones de las herramientas; ante un error, la ayuda de cada comando (`--help`) manda.

**Se acepta cuando**

- `pnpm install && pnpm build && pnpm test` pasa desde la raíz.
- La demo arranca y responde `/health` con el SDK cargado.
- `docker compose up -d redis postgres` deja ambos servicios sanos.
- El pipeline de CI queda en verde.

## Orden de construcción

Se construye por versiones. Cada una se cierra, con pruebas y README, antes de empezar la siguiente.

| Versión | Qué se construye | PRD | Necesita antes |
| --- | --- | --- | --- |
| Fase 0 | Esqueleto del monorepo, Compose y CI | Este | Nada |
| v0.1 | SDK, modos de adopción, CLI de instalación y API demo | 1 y 2 | Fase 0 |
| v0.2 | Motor, puntaje y auditoría; eventos del SDK | 3 | v0.1 |
| v0.3 | API interna y consola | 4 | v0.2 |
| v0.4 | `purple-bench` y reporte de métricas | 5 | v0.2 (v0.3 mejora el análisis) |
| v0.5 | Terraform, CI/CD completo y observabilidad | 6 | v0.4 |

## Convenciones

- Dependencias entre paquetes siempre con `workspace:*`.
- Commits pequeños, con el componente como prefijo (por ejemplo `sdk:` o `engine:`). Es una propuesta.
- `docs/THREAT-MODEL.md` se empieza en v0.1 y `docs/DECISIONS.md` se actualiza cada vez que se toma una decisión de diseño.
- Cada paquete y app tiene un README con cómo ejecutarlo y probarlo.
- Para publicar `guard-sdk` se usa un flujo de versionado simple; Changesets es una opción a evaluar.

## Preguntas abiertas

- [x] ¿Cuál será el scope de npm? `@dylantovar`.
- [ ] ¿`contracts` se incluye dentro del SDK al compilar o se publica aparte?
- [ ] ¿Se usa Changesets o versionado manual?
- [ ] ¿El repositorio es público desde el inicio o después de v0.1?
