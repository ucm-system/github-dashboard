import type { Metadata } from 'next';
import './globals.css';
import { ThemeProvider } from '@/components/theme-provider';

export const metadata: Metadata = {
  title: {
    default: 'GitHub Statistics',
    template: '%s | GitHub Statistics',
  },
  description: 'Track and visualize GitHub repository contributions, commits, pull requests, reviews, and issues.',
  keywords: [
    'GitHub',
    'Statistics',
    'Repository',
    'Commits',
    'Pull Requests',
    'Reviews',
    'Issues',
    'Code Analysis',
    'Developer Metrics',
  ],
  authors: [{ name: 'GitHub Stats Team' }],
  generator: 'Next.js',
  icons: {
    icon: [
      { url: '/icon.svg', type: 'image/svg+xml' },
    ],
    apple: [
      { url: '/icon.svg', type: 'image/svg+xml' },
    ],
  },
  openGraph: {
    title: 'GitHub Statistics - Track Repository Contributions',
    description: 'Track and visualize GitHub repository contributions, commits, pull requests, reviews, and issues.',
    type: 'website',
  },
  robots: {
    index: true,
    follow: true,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <body className={`antialiased`}>
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}