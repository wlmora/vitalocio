# Factory Kaizen — Lecciones Codificadas de VitalOcio

Registro vivo de fallos detectados en auditorías o pruebas reales y la regla estructural que los previene. Todo agente debe consultarlo antes de planificar o construir.

| Fecha / Ticket | Fallo Detectado | Regla / Guardrail Aplicado |
| :--- | :--- | :--- |
| **Fase 1B** | `e.trim is not a function` en validadores Vue sobre `<input type="number">`. | Convertir siempre con `String(v ?? '').trim()` en validadores de `useForm`. |
| **Fase 1B** | `<datalist>` mostraba el nombre seleccionado pero dejaba el `profile_id` vacío. | En selectores de perfil, resolver match exacto y ofrecer lista interactiva clicable. |
| **T-001** | `BrandLogo` en `header--overlay` se volvía invisible al activar modo claro. | Forzar variante `dark` de `BrandLogo` siempre que el `Header` esté en `overlay`. |
| **CI/CD** | `NODE_ENV=production` global omitía `devDependencies` (`@astrojs/check`) en CI. | Mantener `npm ci --include=dev` en el pipeline y validar con `npm run verify`. |
