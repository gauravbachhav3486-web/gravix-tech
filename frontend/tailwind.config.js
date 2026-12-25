/**
 * Tailwind CSS configuration for Gravix Health React Frontend
 * Option A: Modern Premium Healthcare color scheme
 * 
 * Colors:
 * - navy: #142D4E (Deep Navy)
 * - teal: #16A6A1 (Teal)
 * - white: #FFFFFF (White)
 * - bgLight: #F3F6FA (Light Grey)
 * - ink: #26364A (Dark Slate Text)
 */

import {} from 'react';

export default {
  content: [
    './index.html',
    './src/**/*.{js,ts,jsx,tsx}',
  ],
  theme: {
    extend: {
      colors: {
        navy: '#142D4E',
        teal: '#16A6A1',
        white: '#FFFFFF',
        bgLight: '#F3F6FA',
        ink: '#26364A',
      },
    },
  },
  plugins: [],
}