// Plain guides for people renting, letting, buying and building in Uganda. Every rule here was read in the law or on the
// ministry's own page (listed under `sources`); `checked` is the day that was done. Re-read them before changing a figure.

export type GuideTopic = "rent" | "let" | "buy" | "build";
export type Guide = {
  slug: string; title: string; intro: string; topics: [GuideTopic, ...GuideTopic[]]; checked: string;
  /** Text may hold links to our own pages: [words](/path). */
  sections: { title: string; text?: string[]; list?: string[] }[];
  sources: [string, string][]; next: [string, string];
};

const TENANCY: [string, string] = ["Landlord and Tenant Act, 2022 (ULII)", "https://ulii.org/en/akn/ug/act/2022/9/eng@2023-12-31"];
const LAND: [string, string] = ["Land Act (ULII)", "https://ulii.org/en/akn/ug/act/1998/16/eng@2023-12-31"];
const MINISTRY: [string, string] = ["Ministry of Lands: procedures and fees", "https://mlhud.go.ug/ministry-procedures-for-land/"];
const BUILDING: [string, string] = ["Building Control Act, 2013 (KCCA copy)", "https://www.kcca.go.ug/media/docs/Building-Control-Act-No-10-of-2013.pdf"];

export const GUIDES: Guide[] = [
  {
    slug: "renting-a-house-in-kampala", title: "How to Rent a House in Kampala: A Step-by-Step Guide",
    intro: "What to budget, what to check on the visit, and what to have in writing before you pay for a home in and around Kampala.",
    topics: ["rent"], checked: "2026-12-26",
    sections: [
      { title: "1. Work out what you need at the start", text: ["You pay more in the first month than in any other. Plan for these:"], list: [
        "Rent in advance. A landlord may not require more than three months ahead, unless you both agree to more.",
        "A security deposit, if one is asked for. By law it can't be more than one month's rent.",
        "Moving costs, and anything the home doesn't have, such as curtains, a cooker or a water tank.",
      ] },
      { title: "2. Choose the area before the house", text: ["Travel time matters as much as rent. Try the journey to work or school at the hour you would really make it. Then compare prices: see [homes for rent in and around Kampala](/houses-for-rent/kampala) or [every area with homes on offer](/areas)."] },
      { title: "3. See the home yourself", text: ["Never pay for a home you haven't been inside. When you visit:"], list: [
        "Run every tap and flush the toilet. Ask how often the water goes off, and whether there is a tank.",
        "Check whether you have your own electricity and water meters, or share them. Sharing often leads to arguments.",
        "Look at ceilings and corners for damp, and ask how the road and compound are after heavy rain.",
        "Check locks, windows, the gate and lighting. Go back once after dark.",
        "Ask a neighbour what the place is like to live in.",
      ] },
      { title: "4. Make sure the person can rent it to you", text: ["Ask who owns the property. If you are dealing with an agent, ask to see their written appointment: the law says an agent's appointment must be in writing and available to you. Be careful with anyone who asks for money to “hold” a home before you have seen it or signed anything."] },
      { title: "5. Get it in writing", text: ["An agreement worth UGX 500,000 or more generally can't be enforced in court unless it is in writing or in an electronic message. Your agreement should say:"], list: [
        "the rent, the day it is due and how to pay it", "how long the agreement runs, and the notice each side must give", "the deposit, and what could be taken from it",
        "who pays for water, electricity, rubbish and security", "who repairs what",
      ] },
      { title: "6. Record the condition on the first day", text: ["Take dated photos of every room, and of meter readings, before you move your things in. A deposit can't be kept for normal wear and tear, and photos settle most disagreements."] },
      { title: "7. Keep every receipt", text: ["The landlord must give you a receipt for rent, and a written one for the deposit. Read [your rights as a tenant](/guides/tenant-and-landlord-rights-uganda) for what happens with rent increases, repairs and notice."] },
    ],
    sources: [TENANCY], next: ["/listings", "See homes for rent"],
  },
  {
    slug: "tenant-and-landlord-rights-uganda", title: "Tenant and Landlord Rights in Uganda: The 2022 Act in Plain Words",
    intro: "Rent increases, deposits, repairs, notice and eviction under Uganda's Landlord and Tenant Act, explained simply.",
    topics: ["rent", "let"], checked: "2026-12-26",
    sections: [
      { title: "Rent increases", list: [
        "Unless your agreement says otherwise, rent can't go up by more than 10% a year. The Minister can set a different figure.",
        "The landlord must give at least 60 days' notice of an increase.", "Rent can't be raised more than once in 12 months.",
        "During a fixed term, rent can't go up unless the agreement allows it.", "An increase that breaks these rules is invalid.",
      ] },
      { title: "Paying rent", list: [
        "Rent is in Uganda shillings unless both sides agree otherwise.", "A landlord can't require more than three months' rent in advance, unless both agree.",
        "A receipt must be given for rent. If you pay in person, you get it straight away.",
      ] },
      { title: "Security deposit", list: [
        "There can be only one deposit, of no more than one month's rent.", "The landlord must say in writing when any of it may be kept, and give a written receipt for it.", "It can't be kept for normal wear and tear.",
      ] },
      { title: "Repairs", text: ["A home must be fit to live in when you move in. The landlord looks after the outside of the building and the shared areas. The tenant takes care of the home and pays for damage they cause."], list: [
        "A tenant may do urgent repairs, such as a burst pipe, a blocked toilet, a serious roof leak or a dangerous electrical fault. For other repairs, the tenant may act after giving 14 days' notice that has not worked.",
        "Tell the landlord in writing straight after the work, and keep the receipts.",
      ] },
      { title: "The landlord coming in", text: ["The landlord must give written notice before entering. No notice is needed in an emergency."] },
      { title: "Ending the tenancy", text: ["For a home, the notice is at least:"], list: ["7 days for a weekly tenancy", "30 days for a monthly tenancy", "60 days for a yearly tenancy"] },
      { title: "Unpaid rent and eviction", text: [
        "A landlord can go to court for unpaid rent. If rent stays unpaid for more than 30 days, the landlord may take the premises back, in the presence of a local council official and the police.",
        "A landlord may not force a tenant out in any other way. A tenant who is wrongly evicted can go to court, or claim relief equal to three months' rent.",
      ] },
      { title: "Letting someone else live there", text: ["A tenant needs the landlord's written consent to sublet or pass on the tenancy. Doing it without consent ends the tenancy. The landlord can't refuse without a good reason."] },
      { title: "What the Act doesn't cover", text: ["Some places are left out of the Act, so check that it applies to yours. For help with a dispute, talk to your local council, a lawyer or a legal aid office."] },
    ],
    sources: [TENANCY], next: ["/listings", "See homes for rent"],
  },
  {
    slug: "buying-land-in-uganda", title: "How to Buy Land in Uganda Safely: Checks, Steps and Fees",
    intro: "The checks to make before you pay, how a title is transferred, and the fees the Ministry of Lands lists.",
    topics: ["buy"], checked: "2026-12-26",
    sections: [
      { title: "1. Know what kind of land it is", text: ["The four kinds of ownership give you different rights. Read [mailo, freehold, leasehold and customary land explained](/guides/land-titles-in-uganda) first. If you are not a Ugandan citizen, you can only take a lease."] },
      { title: "2. Do an official search", text: ["A search at the land office shows who the registered owner is, and whether anything is registered against the land, such as a mortgage or a caveat. Don't rely on a photocopy of a title. The Ministry describes it this way:"], list: [
        "Write a request with the land's details: county, block and plot for mailo; volume and folio for leasehold or freehold.", "Pay the UGX 10,000 search fee at the bank and show the receipt.", "A search letter is issued within 2 days.",
      ] },
      { title: "3. Visit, and bring a surveyor", list: [
        "Have a registered surveyor confirm the boundaries match the title.", "Ask everyone living on or farming the land what right they have to it. Lawful and bona fide occupants have rights even when someone else holds the title.",
        "Talk to the neighbours and the local council chairperson.", "Check for wetlands, road reserves and access.",
      ] },
      { title: "4. Check the family agrees", text: ["Family land can't be sold without the consent of the owner's husband or wife. A sale without it is void, even if you didn't know. Ask for the consent in writing."] },
      { title: "5. Use your own lawyer, and pay last", text: ["Have a lawyer who works for you, not the seller, write the agreement. Pay through a bank so there is a record. Don't pay a deposit before the search and the visit."] },
      { title: "6. Transfer the title into your name", text: ["You are not the registered owner until this is done. For freehold and leasehold, the Ministry lists signed transfer forms, two consent forms, passport photos and the duplicate certificate of title. The land is valued, stamp duty is paid, and the papers go to the registry."] },
      { title: "What it costs", text: ["Fees on the Ministry's page when we checked. Confirm the stamp duty rate with URA before you budget, because it can change:"], list: [
        "Search: UGX 10,000", "Stamp duty, freehold and leasehold: 1.5% of the land's value", "Stamp duty, mailo: 1% of the land's value", "Registration: UGX 10,000", "Consent (freehold and leasehold): UGX 10,000", "Your lawyer's and surveyor's fees are extra",
      ] },
    ],
    sources: [MINISTRY, LAND], next: ["/sale?kind=land", "See land for sale"],
  },
  {
    slug: "land-titles-in-uganda", title: "Mailo, Freehold, Leasehold and Customary Land in Uganda Explained",
    intro: "The four kinds of land ownership in Uganda, what each one means for a buyer, and what kibanja holders can claim.",
    topics: ["buy"], checked: "2026-12-26",
    sections: [
      { title: "The four kinds", text: ["All land in Uganda belongs to its citizens, and is held in one of four ways: customary, freehold, mailo or leasehold."] },
      { title: "Freehold", text: ["You are the registered owner, normally for ever, and can use, sell, lease or mortgage the land within the law."] },
      { title: "Mailo", text: ["Registered land held for ever, found mostly in Buganda. What makes it different is that ownership of the land can be separate from ownership of what lawful or bona fide occupants have built or planted on it. That is why you must find out who is living there before you buy."] },
      { title: "Leasehold", text: ["You hold the land for a set time, on terms agreed with its owner, and pay as agreed. Before buying a lease, check how many years are left, what the land may be used for, and whether the owner must agree to the sale."] },
      { title: "Customary", text: ["Land held under the customs of the area, often by a family or community, and usually without a title. It can be owned for ever. Holders can apply for a certificate of customary ownership through the area land committee."] },
      { title: "What about a kibanja?", text: ["A kibanja is the usual name for a holding on someone else's registered land. The law protects lawful and bona fide occupants. For example, someone who had used the land for twelve years or more before the 1995 Constitution, without the owner objecting, is a bona fide occupant.", "An occupant needs the landowner's consent to pass on or divide the holding. If you are offered a kibanja, you are not buying the title: get the landowner's written consent and a lawyer's advice first."] },
      { title: "If you are not a Ugandan citizen", text: ["You can't own mailo or freehold land. You can take a lease of up to 99 years. A lease of five years or more must be registered."] },
      { title: "Before you buy any of them", text: ["Do an official search and visit the land. Our guide to [buying land safely](/guides/buying-land-in-uganda) goes through each step and fee."] },
    ],
    sources: [LAND], next: ["/sale?kind=land", "See land for sale"],
  },
  {
    slug: "building-permit-uganda", title: "Building Permits in Uganda: What You Need Before You Build",
    intro: "Who gives the permit, what to hand in, how long you have to build, and the occupation permit you need at the end.",
    topics: ["build", "buy"], checked: "2026-12-26",
    sections: [
      { title: "You need a permit first", text: ["It is an offence to build without a valid permit. It comes from the Building Committee for the area where the land is. In Kampala, start with KCCA; elsewhere, with your municipality or district."] },
      { title: "What to prepare", list: [
        "The land title or other proof that you own the land. If the land isn't yours, ask the committee what it needs from the owner.", "Building plans. Use a registered architect, and an engineer for the structure.", "The application form, filled in and signed.",
      ], text: ["Ask the committee for its own list and fees before you pay for drawings, because these can differ. You can start from [a ready-made house plan](/build/plans) and have it adjusted to your plot."] },
      { title: "How long it takes", text: ["The Act gives the committee 30 days to decide. If it can't decide in time, it must tell you in writing. If it refuses, it must give reasons, and you can correct the application or appeal within 30 days."] },
      { title: "Once you have it", list: ["Start within 12 months of the permit.", "Finish within 60 months (five years) of starting. You can apply for more time.", "Build what was approved. If you want to change the design, ask first."] },
      { title: "Before anyone moves in", text: ["When the building is finished, tell the committee and apply for an occupation permit. It should inspect within 14 days. Using the building without this permit is an offence, unless the use is needed to finish the work."] },
      { title: "Small works", text: ["Minor building works have a simpler permit. Ask the Building Control Officer whether yours counts before you start."] },
    ],
    sources: [BUILDING], next: ["/build/start", "Start your project"],
  },
  {
    slug: "letting-your-property-in-uganda", title: "How to Rent Out Your Property in Uganda: A Landlord's Checklist",
    intro: "Getting a house ready, setting the rent, choosing a tenant and staying within the law, step by step.",
    topics: ["let"], checked: "2026-12-26",
    sections: [
      { title: "1. Get the home ready", text: ["A home must be fit to live in when the tenant arrives, and you look after the outside and the shared areas. Fix leaks, wiring, locks and drains first. Separate water and electricity meters prevent most later arguments."] },
      { title: "2. Set the rent from real prices", text: ["Look at what similar homes nearby are asking today: [browse homes by area](/areas). An empty month costs more than a slightly lower rent."] },
      { title: "3. Show it well", list: ["Take photos in daylight, of every room, the outside and the parking.", "Say the size, the water and power arrangements, and exactly what is included.", "Give the true location. It saves everyone wasted visits."] },
      { title: "4. Choose the tenant carefully", list: ["Ask for identification and proof of work or income.", "Speak to their last landlord.", "Use the same questions for everyone who applies."] },
      { title: "5. Put it in writing", text: ["An agreement worth UGX 500,000 or more generally can't be enforced in court unless it is in writing or in an electronic message. Set out the rent, the due date, the deposit, who pays which bills, repairs and notice."] },
      { title: "6. Know the limits", list: [
        "One deposit only, of no more than one month's rent, with a written receipt.", "No more than three months' rent in advance, unless the tenant agrees.", "Unless the agreement says otherwise, increases of no more than 10% a year. They need 60 days' notice, and can't come more than once in 12 months.",
        "Written notice before you enter, except in an emergency.",
      ], text: ["The full picture is in [tenant and landlord rights](/guides/tenant-and-landlord-rights-uganda)."] },
      { title: "7. Keep records", text: ["Give a receipt for every payment, and record the home's condition with photos on the day the tenant moves in and the day they leave. You will need the records for your tax return too."] },
      { title: "Or hand it to a manager", text: ["CasaVilla can find and vet tenants, collect rent, handle repairs and send you a statement every month. See [how it works for landlords](/how-it-works#landlords)."] },
    ],
    sources: [TENANCY], next: ["/list", "List your property"],
  },
];
