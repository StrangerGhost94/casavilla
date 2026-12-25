# Getting found on Google

## What the site does (in code)

- **sitemap.xml** (`src/app/sitemap.ts`, list in `src/lib/site-pages.ts`): the marketplace pages, guides, every listing,
  stay, sale and provider with its photo, and every area page that has listings. Made when asked for, from the database.
  It must stay `force-dynamic`: built with the app, it has no database and comes out without any listings.
- **IndexNow** (`src/lib/indexnow.ts`): once a day the live site tells Bing and others about new and changed pages. Google
  doesn't take part; its Indexing API is only for job adverts and live video, so the sitemap and Search Console are the way.
- **robots.txt** (`src/app/robots.ts`): private areas, receipts, the API and sorted/near-me variants are kept out.
- **Readable addresses**: `/listings/9-2-bedroom-apartment-for-rent-rubaga`, `/sale/3-50x100-plot-in-kira`,
  `/services/8-sparkle-clean-ug`. Old number-only links still work and point Google to the readable one (canonical).
- **Titles and descriptions** on every page, written the way people search ("2-bedroom apartment for rent in
  Ntinda — UGX 850,000 a month"), with the listing's photo for WhatsApp/Facebook/Google previews.
- **Structured data (schema.org)**: CasaVilla as a real-estate agent in Kampala (home page), the site search box,
  each listing (RealEstateListing with price, rooms, address, map pin), breadcrumbs, providers
  (HomeAndConstructionBusiness, star rating only from real reviews), and FAQs on area pages.
- **Area pages**: `/houses-for-rent/<area>`, `/short-stays/<area>`, `/land-for-sale/<area>`, `/houses-for-sale/<area>`,
  and by size, `/houses-for-rent/<area>/2-bedroom`: real listings and real prices. New areas appear by themselves when
  something is listed there. Google sees a page only when there is enough on it (`worthListing` in `src/lib/seo.ts`):
  1 listing in a well-known area, 2 elsewhere, 3 for a size.
- **Links between pages** (`src/lib/area-map.ts`, `AreaLinks.tsx`, `GuideLinks.tsx`): the footer, `/areas`, results pages and
  every listing link to areas that have something on offer, never to empty ones.
- **Guides** (`src/lib/guides.ts`): written from the Acts and the Ministry of Lands' page. Re-read the sources before
  changing a figure, and update `checked`.
- **Never**: hidden text or keywords, pages made only to hold keywords, bought links or link swaps. Google's
  [spam policies](https://developers.google.com/search/docs/essentials/spam-policies) name all of them, and the penalty is
  losing the whole site from search.
- Unavailable listings (let, archived, sold) are `noindex` so Google doesn't send people to dead ends.

## What only you can do (most important first)

1. **Use your own domain** (e.g. `casavilla.ug` or `casavilla.co.ug`): add it in Railway → Settings → Domains,
   then set `APP_URL=https://casavilla.ug` in Railway Variables. Every link, the sitemap and the canonical tags
   follow `APP_URL`. A `railway.app` address ranks far worse and looks less trustworthy.
2. **Google Search Console** (search.google.com/search-console): add the domain, choose "HTML tag", copy only the
   `content="…"` value into Railway as `GOOGLE_SITE_VERIFICATION`, redeploy, press Verify, then submit
   `https://<your domain>/sitemap.xml`. (Bing Webmaster Tools: `BING_SITE_VERIFICATION`.) The client's own Google account is
   confirmed by `public/google7351f8041356f001.html` instead: keep that file, "Continue with Google" depends on it.
3. **Google Business Profile** (business.google.com): "CasaVilla Property Management", category *Property
   management company* (+ *Real estate agency*), the Rubaga Road address, both phone numbers and the website.
   Ask every happy tenant and landlord for a Google review — reviews drive the map results ("rentals near me").
4. **Real social pages**: create the Facebook, Instagram and TikTok pages and put their links in
   `src/lib/social.ts` (remove `placeholder: true`). They then appear in the site's structured data too.
5. **Listings with photos, a video and a description** rank and convert best — the Listing strength card shows
   landlords what's missing.
6. **Links from other sites** (backlinks). A few real ones beat hundreds of bought ones. In this order:
   1. Your own profiles, each with the website link: Google Business Profile, YouTube, Facebook, Instagram, TikTok, LinkedIn.
   2. The Association of Real Estate Agents Uganda (AREA): ask about membership and a link on its site.
   3. Partners: ask each provider, supplier, hotel, church, school or developer you work with to link to your page for them.
   4. Universities and employers: offer the renting guide to student-housing and staff-relocation pages.
   5. Newspapers and radio: offer rent figures by area once there are enough listings, or a comment on the tenancy law.
   6. Business directories in Uganda: same name, address and phone number on every one.
   Aim for two or three a month. Say no to anyone selling "1,000 backlinks".
