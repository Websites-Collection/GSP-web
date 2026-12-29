# Global Solution Partners website

The marketing site for **Global Solution Partners (GSP)**, an appointment and lead-generation agency working in the UK and the US. Live at **https://solutionspartner.org/** (`www` redirects to it).

<p align="center"><img src="docs/images/site-hero-desktop.jpg" alt="Hero section of the Global Solution Partners website" width="900"></p>

## What is in this repository

A single static page plus a small Cloudflare Worker that serves it. There is no Next.js, React, Tailwind or build step, so `npm install` and `npm run dev` do not apply.

| Path | What it is |
| --- | --- |
| `index.html` | The whole site: inline CSS and JavaScript, images embedded as base64, GSAP from cdnjs, fonts from jsDelivr. Also holds the contact form, the Cal.com booking embeds, the FAQ and the cookie consent banner. |
| `privacy.html`, `cookies.html` | Privacy Notice (`/privacy`) and Cookie Notice (`/cookies`). |
| `404.html`, `robots.txt`, `sitemap.xml`, `llms.txt` | Error page, crawl rules, sitemap, and a plain-text summary of the site for AI tools (built only from facts on the page). |
| `public/images/` | `og-image.jpg` (1200x630 share image), `favicon.svg`, `favicon-48x48.png`, `apple-touch-icon.png`. |
| `public/videos/` | Five short clips used on the page. |
| `worker/src/index.js` | The Worker. It embeds the files above in the script, serves them with security headers and `Range` support for video, redirects `www` to the apex domain, and returns the 404 page for anything not listed. |
| `worker/src/contact.js` | `POST /api/contact`, the contact form back end. |
| `wrangler.jsonc` | Worker config: name `gsp-website`, file bundling rules, the contact-form rate limiter, observability. |
| `.github/workflows/deploy-cloudflare.yml` | Deploys on every push to `main` (needs two repository secrets, see Deploy). |
| `CNAME`, `.nojekyll` | Leftovers from GitHub Pages hosting; harmless. |

Served routes: `/`, `/privacy`, `/cookies`, `/robots.txt`, `/sitemap.xml`, `/llms.txt`, the favicon files, `/public/images/og-image.jpg`, the five `/public/videos/*.mp4` files and `POST /api/contact`. `/index.html` redirects to `/`. A file that is not imported in `worker/src/index.js` returns the 404 page.

## How it fits together

```mermaid
flowchart LR
  V["Visitor's browser"] -->|"HTTPS"| CF["Cloudflare edge<br/>solutionspartner.org"]
  CF --> W["Worker gsp-website<br/>site files embedded in the script"]
  W -->|"pages, robots, sitemap,<br/>llms.txt, images, video"| V
  V -->|"POST /api/contact"| W
  W -->|"origin, size, honeypot and<br/>rate-limit checks"| R["Resend API"]
  R --> M["info@solutionspartner.org<br/>(Resend Receiving inbox)"]
  V -.->|"only after Load calendar"| C["Cal.com"]
  V -.->|"only after Accept"| A["Avina tracking"]
  V -.->|"fonts, animation library"| CDN["jsDelivr / cdnjs"]
```

### Cookie consent flow

```mermaid
flowchart TD
  L["Page loads"] --> S{"Saved choice,<br/>less than 12 months old?"}
  S -->|"Accepted"| A["Load Avina"]
  S -->|"Declined"| N["Avina stays off<br/>mesh-* cookies deleted"]
  S -->|"None"| G{"Global Privacy<br/>Control sent?"}
  G -->|"Yes"| N
  G -->|"No"| B["Show banner"]
  B -->|"Accept"| A
  B -->|"Decline or no answer"| N
  F["Footer: Cookie settings"] --> B
```

## Run it locally

```bash
npx wrangler dev --local     # serves the Worker, so /privacy, /cookies, the headers and /api/contact all behave as in production
python3 -m http.server       # static preview of index.html only; use /privacy.html and /cookies.html for the notices
```

The contact form cannot be tested end to end locally: it only accepts requests whose `Origin` is `https://solutionspartner.org`, and it needs a `RESEND_API_KEY` secret.

## Deploy

```bash
CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... npx wrangler deploy
```

A deploy is one script upload, because the files are embedded in the Worker. New versions can take a minute or two to reach every edge location, so a page may briefly show old and new versions.

- **Adding a file:** import it in `worker/src/index.js` and add it to the `ASSETS` map. The script must stay under Cloudflare's size limit (3 MB compressed on the free plan; it is about 2.3 MB now).
- **GitHub Actions:** `deploy-cloudflare.yml` runs the same deploy on pushes to `main`. It needs the repository secrets `CLOUDFLARE_API_TOKEN` (permission: Workers Scripts, Edit) and `CLOUDFLARE_ACCOUNT_ID`. Without them the job fails at its first step, which is harmless if you deploy another way.
- **Cloudflare Workers Builds:** the dashboard integration (`gsp-website`, `partnerworker`) currently fails on every commit with "Preview creation failed: Authentication error". The build token has to be reselected under Worker, Settings, Builds. If both this and the GitHub Action are active, disconnect one so only one deploys.
- **Cloudflare extras:** Cloudflare's managed `robots.txt` adds rules that block AI training crawlers on top of ours, and Cloudflare injects a `/.webmcp/bridge.js` script into the served HTML. Neither comes from this repo; both can be switched off in the Cloudflare dashboard.

## Contact form

`POST /api/contact` (`worker/src/contact.js`) emails each brief request to `info@solutionspartner.org` through Resend, with the visitor's address as `Reply-To`.

- Fields: name, work email, vertical, territory, message. A hidden honeypot field (`website`) silently discards bot submissions.
- Checks: request must come from `https://solutionspartner.org`, JSON only, body up to 16 KB, field length limits and an email check, and 5 submissions a minute per IP (`CONTACT_LIMITER`).
- Secret: `RESEND_API_KEY`, a Resend key that can send from `solutionspartner.org`. Set it with `npx wrangler secret put RESEND_API_KEY`. Without it the endpoint returns 503.
- Where mail lands: the domain's MX record points at Resend's receiving service, so mail to `info@solutionspartner.org` is stored in Resend (Emails, Receiving) rather than in a mailbox, unless forwarding is set up.

## Booking calendar

The booking page is on Cal.com (`global-solutions-partner.pages.dev/30min-copy`, namespace `30min-copy`, dark theme). The calendar embed is **gated behind consent**:

- The inline calendar starts as a placeholder with **Load calendar** and **Open booking page** buttons. Nothing from Cal.com is requested until the visitor presses Load calendar. The choice is stored in `localStorage` as `gsp-cal-consent` for 12 months; on later visits the embed loads automatically once the calendar is near the viewport.
- Without that choice, both "Book a 30-minute call" buttons are ordinary links that open the booking page on cal.com in a new tab. With it, they open the Cal.com popup.
- "Cookie settings" in the footer shows the calendar's state and can turn it on or off (the page reloads, because an embed cannot be unloaded). Turning it off does not delete cookies Cal.com has already set on its own domain; the Cookie Notice says so.

## Privacy, cookies and third parties

| Service | What it does here |
| --- | --- |
| Cloudflare | Hosts and delivers the site (Worker, DNS, security). |
| Resend | Sends the contact form and receives mail for `info@solutionspartner.org`. |
| Cal.com | Booking calendar; may set its own cookies. Loads only after the visitor chooses "Load calendar". |
| Avina | Visitor and form tracking. Loads **only after the visitor accepts** the cookie banner. |
| jsDelivr, cdnjs | Fonts and the GSAP animation library. |

- **Consent banner (`index.html`):** Accept and Decline carry equal weight. The choice is kept in `localStorage` under `gsp-cookie-choice` for 12 months. The footer's "Cookie settings" button (or `/#cookie-settings`) reopens it. Global Privacy Control counts as a decline unless the visitor presses Accept. Switching from Accept to Decline deletes the `mesh-*` cookies and reloads the page.
- **What Avina does once accepted:** sets the `mesh-visitor-id` cookie (30 days), sends visit and form data to Avina, looks up the IP address through `api.ipify.org` for browsers not set to a European time zone, and can load third-party visitor-identification scripts if that is enabled in the Avina account. Both notices describe this; update them if the tracking setup changes.
- The site itself sets no cookies. It stores two choices in `localStorage`: `gsp-cookie-choice` (tracking) and `gsp-cal-consent` (booking calendar).

## SEO notes

- Canonical, Open Graph and JSON-LD (Organization, WebSite, FAQPage with eight questions) all point to `https://solutionspartner.org/`.
- The page is large (about 1.7 MB) because images are embedded as base64. Moving them to files would help load time and is the biggest remaining SEO item.
- Everything is on one page, which limits the search topics the site can rank for. Per-vertical pages would be the next step.

## Screenshots

Captured from the live site on 29 December 2026.

| Desktop | |
| --- | --- |
| ![Capabilities section](docs/images/site-capabilities-desktop.jpg) | ![Compliance section](docs/images/site-compliance-desktop.jpg) |
| Capabilities: the two engines | Compliance |
| ![FAQ section](docs/images/site-faq-desktop.jpg) | ![Contact form and booking](docs/images/site-contact-desktop.jpg) |
| FAQ (opens to eight questions) | Contact form, with the privacy note under the button |

| Cookie consent banner | Mobile |
| --- | --- |
| ![Cookie consent banner on desktop](docs/images/consent-banner-desktop.jpg) | <img src="docs/images/consent-banner-mobile.jpg" alt="Cookie consent banner on a phone" width="260"> |
| First visit: Accept and Decline, tracking off until Accept | Same banner on a phone, with the hero page behind it |

| Booking calendar before consent |
| --- |
| ![Booking calendar placeholder with Load calendar and Open booking page buttons](docs/images/calendar-gate.jpg) |

| Privacy Notice | Cookie Notice |
| --- | --- |
| ![Privacy Notice page](docs/images/privacy-notice.jpg) | ![Cookie Notice page](docs/images/cookie-notice.jpg) |

## Open items

- "Terms" in the footer is plain text; there is no Terms page.
- Add the controller's registered company name, address and (for the UK) ICO registration number to the Privacy Notice once known; retention periods are only described in general terms.
- Add real social profile links to the footer when they exist (the placeholder icons were removed).
- Fix the Cloudflare Workers Builds token (see Deploy) and decide whether to keep the GitHub Action, the dashboard builds, or direct `wrangler deploy`.
- Several figures on the page (for example results and client claims) are unverified marketing copy; confirm them before relying on them.

## Checks before you ship

- `npx wrangler dev --local`, then load `/`, `/privacy`, `/cookies`, an unknown path (404) and confirm the footer links work.
- With cookies cleared: the banner shows, nothing from Avina loads before a choice, Accept loads it, Decline keeps it off and survives a reload. The booking calendar shows its placeholder, makes no request to cal.com until Load calendar is pressed, and the booking buttons open cal.com in a new tab.
- Submit the contact form once and confirm the message arrives (Resend, Emails, Receiving).
- Check the page at 390 px and 1280 px wide for horizontal scrolling, and tab through the banner and form by keyboard.

---

# Original product brief (historical)

The sections below are the original brief and design intent for the site. They are kept for reference and are **not** a description of the current code: the form fields, tech stack and some copy have changed.

## 🎯 Project Overview

**Global Solutions Partner** builds automated appointment-generation systems that help businesses stop buying dead leads and start receiving qualified sales conversations. The website serves as the primary sales and information hub, converting visitors into booked discovery calls and pipeline brief requests.

### Core Value Proposition

- **Verified Prospect Intelligence** → **Multi-channel Outreach** → **Qualification Workflows** → **Calendar Booking**
- Specialized expertise in retirement-focused financial professionals, pension review specialists, and teachers retirement markets
- Expanding UK services for retirement advisers and pension specialists
- Growth expansion into HVAC, cleaning, roofing, and real estate businesses

## 📄 Page Structure

### 1. **Hero Section**
   - Primary headline: *"Stop Buying Leads. Start Receiving Qualified Appointments."*
   - Animated dashboard frame showing lead progression
   - Lead pipeline animation: Sourced → Verified → Contacted → Qualified → Booked
   - Trust badges: US & UK Campaigns, Verified Prospect Data, CRM-Ready Workflows
   - Primary CTA: **Request My Pipeline Brief**
   - Secondary CTA: **See How It Works**

### 2. **Problem Section**
   - Positions the core challenge: Most businesses have a follow-up and qualification problem, not a lead problem
   - Addresses retirement advisor pain points
   - Establishes need for full-stack solution

### 3. **Solution Section**
   - 5-step animated process: Research → Verify → Outreach → Qualify → Book
   - Scroll-triggered animations for each step
   - Clear value at each stage

### 4. **Offers Section**
   - **Lead Intelligence Only** – For teams with existing sales infrastructure
   - **Appointment Growth System** – Full-service appointment generation
   - **AI CRM & Workflow Setup** – Backend system for lead and appointment management
   - Individual CTAs per offer type

### 5. **Industries Section**
   - Primary markets: Financial advisors, pension specialists, retirement professionals, real estate
   - UK expansion focus
   - Growth markets: HVAC, cleaning, roofing, local services
   - Supporting narrative on market positioning

### 6. **Metrics Section**
   - Animated counters:
     - 12k+ Qualified Leads Delivered
     - 3x Average Appointment Lift
     - 97% Client Retention
     - 48-Hour Pipeline Activation
   - Disclaimer on result variability

### 7. **Reporting Section**
   - Sample weekly report dashboard visualization
   - Metrics displayed: prospects sourced, valid contacts, outreach sent, replies, appointments booked
   - Emphasizes transparency and accountability

### 8. **Why Us Section**
   - Positions GSP as a full-pipeline solution
   - Key differentiators: specialization, retirement market focus, UK expansion, data quality
   - Transparency and discipline emphasis

### 9. **FAQ Section**
   - Addresses common objections
   - Covers lead sourcing, retirement advisor focus, email quality, CRM compatibility, guarantees, market coverage, and speed to activation

### 10. **Final CTA Section**
   - Moving background grid animation
   - Contact form with fields:
     - Full Name, Business Name, Email, Phone
     - Industry, Target Country/Region, Monthly Appointment Goal, Message
   - Premium hover effects on submit button

## 🎨 Design System

### Visual Style
- **Dark luxury SaaS / AI operations dashboard aesthetic**
- Premium corporate feel with futuristic elements
- Glassmorphism cards with subtle glowing borders
- Animated grid and data-flow visuals
- Motion lines showing leads through pipeline stages
- Floating dashboard frames and components

### Color Palette
- Deep dark backgrounds (premium and professional)
- Subtle accent glows and borders
- High contrast typography for readability
- Minimalist approach with strategic use of color

### Typography
- Clean, modern sans-serif fonts
- Strong hierarchy for scanning
- Emphasis on readability over decoration

### Responsive Breakpoints
- Mobile: 320px - 640px
- Tablet: 641px - 1024px
- Desktop: 1025px+

## 🎬 Animation Requirements

### Hero Animation
- Floating pipeline dashboard frame with subtle parallax
- Animated lead cards moving through 5 states
- Glowing connection lines between stages
- Smooth loop that restarts naturally

### Process Animation
- 5-step funnel activates on scroll
- Each step reveals with fade and slide transitions
- Timeline-based sequencing (Remotion-style)

### Metrics Animation
- Animated counter updates for key statistics
- Staggered animation for visual interest
- Triggered on scroll into view

### CTA Animation
- Moving background grid pattern
- Premium button hover effects (glow, scale, color shift)
- No cheesy or distracting bouncing

## 📋 Brand Guidelines (Non-Negotiable)

✅ **Logo** – Remains unmodified from original  
✅ **Background** – Kept exactly as provided  
✅ **Brand Voice** – Premium B2B, serious, discipline-focused  
✅ **Tone** – No hype, no fake promises, transparent results  
✅ **Positioning** – Full-stack appointment generation, not lead resale

## 📝 License

This project is proprietary to Global Solution Partners. All code, design and content are protected intellectual property. Contributions require authorization from Global Solution Partners leadership.

## 📧 Contact

**Email:** info@solutionspartner.org · **Website:** https://solutionspartner.org/
