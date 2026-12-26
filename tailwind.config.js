/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.ts'],
  theme: {
    extend: {
      colors: {
        paper: '#f6f4ee',
        card: '#fffdf8',
        ink: '#16150f',
        muted: '#4f4b42',
        rule: '#D8DCE0',
        borderStrong: '#5c584f',
        accent: '#a8321b',
        sev: { high: '#9c2417', medium: '#7a4f00', low: '#2f4d73', info: '#4f4b42' },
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
