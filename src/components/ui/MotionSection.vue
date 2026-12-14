<script lang="ts">
/**
 * Variantes compartidas de entrada para las islas del portal.
 *
 * - Curva única del proyecto (`--ease-expo`): cubic-bezier(0.16, 1, 0.3, 1).
 * - Entrada desde `opacity: 0, y: 12, scale: 0.98` (nunca desde 0 a secas).
 * - El stagger (70 ms) lo orquesta el contenedor (`containerVariants`);
 *   cada tarjeta participa con `itemVariants` y las etiquetas `hidden`/`show`.
 *
 * Sin anotación de tipos de la librería: `motion-v` tipa `variants` con su
 * propio `VariantType`, incompatible en papel con el `Variants` reexportado.
 */
export const containerVariants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.07 } },
};

export const itemVariants = {
  hidden: { opacity: 0, y: 12, scale: 0.98 },
  show: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { duration: 0.45, ease: [0.16, 1, 0.3, 1] },
  },
};
</script>

<script setup lang="ts">
import { MotionConfig, motion } from 'motion-v';

/**
 * Wrapper de movimiento para las vistas de `/mi-espacio` y `/acceso`.
 *
 * Envuelve el contenido en `<MotionConfig reducedMotion="user">` (con
 * `prefers-reduced-motion` las transformaciones se desactivan y solo queda
 * el fundido de opacidad) y en un contenedor `motion.div` que propaga las
 * etiquetas `hidden` → `show` a los hijos animados (`motion.*` con
 * `:variants="itemVariants"`), escalonando su entrada.
 */
</script>

<template>
  <MotionConfig reducedMotion="user">
    <motion.div initial="hidden" animate="show" :variants="containerVariants">
      <slot />
    </motion.div>
  </MotionConfig>
</template>
