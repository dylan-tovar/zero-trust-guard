---
title: Usa un agente de código con IA
description: Una skill que le enseña a tu agente a agregar el guard sin romper tu API.
sidebar:
  order: 4
---

El repositorio incluye una skill, [`zero-trust-guard-setup`](https://github.com/dylan-tovar/zero-trust-guard/tree/main/skills/zero-trust-guard-setup), que le enseña a un agente de código a instalar el guard, endurecerlo y depurarlo.

## Agrégala a tu proyecto

Para Claude Code:

```bash
git clone https://github.com/dylan-tovar/zero-trust-guard
mkdir -p <tu-proyecto>/.claude/skills
cp -r zero-trust-guard/skills/zero-trust-guard-setup <tu-proyecto>/.claude/skills/
```

Después, en tu proyecto, pídele:

> Agrega zero-trust-guard a esta API

## Qué hace el agente

1. Revisa tu proyecto: versión de NestJS, cómo se carga la configuración, autenticación, Redis, proxies y webhooks.
2. Muestra el plan del instalador antes de escribir nada.
3. Instala el guard en modo `observe`, donde no se rechaza nada.
4. Sugiere qué rutas son públicas y cuáles necesitan un [puntaje de confianza](/zero-trust-guard/es/concepts/trust-score/) más alto.
5. Comprueba que la app se comporta como antes e informa lo que no pudo verificar.

## Qué no hace

- Pasar a un modo más estricto sin tu aprobación y sin evidencia de tráfico real.
- Leer o editar archivos `.env` con valores reales.
- Tomar el id de sesión de un token que no verificó.
- Afirmar que algo está protegido si no lo probó.

Son instrucciones que el agente sigue, no una barrera técnica. Revisa sus cambios como los de cualquier persona.

Siguiente: [marca tus rutas](/zero-trust-guard/es/start/mark-your-routes/).
