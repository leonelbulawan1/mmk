/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      // Dark theme from the MINI DIARY prototype (Figma, Task 1.06). The names are kept from the old light theme
      // so every page follows: cream = surfaces (page, card, field, border), ink = text (700 brightest),
      // gold/bark = accents, moss = the sage of the editorial panel and primary buttons.
      colors: {
        cream: { 50: '#1B2124', 100: '#15191C', 200: '#22292D', 300: '#363E41' },
        ink: { 400: '#8E978F', 500: '#B5BEAE', 600: '#D4DCD5', 700: '#F4F4EB', 800: '#0B0E10' },
        moss: { 100: '#EEF1DE', 200: '#DDE3C0', 300: '#CBD2AA', 400: '#9CA487', 600: '#434C3B', 700: '#343C2E', 800: '#252C23', 900: '#20271D' },
        bark: { 300: '#5E675B', 400: '#9CA487', 500: '#DDE3C0', 600: '#E6EAD0' },
        gold: { 400: '#9CA487', 500: '#CBD2AA' },
        sage: { 100: '#1F2B22', 600: '#A9C79E' },
        rose: { 100: '#33201E', 600: '#E58A7F' },
      },
      fontFamily: {
        sans: ['Manrope', 'system-ui', '-apple-system', '"Segoe UI"', 'Roboto', 'sans-serif'],
        serif: ['"Bodoni Moda"', 'Didot', '"Times New Roman"', 'serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      // Bootstrap 5 metrics: radius .375rem (sm .25rem, lg .5rem); .shadow-sm for cards, .shadow for menus and windows.
      borderRadius: { sm: '.25rem', DEFAULT: '.25rem', md: '.375rem', lg: '.375rem', xl: '.375rem', '2xl': '.375rem', '3xl': '.5rem' },
      boxShadow: { paper: '0 1px 2px rgba(0,0,0,.35)', pop: '0 .75rem 1.75rem rgba(0,0,0,.5)' },
    },
  },
  plugins: [],
}
