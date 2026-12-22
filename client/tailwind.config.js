/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: { DEFAULT: '#1B1440', soft: '#4A4370', mute: '#8A84A8' },
        cloud: { DEFAULT: '#F7F5FF', deep: '#ECE8FF', line: '#E0DAFA' },
        gum: { DEFAULT: '#FF3E9A', soft: '#FFE1EF' },
        grape: { DEFAULT: '#6C4BFF', soft: '#E9E3FF' },
        lemon: { DEFAULT: '#FFD23F', soft: '#FFF5CC' },
        mint: { DEFAULT: '#22D69B', soft: '#D7F8EC' },
        // Тёмная тема 3.0
        night: '#000000',
        card: { DEFAULT: '#262628', hi: '#313134', line: '#3A3A3D' },
        mute: '#8E8E93',
        glow: { a: '#9B8CFF', b: '#52D8C8' },
        pink: '#FF6FD8'
      },
      fontFamily: {
        display: ['Montserrat', 'system-ui', 'sans-serif'],
        body: ['Montserrat', 'system-ui', 'sans-serif']
      },
      borderRadius: {
        blob: '28px'
      },
      boxShadow: {
        float: '0 10px 30px -8px rgba(27, 20, 64, 0.28), 0 2px 6px rgba(27, 20, 64, 0.08)',
        pop: '0 4px 0 0 rgba(27, 20, 64, 0.12)'
      }
    }
  },
  plugins: []
};
