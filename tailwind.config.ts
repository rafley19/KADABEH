import type { Config } from 'tailwindcss';

const config: Config = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['var(--font-sans)', 'system-ui', '-apple-system', 'sans-serif'],
        serif: ['var(--font-serif)', 'Georgia', 'serif'],
      },
      colors: {
        canvas: '#F5F5F4',
        surface: '#FFFFFF',
        ink: {
          DEFAULT: '#111111',
          muted: '#6B6B68',
          subtle: '#9A9A95',
        },
        hairline: '#EAEAE8',
      },
    },
  },
  plugins: [],
};

export default config;
