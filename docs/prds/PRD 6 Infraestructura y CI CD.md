# PRD 6: Infraestructura y CI/CD

Dec 5, 2026 · @Dylan

Describe cómo se despliega el sistema en AWS con Terraform y cómo el pipeline lo prueba y publica (v0.5). Deriva de Doc.

## Propósito y entornos

Todo el sistema se levanta con un comando en local y se despliega en AWS desde código, de forma efímera: se crea para la demo y se destruye después.

| Entorno | Cómo se levanta | Contiene |
| --- | --- | --- |
| Local | `docker compose up` | Redis, PostgreSQL, motor, consola, API demo y `purple-bench` |
| AWS | Terraform | La misma pila en servicios gestionados |
| CI | GitHub Actions | Pruebas, escaneos y publicación del paquete |

**No incluye:** alta disponibilidad, Redis Cluster, multi-región ni Kubernetes (queda para la CKA).

## Recursos AWS

| Recurso | Función | Se conecta con |
| --- | --- | --- |
| VPC con subredes públicas y privadas | Red del entorno | Todos |
| ALB | Entrada HTTPS | API demo |
| ECS Fargate | Tres servicios: API demo, motor y consola | Redis, PostgreSQL, Secrets Manager |
| ECR | Repositorio de imágenes | ECS |
| RDS PostgreSQL | Políticas, sesiones, incidentes y auditoría | Motor y API demo, en esquemas separados |
| ElastiCache Redis, sin modo cluster | Bloqueos, `jti`, límites y puntaje | API demo (SDK) y motor |
| Secrets Manager | Claves de verificación, `ENGINE_KEY` y credenciales de base de datos | Tareas de ECS |
| CloudWatch | Logs, métricas y alarmas | Todos |

Solo el ALB es accesible desde Internet. El motor y la consola quedan en subredes privadas; el acceso a la consola se decide en las preguntas abiertas.

## Seguridad de la infraestructura

| Control | Regla |
| --- | --- |
| IAM | Un rol por servicio de ECS, con permisos mínimos; nada de permisos comodín |
| Secretos | En Secrets Manager; nunca en variables en claro, imágenes ni repositorio |
| Red | Solo el ALB es público. RDS, ElastiCache, motor y consola en subredes privadas |
| Grupos de seguridad | ALB a API demo; API demo y motor a Redis; motor a RDS; consola al motor |
| Cifrado | En reposo en RDS y ElastiCache; TLS en el ALB y entre servicios cuando sea posible |
| Contenedores | Usuario sin privilegios e imágenes base mínimas |
| CI a AWS | OIDC de GitHub Actions, sin credenciales de larga duración |

## Pipeline de CI/CD

GitHub Actions ejecuta estas etapas en orden. Las herramientas de escaneo son ejemplos y se eligen al construirlo.

1. Lint y comprobación de tipos.
2. Pruebas unitarias.
3. Pruebas de integración con Redis y PostgreSQL como servicios.
4. Build del paquete y de las imágenes.
5. Escaneo de dependencias (por ejemplo `npm audit`).
6. Escaneo de imágenes (por ejemplo Trivy).
7. Escaneo de infraestructura como código (por ejemplo Checkov).
8. `terraform plan` con credenciales OIDC.
9. `terraform apply` solo con aprobación manual.
10. Publicación del paquete en npm, solo al crear una etiqueta de versión.

Una corrida reducida de `purple-bench` en CI como control de regresión es deseable (P1).

## Observabilidad y costo

Los logs son JSON estructurado y nunca incluyen tokens, pruebas DPoP ni contraseñas.

| Qué se observa | Alarma |
| --- | --- |
| `engine:heartbeat` | Ausente: el motor está caído |
| Respuestas 5xx del ALB y de la API demo | Subida sostenida |
| Eventos descartados por el SDK | Cualquier aumento, porque puede ocultar un ataque |
| Latencia de ingesta del motor | Sobre el umbral que se fije |
| Fallos de webhook | Reintentos agotados |

**Costo.** Estos servicios pueden cobrar. Se define un presupuesto con alertas en AWS Budgets antes del primer `terraform apply`, y el entorno se destruye con `terraform destroy` al terminar la demo.

## Requisitos y criterios de aceptación

| ID | Requisito | Se acepta cuando | Prioridad |
| --- | --- | --- | --- |
| INF-01 | AWS con Terraform: ALB, ECS Fargate, RDS, ElastiCache sin modo cluster, ECR, Secrets Manager y CloudWatch | El entorno se crea y se destruye desde código y la demo responde tras el ALB | P0 |
| INF-02 | GitHub Actions con OIDC, pruebas y escaneo de dependencias, imágenes e IaC | El pipeline pasa de punta a punta sin credenciales de larga duración | P0 |
| INF-03 | Compose local con todos los servicios | `docker compose up` deja el sistema listo para `purple-bench` | P0 |
| INF-04 | Presupuesto con alertas | Existe antes del primer `terraform apply` | P0 |

## Riesgos

| Riesgo | Mitigación |
| --- | --- |
| Costos de AWS | Presupuesto con alertas y entorno efímero |
| Secretos filtrados en el repositorio | Secrets Manager y escaneo en CI |
| Cambios de IaC aplicados por error | `apply` solo con aprobación manual |
| Distancia entre local y AWS | Las mismas imágenes en ambos entornos |

## Preguntas abiertas

- [ ] ¿En qué región de AWS se despliega?
- [ ] ¿Cómo se accede a la consola: túnel, VPN o lista de IP permitidas?
- [ ] ¿Se usa un dominio propio con TLS en el ALB o solo el nombre que da AWS?
- [ ] ¿Qué herramientas de escaneo se eligen?
