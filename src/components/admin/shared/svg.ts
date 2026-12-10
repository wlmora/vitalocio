import { defineComponent, h } from 'vue';
import type { VNode } from 'vue';

/**
 * Iconos SVG inline para las islas Vue (spec 02 §11.3): `stroke="currentColor"`
 * y `fill="none"`, siempre decorativos (`aria-hidden`), porque el texto visible
 * nunca depende del color. `@lucide/astro` queda para los componentes Astro.
 *
 * Uso: `<Check :size="16" />` — el `size` por defecto es 24.
 */

const iconProps = { size: { type: Number, default: 24 } } as const;

function makeIcon(name: string, children: () => VNode[]) {
  return defineComponent({
    name,
    props: iconProps,
    setup(props) {
      return () =>
        h(
          'svg',
          {
            xmlns: 'http://www.w3.org/2000/svg',
            width: props.size,
            height: props.size,
            viewBox: '0 0 24 24',
            fill: 'none',
            stroke: 'currentColor',
            'stroke-width': 2,
            'stroke-linecap': 'round',
            'stroke-linejoin': 'round',
            'aria-hidden': 'true',
            focusable: 'false',
          },
          children(),
        );
    },
  });
}

export const X = makeIcon('IconX', () => [
  h('path', { d: 'M18 6 6 18' }),
  h('path', { d: 'm6 6 12 12' }),
]);

export const ChevronLeft = makeIcon('IconChevronLeft', () => [h('path', { d: 'm15 18-6-6 6-6' })]);

export const ChevronRight = makeIcon('IconChevronRight', () => [h('path', { d: 'm9 18 6-6-6-6' })]);

export const Inbox = makeIcon('IconInbox', () => [
  h('path', { d: 'M22 12h-6l-2 3h-4l-2-3H2' }),
  h('path', {
    d: 'M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z',
  }),
]);

export const Check = makeIcon('IconCheck', () => [h('path', { d: 'M20 6 9 17l-5-5' })]);

export const TriangleAlert = makeIcon('IconTriangleAlert', () => [
  h('path', { d: 'm21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z' }),
  h('path', { d: 'M12 9v4' }),
  h('path', { d: 'M12 17h.01' }),
]);

export const CircleCheck = makeIcon('IconCircleCheck', () => [
  h('circle', { cx: '12', cy: '12', r: '10' }),
  h('path', { d: 'm9 12 2 2 4-4' }),
]);

export const Info = makeIcon('IconInfo', () => [
  h('circle', { cx: '12', cy: '12', r: '10' }),
  h('path', { d: 'M12 16v-4' }),
  h('path', { d: 'M12 8h.01' }),
]);

export const Plus = makeIcon('IconPlus', () => [
  h('path', { d: 'M5 12h14' }),
  h('path', { d: 'M12 5v14' }),
]);

export const Users = makeIcon('IconUsers', () => [
  h('path', { d: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2' }),
  h('circle', { cx: '9', cy: '7', r: '4' }),
  h('path', { d: 'M22 21v-2a4 4 0 0 0-3-3.87' }),
  h('path', { d: 'M16 3.13a4 4 0 0 1 0 7.75' }),
]);

export const UserPlus = makeIcon('IconUserPlus', () => [
  h('path', { d: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2' }),
  h('circle', { cx: '9', cy: '7', r: '4' }),
  h('path', { d: 'M19 8v6' }),
  h('path', { d: 'M22 11h-6' }),
]);

export const HeartPulse = makeIcon('IconHeartPulse', () => [
  h('path', {
    d: 'M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z',
  }),
  h('path', { d: 'M3.22 13H9.5l.5-1 2 4.5 2-7 1.5 3.5h5.27' }),
]);

export const CalendarPlus = makeIcon('IconCalendarPlus', () => [
  h('path', { d: 'M8 2v4' }),
  h('path', { d: 'M16 2v4' }),
  h('rect', { width: 18, height: 18, x: 3, y: 4, rx: 2 }),
  h('path', { d: 'M3 10h18' }),
  h('path', { d: 'M12 14v4' }),
  h('path', { d: 'M10 16h4' }),
]);

export const Clock = makeIcon('IconClock', () => [
  h('circle', { cx: 12, cy: 12, r: 10 }),
  h('polyline', { points: '12 6 12 12 16 14' }),
]);

export const MapPin = makeIcon('IconMapPin', () => [
  h('path', {
    d: 'M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0',
  }),
  h('circle', { cx: 12, cy: 10, r: 3 }),
]);
