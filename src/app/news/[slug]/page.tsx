import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowUpRight, ChevronRight } from "lucide-react";
import { createClient } from "next-sanity";
import { PortableText } from "@portabletext/react";
import { ARTICLES } from "@/data/centralAsiaData";
import CountryFlag from "@/components/layout/CountryFlag";
import JsonLd from "@/components/seo/JsonLd";
import ArticleActionBar from "@/components/news/ArticleActionBar";

export const revalidate = 60;
export const dynamicParams = true;

const sanityClient = createClient({
  projectId: process.env.NEXT_PUBLIC_SANITY_PROJECT_ID || "rgsy2l30",
  dataset: process.env.NEXT_PUBLIC_SANITY_DATASET || "production",
  apiVersion: "2026-03-24",
  useCdn: false,
  perspective: "published",
});

interface SanityArticle {
  _id: string;
  title: string;
  subtitle?: string;
  slug: string;
  country?: string;
  countryCode?: "KG" | "UZ" | "KZ" | "TJ" | "TM";
  category?: string;
  readTime?: string;
  author?: string;
  publishedAt?: string;
  excerpt?: string;
  seoKeywords?: string[];
  coverImageUrl?: string;
  coverImageAlt?: string;
  coverImageCaption?: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body?: any[];
}

interface RelatedDispatch {
  title: string;
  slug: string;
}

const ALL_SLUGS_QUERY = `
  *[_type in ["post", "article", "journal"] && defined(slug.current)] {
    "slug": slug.current
  }
`;

const SINGLE_ARTICLE_QUERY = `
  *[_type in ["post", "article", "journal"] && slug.current == $slug][0] {
    _id,
    title,
    subtitle,
    "slug": slug.current,
    country,
    countryCode,
    category,
    "readTime": coalesce(readTime, readingTime, "6 MIN READ"),
    "author": coalesce(author->name, author, "My Central Asia Editorial"),
    "publishedAt": coalesce(publishedAt, _createdAt),
    excerpt,
    seoKeywords,
    "coverImageUrl": coalesce(coverImage.asset->url, mainImage.asset->url, image.asset->url),
    "coverImageAlt": coalesce(coverImage.alt, mainImage.alt, title),
    "coverImageCaption": coalesce(coverImage.caption, mainImage.caption),
    "body": coalesce(body, content)[] {
      ...,
      _type == "image" => {
        ...,
        "url": asset->url
      }
    }
  }
`;

const RELATED_DISPATCHES_QUERY = `
  *[_type in ["post", "article", "journal"] && defined(slug.current) && slug.current != $slug]
  | order(coalesce(publishedAt, _createdAt) desc)[0..3] {
    title,
    "slug": slug.current
  }
`;

function inferCountry(category?: string): {
  country: string;
  countryCode: "KG" | "UZ" | "KZ" | "TJ" | "TM";
} {
  const upper = (category || "").toUpperCase();
  if (upper.includes("UZBEK")) return { country: "Uzbekistan", countryCode: "UZ" };
  if (upper.includes("KAZAKH")) return { country: "Kazakhstan", countryCode: "KZ" };
  if (upper.includes("TAJIK")) return { country: "Tajikistan", countryCode: "TJ" };
  if (upper.includes("TURKMEN")) return { country: "Turkmenistan", countryCode: "TM" };
  return { country: "Kyrgyzstan", countryCode: "KG" };
}

async function getArticleBySlug(slug: string) {
  try {
    const sanityPost = await sanityClient.fetch<SanityArticle | null>(
      SINGLE_ARTICLE_QUERY,
      { slug }
    );
    if (sanityPost) {
      const inferred = inferCountry(sanityPost.category);
      return {
        source: "sanity" as const,
        title: sanityPost.title,
        subtitle: sanityPost.subtitle || sanityPost.excerpt || "",
        slug: sanityPost.slug,
        country: sanityPost.country || inferred.country,
        countryCode: sanityPost.countryCode || inferred.countryCode,
        category: sanityPost.category || "FIELD JOURNAL",
        readTime: sanityPost.readTime || "6 MIN READ",
        author: sanityPost.author || "My Central Asia Editorial",
        publishedAt: sanityPost.publishedAt
          ? new Date(sanityPost.publishedAt).toLocaleDateString("en-US", {
              month: "short",
              day: "numeric",
              year: "numeric",
            })
          : "Recent Dispatch",
        isoDate: sanityPost.publishedAt,
        excerpt: sanityPost.excerpt || "",
        seoKeywords: sanityPost.seoKeywords,
        coverImageUrl: sanityPost.coverImageUrl,
        coverImageAlt: sanityPost.coverImageAlt || sanityPost.title,
        coverImageCaption: sanityPost.coverImageCaption,
        body: sanityPost.body,
        content: [] as string[],
      };
    }
  } catch (err) {
    console.error("Sanity article fetch failed, checking local fallback:", err);
  }

  const local = ARTICLES.find((a) => a.slug === slug);
  if (!local) return null;

  return {
    source: "local" as const,
    ...local,
    isoDate: local.publishedAt,
    coverImageUrl: undefined,
    coverImageAlt: local.title,
    coverImageCaption: undefined,
    body: undefined,
  };
}

export async function generateStaticParams() {
  let sanitySlugs: { slug: string }[] = [];
  try {
    sanitySlugs = await sanityClient.fetch<{ slug: string }[]>(ALL_SLUGS_QUERY);
  } catch {
    sanitySlugs = [];
  }

  const combined = new Set([
    ...sanitySlugs.map((item) => item.slug),
    ...ARTICLES.map((article) => article.slug),
  ]);

  return Array.from(combined).map((slug) => ({ slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const article = await getArticleBySlug(slug);
  if (!article) return { title: "Article Not Found | My Central Asia" };

  return {
    title: article.title,
    description: article.excerpt,
    keywords: article.seoKeywords,
    alternates: {
      canonical: `https://mycentralasia.com/news/${article.slug}`,
    },
    openGraph: {
      type: "article",
      title: article.title,
      description: article.excerpt,
      url: `https://mycentralasia.com/news/${article.slug}`,
      publishedTime: article.isoDate,
      ...(article.coverImageUrl ? { images: [article.coverImageUrl] } : {}),
    },
  };
}

export default async function ArticlePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const [article, relatedPosts] = await Promise.all([
    getArticleBySlug(slug),
    sanityClient
      .fetch<RelatedDispatch[]>(RELATED_DISPATCHES_QUERY, { slug })
      .catch(() => []),
  ]);

  if (!article) notFound();

  const articleSchema = {
    "@context": "https://schema.org",
    "@type": "NewsArticle",
    headline: article.title,
    description: article.excerpt,
    datePublished: article.isoDate,
    mainEntityOfPage: `https://mycentralasia.com/news/${article.slug}`,
    ...(article.coverImageUrl ? { image: [article.coverImageUrl] } : {}),
    author: {
      "@type": "Organization",
      name: article.author || "My Central Asia Editorial",
    },
    publisher: {
      "@type": "Organization",
      name: "MyCentralAsia.com",
    },
  };

  const tickerLinks =
    relatedPosts.length > 0
      ? relatedPosts
      : ARTICLES.filter((a) => a.slug !== slug)
          .slice(0, 4)
          .map((a) => ({ title: a.title, slug: a.slug }));

  return (
    <div className="bg-[#F5F1E8] text-[#101D2E] min-h-screen">
      <JsonLd data={articleSchema} />

      {/* NYT-Style Section Ribbon Bar */}
      <div className="border-b border-[#101D2E]/15 bg-[#EBE4D5]/55">
        <div className="mx-auto max-w-6xl px-6 sm:px-8 py-2.5 flex items-center gap-6 overflow-x-auto no-scrollbar text-xs">
          <Link
            href="/news"
            className="shrink-0 inline-flex items-center gap-1.5 font-bold tracking-tight text-[#101D2E] hover:text-[#B84A27] transition-colors"
          >
            <CountryFlag code={article.countryCode} />
            <span>{article.country} Journal</span>
            <ChevronRight className="h-3.5 w-3.5 text-[#101D2E]/50" />
          </Link>

          <div className="flex items-center gap-5 text-[#101D2E]/75 whitespace-nowrap">
            {tickerLinks.map((item) => (
              <Link
                key={item.slug}
                href={`/news/${item.slug}`}
                className="hover:text-[#101D2E] hover:underline underline-offset-4 transition-colors truncate max-w-[260px]"
              >
                {item.title}
              </Link>
            ))}
          </div>
        </div>
      </div>

      {/* Main NYT Editorial Article Container */}
      <article className="pt-12 pb-24">
        {/* Wider Header Column */}
        <header className="mx-auto max-w-4xl px-6 sm:px-8">
          <div className="mb-3 font-mono text-[10px] tracking-[0.22em] text-[#B84A27] uppercase">
            {article.category}
          </div>

          <h1 className="font-serif italic font-bold text-4xl sm:text-5xl lg:text-[54px] leading-[1.1] tracking-[-0.015em] text-[#101D2E]">
            {article.title}
          </h1>

          {article.subtitle && (
            <p className="mt-5 font-serif text-xl sm:text-2xl leading-[1.45] font-normal text-[#101D2E]/75 max-w-3xl">
              {article.subtitle}
            </p>
          )}

          {/* Share & LocalStorage Bookmark Bar */}
          <ArticleActionBar
            slug={article.slug}
            title={article.title}
            category={article.category}
            country={article.country}
            publishedAt={article.publishedAt}
            readTime={article.readTime}
          />
        </header>

        {/* Wide Lead Visual */}
        {article.coverImageUrl && (
          <figure className="mx-auto max-w-6xl px-6 sm:px-8 mt-4 mb-12">
            <div className="overflow-hidden border border-[#101D2E]/15 bg-[#101D2E]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={article.coverImageUrl}
                alt={article.coverImageAlt}
                className="w-full max-h-[620px] object-cover"
              />
            </div>
            {(article.coverImageCaption || article.coverImageAlt) && (
              <figcaption className="mt-2.5 text-xs leading-relaxed text-[#101D2E]/60">
                {article.coverImageCaption || article.coverImageAlt}
              </figcaption>
            )}
          </figure>
        )}

        {/* Wider Centered Byline & Serif Body Column */}
        <div className="mx-auto max-w-4xl px-6 sm:px-8">
          {/* NYT Byline Block */}
          <div className="mb-8 border-b border-[#101D2E]/10 pb-5">
            <div className="text-sm font-bold text-[#101D2E]">
              By {article.author}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#101D2E]/60">
              <span>Reporting from {article.country}</span>
              <span>·</span>
              <time dateTime={article.isoDate}>{article.publishedAt}</time>
            </div>
          </div>

          {/* Editorial Body Copy */}
          <div className="font-serif text-lg sm:text-[21px] leading-[1.75] text-[#101D2E]/92 space-y-6">
            {article.source === "sanity" && article.body ? (
              <PortableText
                value={article.body}
                components={{
                  types: {
                    // eslint-disable-next-line @typescript-eslint/no-explicit-any
                    image: ({ value }: { value: any }) =>
                      value?.url ? (
                        <figure className="my-10">
                          <div className="overflow-hidden border border-[#101D2E]/15 bg-[#101D2E]">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={value.url}
                              alt={value.alt || article.title}
                              className="w-full max-h-[540px] object-cover"
                            />
                          </div>
                          {value.caption && (
                            <figcaption className="mt-2 font-sans text-xs text-[#101D2E]/60">
                              {value.caption}
                            </figcaption>
                          )}
                        </figure>
                      ) : null,
                  },
                  block: {
                    h2: ({ children }) => (
                      <h2 className="pt-6 font-serif font-bold text-2xl sm:text-3xl leading-snug text-[#101D2E]">
                        {children}
                      </h2>
                    ),
                    h3: ({ children }) => (
                      <h3 className="pt-4 font-serif font-bold text-xl sm:text-2xl text-[#101D2E]">
                        {children}
                      </h3>
                    ),
                    blockquote: ({ children }) => (
                      <blockquote className="my-8 border-l-2 border-[#101D2E] pl-5 font-serif italic text-xl sm:text-2xl text-[#101D2E]/85">
                        {children}
                      </blockquote>
                    ),
                    normal: ({ children }) => <p>{children}</p>,
                  },
                }}
              />
            ) : (
              article.content.map((paragraph, index) => (
                <p key={index}>{paragraph}</p>
              ))
            )}
          </div>

          {/* Editorial Expedition Footer Note */}
          <aside className="mt-14 border-t-2 border-[#101D2E] bg-[#EBE4D5]/65 p-8">
            <div className="font-mono text-[10px] tracking-[0.22em] text-[#B84A27] uppercase">
              FIELD EXPEDITIONS
            </div>
            <h2 className="mt-1.5 font-serif font-bold text-2xl text-[#101D2E]">
              Plan a Custom Silk Road &amp; Mountain Expedition
            </h2>
            <p className="mt-2 font-sans text-sm text-[#101D2E]/75 leading-relaxed">
              Our field operations partner, WildInKyrgyzstan.com, organizes
              private high-altitude horse treks, culinary journeys, and
              cross-border Central Asian itineraries.
            </p>
            <a
              href="https://www.wildinkyrgyzstan.com"
              target="_blank"
              rel="noopener noreferrer"
              className="mt-5 inline-flex items-center gap-2 bg-[#101D2E] px-5 py-2.5 font-mono text-[11px] font-semibold tracking-[0.18em] text-[#F5F1E8] uppercase hover:bg-[#B84A27] hover:text-white transition-colors"
            >
              <span>EXPLORE EXPEDITIONS</span>
              <ArrowUpRight className="h-4 w-4" />
            </a>
          </aside>
        </div>
      </article>
    </div>
  );
}