import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Ethereum Dev Tool Report",
  description: "Comprehensive dashboard showing Ethereum ecosystem statistics and insights",
  keywords: [
    "Ethereum",
    "developer metrics",
    "blockchain",
    "ecosystem",
    "statistics",
    "dashboard",
    "cryptocurrency",
    "web3",
    "development analytics"
  ],
  authors: [{ name: "Ethereum Dev Tool Report" }],
  creator: "Ethereum Dev Tool Report",
  publisher: "Ethereum Dev Tool Report",
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-video-preview': -1,
      'max-image-preview': 'large',
      'max-snippet': -1,
    },
  },
  icons: {
    icon: [
      { url: '/favicon-16x16.png', sizes: '16x16', type: 'image/png' },
      { url: '/favicon-32x32.png', sizes: '32x32', type: 'image/png' },
      { url: '/favicon.png', sizes: '48x48', type: 'image/png' },
    ],
    apple: [
      { url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
    ],
  },
  openGraph: {
    type: 'website',
    locale: 'en_US',
    url: 'https://ethereum-metrics.opensauced.pizza',
    title: 'Ethereum Dev Tool Report',
    description: 'Comprehensive dashboard showing Ethereum ecosystem statistics and insights',
    siteName: 'Ethereum Dev Tool Report',
    images: [
      {
        url: '/social_thumbnail.png',
        width: 1200,
        height: 630,
        alt: 'Ethereum developer tool report dashboard',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Ethereum Dev Tool Report',
    description: 'Comprehensive dashboard showing Ethereum ecosystem statistics and insights',
    images: ['/social_thumbnail.png'],
  },
  alternates: {
    canonical: 'https://ethereum-metrics.opensauced.pizza',
  },
  category: 'technology',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
      </head>
      <body
        suppressHydrationWarning
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
      >
        <div className="mx-auto flex min-h-screen w-full max-w-[1600px] flex-col gap-5 px-4 py-5 md:gap-7 md:px-8 md:py-8 lg:px-10">
          {children}
        </div>
      </body>
    </html>
  );
}
