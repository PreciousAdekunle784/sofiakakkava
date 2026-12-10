'use strict';
/**
 * Every editable piece of funnel copy lives here with its default value.
 * The admin "Funnel content" module is generated from this schema, and pages
 * read values through content.get(key). Editing defaults here never overwrites
 * text Sofia has already changed in the admin.
 *
 * Field types: text | textarea | image | list | toggle
 * Formatting in text fields: *italic serif emphasis*, **bold**, line breaks.
 */

const L = (key, label, def, extra = {}) => ({ key, label, type: 'text', default: def, ...extra });
const T = (key, label, def, extra = {}) => ({ key, label, type: 'textarea', default: def, ...extra });
const IMG = (key, label, help) => ({ key, label, type: 'image', default: '', help });
const LIST = (key, label, itemFields, def, extra = {}) => ({ key, label, type: 'list', itemFields, default: def, ...extra });
const TOG = (key, label, def = true, extra = {}) => ({ key, label, type: 'toggle', default: def ? 'true' : 'false', ...extra });

const TB = [ { name: 'title', label: 'Title' }, { name: 'body', label: 'Description', multiline: true } ];

// Application questions — labels and helper text are editable; field names and validation are fixed.
const QUESTIONS = [
  { field: 'full_name', label: 'Full name', help: '' },
  { field: 'email', label: 'Email address', help: '' },
  { field: 'business_name', label: 'Business name', help: '' },
  { field: 'website', label: 'Website or Instagram', help: 'A link or @handle so we can understand your positioning.' },
  { field: 'industry', label: 'What industry are you in?', help: 'For example: executive coaching, leadership consulting, wellness, financial services.' },
  { field: 'years_operating', label: 'How long have you been operating?', help: '' },
  { field: 'monthly_revenue', label: 'What is your current average monthly revenue?', help: 'An honest range is enough. This is confidential.' },
  { field: 'primary_offer', label: 'What is your primary offer?', help: 'What you sell, who it is for, and how it is delivered.' },
  { field: 'flagship_price', label: 'What is the current price of your flagship offer?', help: 'For example: €6,000 for a 6-month programme.' },
  { field: 'growth_constraint', label: 'What is your biggest growth constraint right now?', help: 'Be as specific as you can.' },
  { field: 'tried_already', label: 'What have you already tried to solve it?', help: '' },
  { field: 'target_outcome', label: 'What is your target business outcome for the next 12 months?', help: 'Revenue, positioning, capacity, offers — whatever matters most.' },
  { field: 'why_now', label: 'Why is this important to solve now?', help: '' },
  { field: 'investment_readiness', label: 'Are you prepared to invest in strategic support if there is a fit?', help: '' },
  { field: 'additional_info', label: 'Anything else Sofia should know?', help: 'Optional.' },
];

const schema = [
  // ───────────────────────────── Landing page ─────────────────────────────
  {
    group: 'landing',
    title: 'Lead magnet landing page',
    path: '/',
    sections: [
      {
        title: 'Search & social',
        fields: [
          L('landing.seo.title', 'Page title (browser tab & Google)', 'The €30K Client Ecosystem — Free Strategic Framework | Sofia Kakkava'),
          T('landing.seo.description', 'Meta description', 'The strategic framework for turning your expertise into a premium client acquisition system. For established coaches, consultants and founders.'),
          IMG('landing.seo.og_image', 'Social share image (1200×630)', 'Shown when the page is shared on LinkedIn, WhatsApp, etc.'),
        ],
      },
      {
        title: 'Hero',
        fields: [
          L('landing.hero.eyebrow', 'Eyebrow', 'The €30K Client Ecosystem — free strategic framework'),
          L('landing.hero.headline_1', 'Headline — line 1', 'Your next level doesn’t need more content.'),
          L('landing.hero.headline_2', 'Headline — line 2 (gold accent)', 'It needs a better business architecture.'),
          T('landing.hero.body', 'Supporting copy', 'Discover the five structural shifts that help established coaches and entrepreneurs position premium offers, attract higher-tier clients and build a more profitable business ecosystem.'),
          L('landing.hero.audience', 'Audience qualifier', 'For established experts already generating €10K+ per month.'),
          L('landing.hero.credentials', 'Credentials line', 'BSc Psychology · Master’s in Executive Coaching · MBA · Former Head of HR · Author of The Freedom Office'),
          L('landing.form.title', 'Form title', 'The €30K Client Ecosystem'),
          T('landing.form.subtitle', 'Form subtitle (lead magnet subtitle)', 'The Strategic Framework for Turning Your Expertise Into a Premium Client Acquisition System.'),
          L('landing.form.cta', 'Primary CTA label', 'Get the free framework'),
          L('landing.form.note', 'Note under the button', 'Delivered instantly by email. No spam — your details are never shared.'),
          IMG('landing.hero.image', 'Hero portrait of Sofia (portrait, 4:5)', 'Use an authentic, warm photograph of Sofia. Minimum 1200px tall.'),
          L('landing.hero.image_alt', 'Hero image description (accessibility)', 'Sofia Kakkava, business strategist and executive coach'),
        ],
      },
      {
        title: 'Contrast statements',
        fields: [
          LIST('landing.contrasts', 'Statements', [ { name: 'not', label: 'Not…' }, { name: 'but', label: 'But…' } ], [
            { not: 'Not more content.', but: 'Better structure.' },
            { not: 'Not more clients.', but: 'Better client architecture.' },
            { not: 'Not more complexity.', but: 'More intention.' },
          ]),
        ],
      },
      {
        title: 'Section 1 — The growth problem',
        fields: [
          L('landing.problem.eyebrow', 'Eyebrow', 'The growth problem'),
          L('landing.problem.headline', 'Headline', 'You’ve built the expertise. But has your business structure evolved with it?'),
          T('landing.problem.intro', 'Introduction', 'Most established experts don’t have a demand problem or a talent problem. They have a structure problem.\n\nThe business that took you to €10K a month was built for an earlier stage. The offers, the pricing, the way clients find you and the way you sell were designed for the business you had — not the one you are building now.'),
          LIST('landing.problem.items', 'Challenges', TB, [
            { title: 'Revenue plateaus', body: 'Strong months, then a ceiling you keep returning to. More effort no longer produces proportionally more revenue.' },
            { title: 'Underpriced expertise', body: 'Your pricing reflects where you started, not the depth of the outcomes you now create.' },
            { title: 'Disconnected offers', body: 'A collection of services rather than an intentional path that moves the right client to the right level of investment.' },
            { title: 'Inconsistent premium acquisition', body: 'Premium clients arrive through referrals and good timing — not through a system you control.' },
            { title: 'Overdependence on visibility', body: 'Revenue that rises and falls with how often you post, show up and personally push.' },
            { title: 'A sales process below your standard', body: 'Conversations and conversion paths that don’t reflect the quality of the expertise behind them.' },
          ]),
          L('landing.problem.closing', 'Closing line', 'Not more content. *Better structure.*'),
        ],
      },
      {
        title: 'Section 2 — The five structural shifts',
        fields: [
          L('landing.shifts.eyebrow', 'Eyebrow', 'The framework'),
          L('landing.shifts.headline', 'Headline', 'Five structural shifts behind a premium client ecosystem.'),
          T('landing.shifts.intro', 'Introduction', 'Each shift addresses a different layer of the business. Together, they turn expertise into a system that attracts, converts and retains premium clients.'),
          LIST('landing.shifts.items', 'Shifts', [ { name: 'title', label: 'Shift' }, { name: 'from', label: 'From' }, { name: 'to', label: 'To' }, { name: 'body', label: 'Description', multiline: true } ], [
            { title: 'Premium positioning', from: 'Known for what you do', to: 'Chosen for the outcome you deliver', body: 'Clarify the strategic position that makes premium pricing logical rather than aspirational.' },
            { title: 'Offer architecture', from: 'A menu of services', to: 'An intentional offer ecosystem', body: 'Design a flagship offer and supporting tiers that connect, ascend and compound in value.' },
            { title: 'Premium client acquisition', from: 'Waiting for referrals', to: 'A deliberate path for higher-tier clients', body: 'Build acquisition around the clients you want most, rather than the volume you can attract.' },
            { title: 'Conversion architecture', from: 'Sales that rely on chemistry', to: 'A considered journey to a decision', body: 'Structure how prospects move from first touch to application to commitment — with clarity at every stage.' },
            { title: 'Client ecosystem & lifetime value', from: 'One-off transactions', to: 'Long-term client relationships', body: 'Increase the value of every client relationship through continuity, expansion and referral.' },
          ]),
        ],
      },
      {
        title: 'Section 3 — What they will discover',
        fields: [
          L('landing.discover.eyebrow', 'Eyebrow', 'Inside the framework'),
          L('landing.discover.headline', 'Headline', 'What you’ll discover.'),
          T('landing.discover.intro', 'Introduction', 'A strategic framework, not a content checklist. Structured, practical and designed to be applied to a business that already works.'),
          LIST('landing.discover.items', 'Insights', [ { name: 'text', label: 'Insight', multiline: true } ], [
            { text: 'Why the €30K client is rarely won with more visibility — and what premium buyers respond to instead.' },
            { text: 'How to locate the positioning gap between the expertise you hold and the price you charge.' },
            { text: 'The architecture of a flagship offer that can carry a premium price with confidence.' },
            { text: 'How established experts structure an offer ecosystem so each tier strengthens the next.' },
            { text: 'The conversion stages most businesses skip — and why they quietly cap revenue.' },
            { text: 'Where lifetime value is lost in a typical client journey, and how to design it back in.' },
          ], { help: 'Make sure every point matches the content of the final framework document.' }),
          L('landing.discover.cover_kicker', 'Cover — kicker', 'A strategic framework by Sofia Kakkava'),
          L('landing.discover.cover_title', 'Cover — title', 'The €30K Client Ecosystem'),
          IMG('landing.discover.cover_image', 'Framework cover image (optional)', 'Upload the real cover. Without it, a typographic cover is shown.'),
          L('landing.discover.cta', 'CTA label', 'Send me the framework'),
        ],
      },
      {
        title: 'Section 4 — Who this is for',
        fields: [
          L('landing.who.eyebrow', 'Eyebrow', 'Who this is for'),
          L('landing.who.headline', 'Headline', 'Built for established experts. Not beginners.'),
          LIST('landing.who.for', 'This is for', [ { name: 'text', label: 'Point' } ], [
            { text: 'Coaches and consultants with proven offers and existing clients.' },
            { text: 'Founders and entrepreneurs generating approximately €10K+ per month.' },
            { text: 'Experts whose reputation has outgrown their pricing.' },
            { text: 'Business owners who want greater influence, premium clients and stronger margins.' },
            { text: 'Leaders ready to think in structure, not tactics.' },
          ]),
          L('landing.who.not_title', 'Not-for heading', 'It is not for you if'),
          LIST('landing.who.not', 'This is not for', [ { name: 'text', label: 'Point' } ], [
            { text: 'You are still deciding what your business is.' },
            { text: 'You are looking for posting templates or growth hacks.' },
            { text: 'You want overnight results without structural change.' },
          ]),
        ],
      },
      {
        title: 'Section 6 — Client proof',
        fields: [
          L('landing.proof.eyebrow', 'Eyebrow', 'Client proof'),
          L('landing.proof.headline', 'Headline', 'Structure, applied.'),
          T('landing.proof.intro', 'Introduction', 'Results depend on the business, the market and the implementation. This is one documented example of what can change when the architecture changes.'),
        ],
      },
      {
        title: 'Section 7 — Final CTA',
        fields: [
          L('landing.final.headline', 'Headline', 'Your next level deserves a more intentional structure.'),
          T('landing.final.body', 'Supporting copy', 'Download The €30K Client Ecosystem and identify the structural shifts that will matter most for your business.'),
          L('landing.final.cta', 'CTA label', 'Get the free framework'),
        ],
      },
    ],
  },

  // ───────────────────────────── About Sofia (shared) ─────────────────────────────
  {
    group: 'about',
    title: 'About Sofia (shared)',
    path: '/#about',
    sections: [
      {
        title: 'Authority section',
        fields: [
          L('about.eyebrow', 'Eyebrow', 'About Sofia'),
          L('about.headline', 'Headline', 'Strategy shaped by psychology, leadership and commercial reality.'),
          T('about.body', 'Biography', 'Sofia Kakkava is a business strategist, executive coach, author and international speaker. Sofia works with established coaches, consultants and entrepreneurs who want to expand their influence and profit through premium positioning, stronger offer architecture and strategically designed business ecosystems.\n\nThe work draws on an uncommon combination: a foundation in psychology, a master’s in executive coaching, the commercial lens of an MBA, and senior leadership experience as Head of HR in Amsterdam’s technology sector.', { help: 'Only include facts Sofia has confirmed.' }),
          L('about.philosophy', 'Core belief', 'Visibility doesn’t scale a business. *Structure does.*'),
          LIST('about.credentials', 'Credentials', [ { name: 'value', label: 'Highlight (serif italic)' }, { name: 'label', label: 'Detail' } ], [
            { value: 'BSc', label: 'Psychology' },
            { value: 'Master’s', label: 'Executive Coaching' },
            { value: 'MBA', label: 'Master of Business Administration' },
            { value: 'Head of HR', label: 'Former Head of HR, Amsterdam technology sector' },
            { value: 'Speaker', label: 'International speaker' },
            { value: 'Author', label: 'The Freedom Office' },
          ]),
          IMG('about.image', 'Portrait of Sofia (portrait, 4:5)', 'A different photograph from the hero works best.'),
          L('about.image_alt', 'Portrait description (accessibility)', 'Portrait of Sofia Kakkava'),
          L('about.book_title', 'Book title', 'The Freedom Office'),
          T('about.book_body', 'Book description', '', { help: 'Add a one- or two-sentence description of the book. Leave empty to show the title only.' }),
          IMG('about.book_image', 'Book cover image', ''),
          L('about.book_url', 'Book link (optional)', ''),
        ],
      },
    ],
  },

  // ───────────────────────────── Thank-you page ─────────────────────────────
  {
    group: 'thankyou',
    title: 'Thank-you & delivery page',
    path: '/thank-you',
    sections: [
      {
        title: 'Confirmation',
        fields: [
          L('thankyou.seo.title', 'Page title', 'Your framework is on its way | Sofia Kakkava'),
          L('thankyou.eyebrow', 'Eyebrow', 'Framework requested'),
          L('thankyou.headline', 'Headline', 'Your next business shift starts here.'),
          T('thankyou.body', 'Body ({first_name} and {email} are replaced)', '{first_name}, The €30K Client Ecosystem has been sent to *{email}*. It should arrive within the next few minutes.'),
          T('thankyou.inbox_tip', 'Inbox tip', 'Not there yet? Check your promotions or spam folder, and move the email to your primary inbox so future notes reach you.'),
          L('thankyou.download_label', 'Backup download button', 'Download the framework now'),
          LIST('thankyou.steps', 'What to do now', TB, [
            { title: 'Read it with your offers in front of you', body: 'Set aside twenty focused minutes. The framework is most useful when you apply it to your current offers, pricing and client journey.' },
            { title: 'Identify your constraint', body: 'Use the self-assessment to find the one shift that would make the greatest difference right now.' },
            { title: 'Decide what changes', body: 'Insight is only valuable when it becomes a structural decision. Choose one change to make this quarter.' },
          ]),
        ],
      },
      {
        title: 'Next step',
        fields: [
          L('thankyou.next.eyebrow', 'Eyebrow', 'The next step'),
          T('thankyou.next.headline', 'Headline', 'Understanding your business architecture is the first step. Implementing the right changes is where transformation happens.'),
          T('thankyou.next.body', 'Body', 'When you are ready to apply the framework to your own business, Sofia works privately with a small number of established coaches, consultants and founders on their business architecture.'),
          L('thankyou.next.cta', 'CTA label', 'Explore the business architecture approach'),
        ],
      },
    ],
  },

  // ───────────────────────────── Application (sales) page ─────────────────────────────
  {
    group: 'apply',
    title: 'Application page',
    path: '/apply',
    sections: [
      {
        title: 'Search & social',
        fields: [
          L('apply.seo.title', 'Page title', 'Private Strategy Session — Business Architecture | Sofia Kakkava'),
          T('apply.seo.description', 'Meta description', 'For established coaches, consultants and founders whose business has outgrown its structure. Apply for a private business architecture strategy session with Sofia Kakkava.'),
        ],
      },
      {
        title: 'Hero',
        fields: [
          L('apply.hero.eyebrow', 'Eyebrow', 'Business architecture · by application'),
          L('apply.hero.headline', 'Headline', 'Your business has outgrown the structure that got it here.'),
          T('apply.hero.body', 'Supporting copy', 'You already have the expertise. You already have the experience.\n\nNow it’s time to build the business architecture that allows your expertise to create greater influence, premium opportunities and more profitable growth.'),
          L('apply.hero.cta', 'CTA label', 'Apply for a private strategy session'),
          L('apply.hero.note', 'Note under CTA', 'By application only. Every application is reviewed individually.'),
          IMG('apply.hero.image', 'Hero image of Sofia (landscape or portrait)', ''),
          L('apply.hero.image_alt', 'Hero image description', 'Sofia Kakkava'),
        ],
      },
      {
        title: 'Section 1 — The problem',
        fields: [
          L('apply.problem.eyebrow', 'Eyebrow', 'Why established businesses plateau'),
          L('apply.problem.headline', 'Headline', 'Growth stalls when structure falls behind expertise.'),
          T('apply.problem.intro', 'Introduction', 'At a certain level, the constraint is rarely effort or knowledge. It is the architecture of the business itself.'),
          LIST('apply.problem.items', 'Causes', TB, [
            { title: 'Positioning that no longer reflects your expertise', body: 'The market still sees the version of you that started the business — and prices you accordingly.' },
            { title: 'Offers that are difficult to scale', body: 'Delivery depends on your time in ways that cap both capacity and margin.' },
            { title: 'Revenue tied to individual transactions', body: 'Every month starts close to zero because income depends on the next sale.' },
            { title: 'Inconsistent acquisition', body: 'Premium clients arrive, but not predictably — and not through a system you designed.' },
            { title: 'Weak conversion architecture', body: 'Qualified interest leaks away between the first conversation and the decision.' },
            { title: 'No structured client ecosystem', body: 'Clients complete their work and leave, rather than progressing, renewing or referring.' },
          ]),
        ],
      },
      {
        title: 'Section 2 — The opportunity',
        fields: [
          L('apply.opportunity.eyebrow', 'Eyebrow', 'The opportunity'),
          L('apply.opportunity.headline', 'Headline', 'Business architecture is the foundation everything else stands on.'),
          T('apply.opportunity.body', 'Body', 'Sofia’s approach starts with structure, not tactics. Before adding channels, content or campaigns, the work defines how your business creates, captures and compounds value.\n\nWhen the architecture is right, growth stops depending on more effort.'),
          LIST('apply.opportunity.pillars', 'Foundations', TB, [
            { title: 'Premium positioning', body: 'A position that makes your price logical.' },
            { title: 'Higher-value offers', body: 'A flagship and an ecosystem designed to carry premium investment.' },
            { title: 'Better client acquisition', body: 'A deliberate path for the clients you want most.' },
            { title: 'Stronger conversion', body: 'A considered journey from interest to decision.' },
            { title: 'Sustainable profitability', body: 'Margin, capacity and lifetime value designed in — not hoped for.' },
          ]),
        ],
      },
      {
        title: 'Section 3 — The transformation',
        fields: [
          L('apply.transform.eyebrow', 'Eyebrow', 'The transformation'),
          L('apply.transform.headline', 'Headline', 'From expertise-led to architecture-led.'),
          T('apply.transform.intro', 'Introduction', 'What changes is how the business works — not how hard you work. Outcomes vary with every business, market and level of implementation. These are the strategic shifts the work is designed to create.'),
          LIST('apply.transform.items', 'Shifts', [ { name: 'from', label: 'From' }, { name: 'to', label: 'To' } ], [
            { from: 'Pricing anchored to where you started', to: 'Pricing anchored to the value you create' },
            { from: 'Services sold one at a time', to: 'An offer ecosystem built around a clear flagship' },
            { from: 'Clients found through visibility and referral timing', to: 'A deliberate premium acquisition path' },
            { from: 'Sales that depend on the right conversation', to: 'A conversion journey that qualifies and prepares buyers' },
            { from: 'Revenue that resets every month', to: 'Client relationships that extend, renew and refer' },
            { from: 'Growth that requires more of you', to: 'Growth built on structure' },
          ]),
        ],
      },
      {
        title: 'Section 4 — Case studies',
        fields: [
          L('apply.cases.eyebrow', 'Eyebrow', 'Client results'),
          L('apply.cases.headline', 'Headline', 'What changes when the architecture changes.'),
          T('apply.cases.intro', 'Introduction', 'Documented results, shared with permission and in context. Every business is different, and no result is guaranteed.'),
        ],
      },
      {
        title: 'Programme details (configurable)',
        fields: [
          TOG('apply.programme.enabled', 'Show programme details section', true),
          L('apply.programme.eyebrow', 'Eyebrow', 'The engagement'),
          L('apply.programme.name', 'Programme name', '', { help: 'Leave empty until confirmed. Empty fields are never shown publicly.' }),
          T('apply.programme.summary', 'Programme summary', ''),
          L('apply.programme.duration', 'Duration', ''),
          L('apply.programme.format', 'Format', ''),
          LIST('apply.programme.deliverables', 'Deliverables', [ { name: 'text', label: 'Deliverable' } ], []),
          L('apply.programme.investment', 'Investment (price)', '', { help: 'Leave empty to discuss investment on the strategy session only.' }),
          T('apply.programme.terms', 'Terms / small print', ''),
        ],
      },
      {
        title: 'Section 5 — Why Sofia',
        fields: [
          L('apply.why.eyebrow', 'Eyebrow', 'Why Sofia'),
          L('apply.why.headline', 'Headline', 'Psychology. Leadership. Commercial strategy. One advisor.'),
          T('apply.why.body', 'Body', 'Sofia understands how people decide, how organisations grow and how premium businesses make money. That combination matters when the question is no longer *what* to sell, but how the entire business should be built around it.', { help: 'Credentials, book and biography are shared with the landing page — edit them under “About Sofia (shared)”.' }),
        ],
      },
      {
        title: 'How it works',
        fields: [
          L('apply.process.eyebrow', 'Eyebrow', 'How it works'),
          L('apply.process.headline', 'Headline', 'A considered process — on both sides.'),
          LIST('apply.process.steps', 'Steps', TB, [
            { title: 'Apply', body: 'Complete a short application about your business, offers and goals. It takes around eight minutes.' },
            { title: 'Review', body: 'Every application is reviewed individually to confirm there is a genuine fit.' },
            { title: 'Strategy session', body: 'If there is a fit, you will be invited to book a private strategy session to look at your business architecture.' },
          ]),
        ],
      },
      {
        title: 'Sections 6 & 7 — Who this is (not) for',
        fields: [
          L('apply.who.eyebrow', 'Eyebrow', 'Fit'),
          L('apply.who.headline', 'Headline', 'Designed for established professionals.'),
          LIST('apply.who.for', 'This is for', [ { name: 'text', label: 'Point' } ], [
            { text: 'You run an established coaching, consulting or expertise-led business with proven offers and paying clients.' },
            { text: 'You generate meaningful revenue — typically €10K+ per month — and want the next level to be more intentional.' },
            { text: 'You know your expertise is worth more than your current structure allows you to charge.' },
            { text: 'You are ready to make strategic decisions and implement them.' },
            { text: 'You want a strategic partner, not another course.' },
          ]),
          L('apply.whonot.headline', 'Not-for heading', 'This is not for'),
          LIST('apply.whonot.items', 'This is not for', [ { name: 'text', label: 'Point' } ], [
            { text: 'People looking for overnight success.' },
            { text: 'Beginners without an established business.' },
            { text: 'People unwilling to implement strategic changes.' },
            { text: 'People simply collecting free information.' },
          ]),
        ],
      },
      {
        title: 'Section 8 — Application CTA',
        fields: [
          L('apply.final.headline', 'Headline', 'If you’re ready to build your next level intentionally, let’s start with a conversation.'),
          T('apply.final.body', 'Body', 'Applications are reviewed individually. If there is a fit, you will be invited to a private strategy session.'),
          L('apply.final.cta', 'Button label', 'Apply now'),
        ],
      },
    ],
  },

  // ───────────────────────────── Application form ─────────────────────────────
  {
    group: 'form',
    title: 'Application form',
    path: '/apply/application',
    sections: [
      {
        title: 'Introduction',
        fields: [
          L('form.seo.title', 'Page title', 'Application — Private Strategy Session | Sofia Kakkava'),
          L('form.eyebrow', 'Eyebrow', 'Private strategy session · Application'),
          L('form.headline', 'Headline', 'Tell us about your business.'),
          T('form.intro', 'Introduction', 'Fifteen questions, around eight minutes. The more specific your answers, the more valuable the conversation.'),
          L('form.step_1', 'Step 1 title', 'About you'),
          L('form.step_2', 'Step 2 title', 'Your business'),
          L('form.step_3', 'Step 3 title', 'Your growth constraint'),
          L('form.step_4', 'Step 4 title', 'Your next level'),
          L('form.step_5', 'Step 5 title', 'Commitment'),
          L('form.submit', 'Submit button', 'Submit application'),
          L('form.confidential', 'Confidentiality note', 'Your answers are confidential and used only to assess fit.'),
        ],
      },
      {
        title: 'Question wording',
        fields: QUESTIONS.flatMap((q) => [
          L(`form.q.${q.field}.label`, `Q: ${q.label}`, q.label),
          L(`form.q.${q.field}.help`, `Helper text — ${q.field}`, q.help),
        ]),
      },
    ],
  },

  // ───────────────────────────── Booking & confirmation ─────────────────────────────
  {
    group: 'booking',
    title: 'Booking & confirmation pages',
    path: '/apply/confirmed',
    sections: [
      {
        title: 'Booking page (qualified applicants)',
        fields: [
          L('booking.eyebrow', 'Eyebrow', 'Application received'),
          L('booking.headline', 'Headline', 'Choose a time for your private strategy session.'),
          T('booking.body', 'Body', 'Thank you, {first_name}. Based on your application, the next step is a private strategy session. Choose a time below — the details will be confirmed by email.'),
        ],
      },
      {
        title: 'Confirmation page',
        fields: [
          L('confirm.seo.title', 'Page title', 'Application received | Sofia Kakkava'),
          L('confirm.booked.eyebrow', 'Booked — eyebrow', 'Strategy session confirmed'),
          L('confirm.booked.headline', 'Booked — headline', 'Your strategy session is confirmed.'),
          T('confirm.booked.body', 'Booked — body', 'A confirmation with the meeting details is on its way to your inbox. You can reschedule or cancel from that email if anything changes.'),
          L('confirm.pending.eyebrow', 'Under review — eyebrow', 'Application received'),
          L('confirm.pending.headline', 'Under review — headline', 'Thank you. Your application has been received.'),
          L('confirm.prep.title', 'Preparation heading', 'Before we speak'),
          LIST('confirm.prep.items', 'Preparation points', [ { name: 'text', label: 'Point' } ], [
            { text: 'Have your current offers and pricing to hand.' },
            { text: 'Know your revenue for the last six months.' },
            { text: 'Be ready to describe what the next twelve months should look like.' },
          ]),
        ],
      },
    ],
  },

  // ───────────────────────────── Footer ─────────────────────────────
  {
    group: 'global',
    title: 'Global',
    path: '/',
    sections: [
      {
        title: 'Footer',
        fields: [
          L('global.footer_line', 'Footer statement', 'Visibility doesn’t scale a business. *Structure does.*'),
          L('global.copyright', 'Copyright', '© Sofia Kakkava. All rights reserved.'),
        ],
      },
    ],
  },
];

const index = new Map();
for (const g of schema) for (const s of g.sections) for (const f of s.fields) index.set(f.key, { ...f, group: g.group });

module.exports = { schema, index, QUESTIONS };
