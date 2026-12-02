import type { ImageMetadata } from 'astro';
import logoLightDesktop from '../assets/brand/vitalocio-logo-light-desktop.webp';
import logoLightMobile from '../assets/brand/vitalocio-logo-light-mobile.webp';
import logoDarkDesktop from '../assets/brand/vitalocio-logo-dark-desktop.webp';
import logoDarkMobile from '../assets/brand/vitalocio-logo-dark-mobile.webp';

export interface BrandLogoPair {
  desktop: ImageMetadata;
  mobile: ImageMetadata;
}

export interface Brand {
  name: string;
  tagline: string;
  description: string;
  logoAlt: string;
  logos: {
    light: BrandLogoPair;
    dark: BrandLogoPair;
  };
}

export const brand = {
  name: 'VitalOcio',
  tagline: 'Ocio creativo para la vitalidad',
  description:
    'Promoción de la salud y prevención de la enfermedad a través de experiencias, programas y espacios.',
  logoAlt: 'VitalOcio',
  logos: {
    light: {
      desktop: logoLightDesktop,
      mobile: logoLightMobile,
    },
    dark: {
      desktop: logoDarkDesktop,
      mobile: logoDarkMobile,
    },
  },
} as const satisfies Brand;
