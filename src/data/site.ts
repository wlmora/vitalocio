export interface NavItem {
  label: string;
  href: string;
}

export interface SiteConfig {
  url: string;
  name: string;
  title: string;
  description: string;
  locale: string;
  themeColor: { light: string; dark: string };
  ogImageAlt: string;
  contactEmail?: string;
  nav: readonly NavItem[];
  cta?: NavItem;
  footerNav: readonly { title: string; items: readonly NavItem[] }[];
}

const config = {
  url: 'https://vitalocio.com',
  name: 'VitalOcio',
  title: 'VitalOcio — Ocio creativo para la vitalidad',
  description:
    'Experiencias, programas y espacios que cultivan tu salud y bienestar desde el ocio creativo. Descubre VitalOcio.',
  locale: 'es-CO',
  themeColor: { light: '#F9FAF8', dark: '#061826' },
  ogImageAlt: 'Mujer meditando al aire libre frente a un paisaje natural y urbano.',
  nav: [{ label: 'Manifiesto', href: '/#manifiesto' }],
  cta: { label: 'Conoce VitalOcio', href: '/#manifiesto' },
  footerNav: [
    {
      title: 'VitalOcio',
      items: [{ label: 'Manifiesto', href: '/#manifiesto' }],
    },
  ],
} as const satisfies SiteConfig;

/**
 * Export tipado como `SiteConfig` para que los consumidores puedan comprobar
 * propiedades opcionales como `contactEmail` sin perder la validación `satisfies`.
 */
export const siteConfig: SiteConfig = config;
