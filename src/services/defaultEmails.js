'use strict';
/**
 * Default email copy. Seeded once into email_templates; after that, the admin
 * "Emails" module is the source of truth (editing this file does not overwrite
 * edited templates).
 *
 * Merge tags: {{first_name}} {{full_name}} {{email}} {{framework_link}} {{apply_link}}
 * {{booking_link}} {{session_time}} {{reschedule_link}} {{cancel_link}} {{sender_name}}
 * {{admin_link}} {{qualification_status}} {{business_name}}
 * Fallbacks: {{first_name|there}}
 */

const NURTURE = [
  {
    key: 'nurture_1',
    name: 'Email 1 — Your framework is inside',
    delay_hours: 0,
    requires_marketing_consent: 0, // requested delivery: sent to every lead
    subject: 'Your framework is inside',
    preheader: 'The €30K Client Ecosystem — and how to get the most from it.',
    cta_label: 'Download the framework',
    cta_url: '{{framework_link}}',
    admin_note: 'Delivery email. Sent to every lead immediately (it fulfils their request), regardless of marketing consent.',
    body: `{{first_name|Hello}},

Here is your copy of **The €30K Client Ecosystem**.

Before you open it, one suggestion: don't read it as content. Read it as a diagnostic.

Have your current offers, your pricing and your last three months of revenue in front of you. Then, for each of the five structural shifts, ask one question: *is this designed — or did it simply happen?*

Most established businesses were not designed. They grew. Offers were added when clients asked. Prices were set when the business was younger. Acquisition followed whatever happened to be working at the time.

That isn't a criticism. It's simply the stage you have outgrown.

The framework will show you where.

Sofia

P.S. Reply and tell me which of the five shifts feels most relevant to your business right now. It helps me make the next emails genuinely useful.`,
  },
  {
    key: 'nurture_2',
    name: 'Email 2 — You’re not lacking expertise',
    delay_hours: 24,
    subject: 'You’re not lacking expertise',
    preheader: 'Why more marketing is rarely the answer at your level.',
    cta_label: '',
    cta_url: '',
    body: `{{first_name|Hello}},

When an established business stops growing, the instinct is almost always the same: do more marketing.

Post more. Launch something. Be more visible.

Sometimes that works for a while. But for most experts at your level, it treats the symptom rather than the cause.

If you have clients who get results, a reputation in your field and revenue of €10K a month or more, you are not lacking expertise. You are probably not lacking visibility either.

What's missing is structure — the architecture that turns expertise into premium revenue, predictably.

More marketing on top of an unclear structure produces more of the same: enquiries at the wrong level, conversations that stall on price, months that depend on you pushing.

Better structure changes what marketing can do for you.

Not more content. **Better structure.**

Over the next few emails, I'll show you what that looks like in practice — starting with the most misunderstood idea in premium client acquisition.

Sofia`,
  },
  {
    key: 'nurture_3',
    name: 'Email 3 — The €30K client misconception',
    delay_hours: 72,
    subject: 'The €30K client misconception',
    preheader: 'Premium clients don’t buy services. They buy a designed outcome.',
    cta_label: '',
    cta_url: '',
    body: `{{first_name|Hello}},

Most experts believe a €30K client is won by being more impressive.

More credentials. More testimonials. A sharper sales call.

Those things help. They are rarely the reason a premium client says yes.

A premium client buys a *designed outcome* — not a service.

Selling a service means selling your time and expertise. Designing a premium offer means building an architecture around a result: a clearly defined outcome, a structured path to it, and a level of strategic involvement that makes the investment feel logical rather than generous.

When you sell services, price is compared with hours, sessions and deliverables. The conversation becomes about cost.

When you design a premium offer, price is compared with the value of the outcome and the cost of the problem. The conversation becomes about fit.

Three questions to test your current flagship:

- Is the outcome defined in your client's terms, or in yours?
- Could a client explain why your approach is different without mentioning you personally?
- Does your price reflect the value of the result — or the time it takes you?

If any answer feels uncertain, the constraint isn't your sales skill. It's the offer architecture.

Sofia`,
  },
  {
    key: 'nurture_4',
    name: 'Email 4 — Jo’s €85K transformation',
    delay_hours: 120,
    subject: 'Jo’s €85K in under 90 days',
    preheader: 'A documented example of what changes when the architecture changes.',
    cta_label: '',
    cta_url: '',
    admin_note: 'Uses the documented Jo case study. Before activating, confirm Jo has approved being named, and consider adding 2–3 specific strategic changes made with Jo (with Jo’s approval) where marked by the paragraph beginning “A price increase”.',
    body: `{{first_name|Hello}},

I want to share a documented example of what can change when the architecture changes.

When Jo and I began working together, Jo's business was already established — generating approximately €10K a month.

Through the work:

- Jo's flagship offer moved from **€6K to €15K**.
- **€85K was collected in under 90 days.**

It's tempting to read that as a pricing story. It isn't.

A price increase of that size only holds when everything around it supports it: a position that makes the price logical, an offer designed to carry it, and a path that brings premium clients to a confident decision. Raising a number on its own rarely lasts.

One important caveat. Jo's result reflects Jo's business, market, expertise and implementation. It isn't typical, and it isn't a promise of what anyone else will achieve.

What *is* transferable is the principle: when the structure changes, what's possible changes with it.

Sofia`,
  },
  {
    key: 'nurture_5',
    name: 'Email 5 — Your business has a ceiling',
    delay_hours: 168,
    subject: 'Your business has a ceiling',
    preheader: 'It isn’t talent or ambition. It’s structural — and measurable.',
    cta_label: '',
    cta_url: '',
    body: `{{first_name|Hello}},

Every business has a ceiling. Not a ceiling of talent or ambition — a structural one.

It's set by four things you can measure:

- **Price** — what a single client relationship is worth.
- **Capacity** — how many clients you can serve before quality or energy suffers.
- **Conversion** — how many qualified prospects become clients.
- **Continuity** — how long a client stays, expands or refers.

Multiply them together and you have the realistic maximum of your current business model.

Working harder moves you closer to that ceiling. It doesn't raise it.

This is why so many established experts reach a revenue level and stay there, despite doing more each year. They optimise inside the structure instead of redesigning it.

Raising the ceiling means changing those variables deliberately — usually more than one at a time.

Which one is limiting you most right now?

Sofia`,
  },
  {
    key: 'nurture_6',
    name: 'Email 6 — More visibility isn’t the answer',
    delay_hours: 216,
    subject: 'More visibility isn’t the answer',
    preheader: 'Visibility doesn’t scale a business. Structure does.',
    cta_label: '',
    cta_url: '',
    admin_note: 'Sofia’s philosophy email. Check the five-step order reflects how Sofia describes her approach.',
    body: `{{first_name|Hello}},

Visibility doesn't scale a business. Structure does.

It's the belief behind all of my work, and here's why.

Visibility is an amplifier. It makes more people aware of whatever already exists. If the positioning is clear, the offer is premium and the path to a decision is well designed, visibility multiplies results.

If those things are unclear, visibility multiplies the confusion. More followers, but the wrong enquiries. More launches, but the same revenue. More effort, the same ceiling.

Business architecture works in a different order:

- **Position** — define the strategic space only you occupy.
- **Architect** — design a flagship offer and the ecosystem around it.
- **Acquire** — build a deliberate path for the clients you want most.
- **Convert** — create a journey that qualifies, prepares and commits buyers.
- **Compound** — design for lifetime value, renewal and referral.

Only then does visibility do what it's supposed to do.

Not more complexity. **More intention.**

In my next email, I'll share how we could look at this for your business specifically.

Sofia`,
  },
  {
    key: 'nurture_7',
    name: 'Email 7 — Your next move',
    delay_hours: 264,
    subject: 'Your next move',
    preheader: 'An invitation for established experts ready to build their next level intentionally.',
    cta_label: 'Apply for a private strategy session',
    cta_url: '{{apply_link}}',
    body: `{{first_name|Hello}},

Over the last few emails, we've looked at the structure behind premium growth: positioning, offer architecture, acquisition, conversion and the client ecosystem.

If you recognised your business in any of it, there is a next step.

I work privately with a small number of established coaches, consultants and founders on their business architecture. It begins with a strategy session — a focused conversation about where your business is today, where the structural constraints are, and what your next level would require.

It's by application, and it isn't for everyone. It's designed for experts who already have an established business — proven offers, paying clients and meaningful revenue — and who are ready to make strategic changes.

If that's you, you can apply below.

If the timing isn't right, keep the framework close. The five shifts will still be there when you're ready.

Sofia`,
  },
];

const TRANSACTIONAL = [
  {
    key: 'application_received_qualified',
    name: 'Application received — invited to book',
    subject: 'Your application — next step',
    preheader: 'Choose a time for your private strategy session.',
    cta_label: 'Choose a time',
    cta_url: '{{booking_link}}',
    body: `{{first_name|Hello}},

Thank you for your application. Based on your answers, the next step is a private strategy session.

If you haven't already chosen a time, you can do so below. The session is a focused conversation about your business architecture — where it is today, where the constraints are and what the next level would require.

Sofia`,
  },
  {
    key: 'application_received_review',
    name: 'Application received — under review',
    subject: 'Your application has been received',
    preheader: 'Thank you. Here’s what happens next.',
    cta_label: '',
    cta_url: '',
    body: `{{first_name|Hello}},

Thank you for your application and for the thought you put into it.

Every application is reviewed individually. If there is a fit, you'll receive an email with the next step within two business days.

Sofia`,
  },
  {
    key: 'booking_confirmed',
    name: 'Booking confirmation',
    subject: 'Your strategy session is confirmed',
    preheader: '{{session_time}}',
    cta_label: '',
    cta_url: '',
    admin_note: 'Sent when a booking is recorded (if enabled under Settings → Booking). Calendly also sends its own confirmation — disable one of them to avoid duplicates.',
    body: `{{first_name|Hello}},

Your private strategy session is confirmed for **{{session_time}}**.

Before we speak:

- Have your current offers and pricing to hand.
- Know your revenue for the last six months.
- Be ready to describe what the next twelve months should look like.

Need to change the time? [Reschedule]({{reschedule_link}}) or [cancel]({{cancel_link}}).

Sofia`,
  },
  {
    key: 'booking_reminder',
    name: 'Booking reminder',
    subject: 'Reminder: your strategy session',
    preheader: '{{session_time}}',
    cta_label: '',
    cta_url: '',
    body: `{{first_name|Hello}},

A short reminder that your private strategy session is at **{{session_time}}**.

If anything has changed, you can [reschedule]({{reschedule_link}}) or [cancel]({{cancel_link}}).

Sofia`,
  },
  {
    key: 'internal_new_application',
    name: 'Internal — new application notification',
    subject: 'New application: {{full_name}} ({{qualification_status}})',
    preheader: '',
    cta_label: 'Review application',
    cta_url: '{{admin_link}}',
    body: `A new application has been submitted.

- **Name:** {{full_name}}
- **Business:** {{business_name}}
- **Email:** {{email}}
- **Qualification (rules):** {{qualification_status}}`,
  },
  {
    key: 'internal_new_booking',
    name: 'Internal — new booking notification',
    subject: 'New strategy session booked: {{full_name}}',
    preheader: '',
    cta_label: 'Open in admin',
    cta_url: '{{admin_link}}',
    body: `A strategy session has been booked.

- **Name:** {{full_name}}
- **Email:** {{email}}
- **Time:** {{session_time}}`,
  },
];

module.exports = { NURTURE, TRANSACTIONAL };
