import { readFileSync } from 'node:fs'
import { checkEnvironment } from './scripts/environment-guard.mjs'

checkEnvironment(process.env)

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Keep the PDF font in the server bundle even when deployment tracing omits node_modules assets.
  webpack(config, { isServer, webpack }) {
    if (isServer) {
      const file = new URL('./node_modules/dejavu-fonts-ttf/ttf/DejaVuSans.ttf', import.meta.url)
      config.plugins.push(new webpack.DefinePlugin({
        HB_RECEIPT_FONT: JSON.stringify(readFileSync(file).toString('base64')),
      }))
    }
    return config
  },
  // Zamezit výpisům dat z aplikačních komponent i v lokálním Next.js.
  compiler: { removeConsole: true },
  
  async rewrites() {
    return { beforeFiles: [{
      source: '/',
      has: [{ type: 'host', value: '(?:www[.])?homeberry[.]cz' }],
      destination: '/homeberry',
    }] }
  },
  // Security headers
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          {
            key: 'X-Frame-Options',
            value: 'DENY',
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=()',
          },
        ],
      },
    ]
  },
  
  // Image optimization
  images: {
    formats: ['image/avif', 'image/webp'],
    deviceSizes: [640, 750, 828, 1080, 1200, 1920, 2048, 3840],
    imageSizes: [16, 32, 48, 64, 96, 128, 256, 384],
  },
  
  // Compression
  compress: true,
  
  // PoweredBy header removal (security)
  poweredByHeader: false,
}

export default nextConfig
