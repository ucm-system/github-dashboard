import type { Metadata } from 'next';
import './globals.css';
import { ThemeProvider } from '@/components/theme-provider';
import { Toaster } from '@/components/ui/sonner';

export const metadata: Metadata = {
  title: {
    default: 'GitHub 贡献看板',
    template: '%s | GitHub 贡献看板',
  },
  description: '统计并可视化 GitHub 仓库的提交、Pull Request、评审与 Issue 活动量。',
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
    title: 'GitHub 贡献看板',
    description: '统计并可视化 GitHub 仓库的提交、Pull Request、评审与 Issue 活动量。',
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
          <Toaster />
        </ThemeProvider>
      </body>
    </html>
  );
}