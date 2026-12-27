/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.ts'],
  theme: {
    extend: {
      colors: {
        paper: '#FFFFFF',
        card: '#FFFFFF',
        surfaceHover: '#F2F2F2',
        ink: '#111111',
        muted: '#575B5F',
        rule: '#D8DCE0',
        borderStrong: '#767D84',
        accent: '#B42318',
        sev: { high: '#B42318', medium: '#111111', low: '#575B5F', info: '#575B5F' },
      },
      fontFamily: {
        serif: ['ui-serif', 'Georgia', 'Cambria', '"Times New Roman"', 'serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', '"Liberation Mono"', 'monospace'],
        sans: ['ui-sans-serif', 'system-ui', '-apple-system', '"Segoe UI"', 'Roboto', 'Arial', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
