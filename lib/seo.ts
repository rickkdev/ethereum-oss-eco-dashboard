import { NextSeoProps } from 'next-seo';

export const defaultSEOConfig: NextSeoProps = {
  title: 'Ethereum Dev Tool Report',
  description: 'Comprehensive dashboard showing Ethereum ecosystem statistics and insights',
  canonical: 'https://ethereum-metrics.opensauced.pizza',
  openGraph: {
    type: 'website',
    locale: 'en_US',
    url: 'https://ethereum-metrics.opensauced.pizza',
    siteName: 'Ethereum Dev Tool Report',
    title: 'Ethereum Dev Tool Report',
    description: 'Comprehensive dashboard showing Ethereum ecosystem statistics and insights',
    images: [
      {
        url: '/social_thumbnail.png',
        width: 1200,
        height: 630,
        alt: 'Ethereum developer tool report dashboard',
        type: 'image/png',
      },
    ],
  },
  twitter: {
    cardType: 'summary_large_image',
  },
  additionalMetaTags: [
    {
      name: 'keywords',
      content: 'Ethereum, developer tools, developer metrics, blockchain, ecosystem, statistics, dashboard, cryptocurrency, web3, development analytics',
    },
    {
      name: 'author',
      content: 'Ethereum Dev Tool Report',
    },
    {
      name: 'robots',
      content: 'index,follow',
    },
    {
      name: 'googlebot',
      content: 'index,follow,max-snippet:-1,max-image-preview:large,max-video-preview:-1',
    },
  ],
};

export const generatePageSEO = (
  title: string,
  description: string,
  path?: string
): NextSeoProps => ({
  ...defaultSEOConfig,
  title: `${title} | Ethereum Dev Tool Report`,
  description,
  canonical: path ? `https://ethereum-metrics.opensauced.pizza${path}` : defaultSEOConfig.canonical,
  openGraph: {
    ...defaultSEOConfig.openGraph,
    title: `${title} | Ethereum Dev Tool Report`,
    description,
    url: path ? `https://ethereum-metrics.opensauced.pizza${path}` : defaultSEOConfig.openGraph?.url,
  },
});
