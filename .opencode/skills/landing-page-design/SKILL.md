---
name: landing-page-design
description: Sistema de diseño visual, tokens de marca, efectos de luz orgánica y estructura de conversión para VitalOcio.
---
# Sistema de Diseño y Landing Page — VitalOcio

## 1. Esencia Visual ("Ocio creativo para la vitalidad")
- **Personalidad:** Orgánica, luminosa, humana y clínica-cálida. Evitar estética cyberpunk agresiva o plantillas genéricas de IA.
- **Tipografía:** Combinar una fuente *Serif* editorial expresiva y cálida para titulares principales (ej. *Lora* o *Playfair Display* con cursiva para palabras clave de vitalidad) con una *Sans-serif* geométrica limpia y muy legible para cuerpo e interfaz (ej. *Plus Jakarta Sans* o *DM Sans*).
- **Efectos de Luz y Ondas Orgánicas:**
  - Usar halos radiales difusos (`radial-gradient` con `blur` suave) y ondas SVG fluidas de bajo peso que integren los colores de marca sin bloquear la lectura.
  - En botones principales y tarjetas activas, aplicar resplandores sutiles (*glow* orgánico) que reaccionen al foco/hover respetando `prefers-reduced-motion`.

## 2. Sistema de Tokens Semánticos (`src/styles/global.css`)
Definir mediante `@theme` de Tailwind CSS v4 y variables CSS para `:root` (claro) y `.dark` (oscuro):
- **Fondos (`--color-bg-primary`, `--color-bg-surface`, `--color-bg-elevated`):**
  - Claro: Blanco cálido orgánico (`#F9FAF8`) y tarjetas blanco puro (`#FFFFFF`) con bordes sutiles.
  - Oscuro: Azul marino profundo (`#061826`) y tarjetas marino translúcido (`#0B253A`).
- **Texto (`--color-text-primary`, `--color-text-secondary`):**
  - Claro: Azul marino oscuro (`#061826`) y gris pizarra (`#475569`) con contraste mínimo WCAG AA.
  - Oscuro: Blanco marfil (`#F8FAFC`) y gris hielo (`#CBD5E1`).
- **Acentos de Marca y Pilares:**
  - `--color-brand-cyan`: `#00C4CC` (Pulso vital / Acción principal)
  - `--color-brand-lime`: `#84CC16` (Naturaleza / Crecimiento)
  - `--color-brand-amber`: `#F59E0B` (Energía solar / Calidez)
  - `--color-brand-magenta`: `#D946EF` (Conexión / Creatividad)
  - `--color-brand-navy`: `#0A2540` (Confianza institucional)

## 3. Reglas de Maquetación en Astro (Zero-JS)
1. **Hero de Alto Impacto:** Usar imagen de fondo con degradado direccional hacia el lado izquierdo (`linear-gradient(90deg, #061826 0%, rgba(6,24,38,0.85) 45%, transparent 100%)`) para garantizar legibilidad perfecta del titular, subtítulo y CTA sin depender de JavaScript.
2. **Banda de Pilares:** Presentar los pilares de VitalOcio con iconografía lineal limpia, bordes luminosos sutiles y tarjetas estáticas `.astro`.
3. **Selector de Perfil / Intención:** Sección interactiva ligera que oriente a Personas/Familias (`member`), Profesionales/Espacios (`host_partner`) y Empresas (`corporate_client`) hacia el flujo de ingreso.
4. **Optimización de Activos:** Usar `<Image />` de `astro:assets` para fotografías y SVG limpio para logotipos y ondas decorativas.
