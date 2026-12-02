import type { ImageMetadata } from 'astro';
import heroDesktop from '../assets/hero/vitalocio-hero-desktop.webp';
import heroMobile from '../assets/hero/vitalocio-hero-mobile.webp';

export interface HeroMedia {
  desktop: ImageMetadata;
  mobile: ImageMetadata;
}

export const heroMedia = {
  desktop: heroDesktop,
  mobile: heroMobile,
} as const satisfies HeroMedia;
