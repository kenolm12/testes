```javascript
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Menggunakan base './' agar asset tetap terbaca dengan benar di GitHub Pages
export default defineConfig({
  plugins: [react()],
  base: './',
})
```
