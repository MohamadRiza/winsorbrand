import { Metadata } from 'next';

const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://winsorbrand.com';

export const metadata: Metadata = {
  title: 'Luxury Belts, Wallets & Accessories | Winsor Official Store',
  description:
    'Discover handcrafted Winsor luxury accessories — genuine leather belts, refined bifold wallets, slim cardholders, watch straps, and everyday essentials designed to pair effortlessly with your timepiece.',
  keywords: [
    'Winsor accessories',
    'luxury belts Sri Lanka',
    'leather belts Sri Lanka',
    'men leather wallets Sri Lanka',
    'luxury wallets Colombo',
    'leather cardholder Sri Lanka',
    'watch straps Sri Lanka',
    'Winsor belts and wallets',
  ],
  alternates: {
    canonical: `${baseUrl}/accessories`,
  },
  openGraph: {
    title: 'Luxury Belts, Wallets & Accessories | Winsor',
    description:
      'Handcrafted leather belts, bifold wallets, cardholders, and refined lifestyle accessories by Winsor.',
    url: `${baseUrl}/accessories`,
    type: 'website',
  },
};

export default function AccessoriesLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
