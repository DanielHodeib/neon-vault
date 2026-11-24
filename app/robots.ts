import type { MetadataRoute } from 'next';

// Private casino for friends: keep search engines out.
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: '*', disallow: '/' } };
}
