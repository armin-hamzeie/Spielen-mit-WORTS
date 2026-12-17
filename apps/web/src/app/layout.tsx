import type { Metadata, Viewport } from 'next';
import './globals.css';
import { Providers } from '@/components/providers';

export const metadata: Metadata = {
  title: 'Frage · رقابت زنده آلمانی',
  description: 'رقابت زنده آلمانی: لغت، گرامر و آرتیکل با دوستانت',
  applicationName: 'Frage',
  appleWebApp: { capable: true, title: 'Frage', statusBarStyle: 'black-translucent' },
  icons: { icon: [{ url: '/icons/icon.svg', type: 'image/svg+xml' }, { url: '/icons/icon-192.png', sizes: '192x192' }], apple: '/icons/apple-touch-icon.png' },
};

export const viewport: Viewport = {
  themeColor: '#5a5fd6',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fa" dir="rtl">
      <head>
        <link rel="preload" href="/fonts/vazirmatn-frage.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        {/* Chrome may offer installing before React is up: keep its prompt for the install dialog */}
        <script
          dangerouslySetInnerHTML={{
            __html: "addEventListener('beforeinstallprompt',function(e){e.preventDefault();window.__frageBip=e;dispatchEvent(new Event('frage-bip'))})",
          }}
        />
      </head>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
