// SB Brand Identity Tailwind Config
/** @type {import('tailwindcss').Config} */
module.exports = {
  theme: {
    extend: {
      colors: {
        sb: {
          navy: { 950: '#00063C', 900: '#001956', 800: '#041C64' },
          royal: { 700: '#002777', 600: '#0046C0' },
          azure: { deep: '#003597', 500: '#0679E8', 400: '#04A4FC', 300: '#01B4F5' },
          gold: { 200: '#FAE58C', 400: '#F4AC04', 500: '#E99D01', 600: '#D48404', 700: '#C47404', 900: '#9D5600' },
          silver: { 100: '#E6EBF3', 200: '#DBE2EE', 400: '#BCB8B4' },
          ink: '#050503',
        },
      },
      fontFamily: {
        display: ['Cinzel', 'Playfair Display', 'Georgia', 'serif'],
        sans: ['Inter', 'Plus Jakarta Sans', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'monospace'],
      },
      backgroundImage: {
        'sb-gold': 'linear-gradient(135deg, #FAE58C 0%, #F4AC04 32%, #E99D01 62%, #9D5600 100%)',
        'sb-azure': 'linear-gradient(180deg, #01B4F5 0%, #04A4FC 40%, #0679E8 75%, #003597 100%)',
        'sb-navy': 'linear-gradient(160deg, #0046C0 0%, #002777 38%, #001956 75%, #00063C 100%)',
        'sb-chrome': 'linear-gradient(180deg, #FFFFFF 0%, #E6EBF3 35%, #DBE2EE 70%, #BCB8B4 100%)',
      },
    },
  },
};
