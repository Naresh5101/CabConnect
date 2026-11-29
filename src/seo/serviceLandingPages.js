export const serviceLandingPages = [
  {
    path: "/chennai-local-cab",
    title: "Chennai Local Cab Booking | Daily & Hourly Rides | CabConnect",
    description: "Request point-to-point and hourly local cab rides in Chennai. Share your pickup, destination and schedule to get an estimate and confirm availability.",
    eyebrow: "LOCAL RIDES IN CHENNAI",
    h1: "Book a local cab in Chennai",
    intro: "Plan point-to-point city rides or book a cab by the hour. Share your pickup, destination and travel time to request an estimate from CabConnect Chennai.",
    heroImage: "/daily-ride-passenger.webp",
    heroAlt: "Passenger travelling on a daily cab ride in Chennai",
    linkTitle: "Chennai local cab",
    linkSummary: "Point-to-point city rides and hourly cab rentals.",
    ctaLabel: "Plan a local ride",
    ctaHref: "/?service=daily#book",
    sections: [
      {
        heading: "Choose the Chennai ride that fits your day",
        paragraphs: [
          "Choose Daily rides for a point-to-point trip across Chennai. Enter your pickup, destination, date and preferred time to request a ride.",
          "For several appointments or stops, choose Hourly Rental and select the number of hours you need. The team will confirm service availability and the final quotation.",
        ],
        items: [
          "Daily rides for a pickup and drop-off.",
          "Hourly cab rentals for flexible city plans.",
          "Schedule a ride for later or request a ride for now.",
        ],
      },
      {
        heading: "How to request a local cab",
        ordered: true,
        items: [
          { title: "Enter your locations", description: "Share the Chennai pickup area and destination or describe your hourly plan." },
          { title: "Choose your trip details", description: "Select the date, time, passenger count and preferred vehicle." },
          { title: "Review and confirm", description: "Request an estimate, then wait for the team to confirm availability and the final fare." },
        ],
      },
      {
        heading: "Know what is included before you travel",
        paragraphs: [
          "Any on-screen fare is an estimate based on the trip details provided. Your ride is not confirmed until CabConnect checks vehicle availability and shares the final quotation.",
          "Point-to-point estimates include a Google Maps FASTag toll estimate for the mapped route when available; hourly rental tolls depend on the confirmed itinerary. Actual tolls may vary, and parking, waiting time and other trip-specific charges are confirmed with the quotation.",
        ],
      },
    ],
    faqs: [
      {
        question: "Can I schedule a local cab in advance?",
        answer: "Yes. Choose the schedule option in the booking form and provide your preferred date and pickup time. Availability is confirmed by the team.",
      },
      {
        question: "Can I request an hourly cab in Chennai?",
        answer: "Yes. Select Hourly Rental and choose the requested duration in the booking form. The team will confirm the plan and quotation.",
      },
      {
        question: "Is the displayed fare a confirmed booking price?",
        answer: "No. It is an estimate only. The booking is confirmed after the team checks vehicle availability and shares the final fare.",
      },
    ],
    relatedLinks: [
      { href: "/chennai-outstation-cab", label: "Chennai outstation cab bookings" },
      { href: "/chennai-arupadai-veedu-tour", label: "Arupadai Veedu temple tour" },
    ],
  },
  {
    path: "/chennai-outstation-cab",
    title: "Chennai Outstation Cab Booking | One-Way & Round Trips | CabConnect",
    description: "Request an outstation cab from Chennai for one-way or round-trip travel. Share your route and dates to receive an estimate and confirm availability.",
    eyebrow: "OUTSTATION TRIPS FROM CHENNAI",
    h1: "Chennai outstation cab booking",
    intro: "Plan a one-way or return cab trip from Chennai. Share your destination, travel dates, passenger count and vehicle preference to request a route-based estimate.",
    heroImage: "/outstation-roundtrip-passenger.webp",
    heroAlt: "Family travelling on an outstation cab journey",
    linkTitle: "Outstation cabs",
    linkSummary: "Plan one-way and round-trip travel from Chennai.",
    ctaLabel: "Plan an outstation trip",
    ctaHref: "/?service=oneway#book",
    sections: [
      {
        heading: "Choose one-way or round-trip travel",
        paragraphs: [
          "Use the outstation booking form for a one-way journey from Chennai or a return trip. Add your destination, dates and pickup time so the team can review the route and vehicle availability.",
          "For a return journey, enter the return date as well. If your destination or itinerary changes, update the trip details before requesting the final quotation.",
        ],
      },
      {
        heading: "Popular routes from Chennai",
        paragraphs: [
          "CabConnect has dedicated trip information for Chennai-to-Kodaikanal and Chennai-to-Ooty journeys. Explore those routes or request a quote for another destination.",
        ],
        items: [
          { title: "Chennai to Kodaikanal cab", href: "/chennai-to-kodaikanal-cab" },
          { title: "Chennai to Ooty cab", href: "/chennai-to-ooty-cab" },
          { title: "Browse South India tour packages", href: "/tour-packages" },
        ],
      },
      {
        heading: "Understand your outstation estimate",
        paragraphs: [
          "The route and vehicle details can be used to calculate an indicative estimate. It is not a confirmed fare or booking; the team must confirm vehicle availability and the final quotation.",
          "The displayed total includes Google Maps FASTag toll pricing for the mapped route. It is an estimate; actual tolls may vary. Parking, waiting charges, taxes and other trip-specific costs are confirmed with the team before accepting a quote.",
        ],
      },
    ],
    faqs: [
      {
        question: "Can I book a one-way outstation cab from Chennai?",
        answer: "Yes. Choose the Outstation and One way options, enter your destination and trip details, then request an estimate.",
      },
      {
        question: "Can I request a round-trip cab?",
        answer: "Yes. Choose Round trip and enter both your departure and return dates. The team will confirm the itinerary and quotation.",
      },
      {
        question: "Are tolls and parking included in the estimate?",
        answer: "The displayed route estimate includes Google Maps India FASTag toll pricing when available; actual tolls may vary. Parking and other trip-specific costs are confirmed with the team.",
      },
    ],
    relatedLinks: [
      { href: "/chennai-local-cab", label: "Chennai local cab bookings" },
      { href: "/chennai-arupadai-veedu-tour", label: "Arupadai Veedu temple tour" },
    ],
  },
  {
    path: "/chennai-arupadai-veedu-tour",
    title: "Arupadai Veedu Tour from Chennai | Six Murugan Temples | CabConnect",
    description: "Plan a cab tour from Chennai covering the six Arupadai Veedu Murugan temples. Select and order your stops, then request a route estimate.",
    eyebrow: "MURUGAN TEMPLE JOURNEYS",
    h1: "Plan an Arupadai Veedu tour from Chennai",
    intro: "Plan a road journey to the six Arupadai Veedu, the sacred abodes of Murugan. Select the temples, arrange your stop order and request a trip-specific cab quotation.",
    heroImage: "/murugan-temple-intro.webp",
    heroAlt: "Illustrative introduction to Murugan temple journeys in Tamil Nadu",
    linkTitle: "Arupadai Veedu tour",
    linkSummary: "Plan a cab journey to the six Murugan abodes.",
    ctaLabel: "Plan your temple journey",
    ctaHref: "/#temple-tours",
    sections: [
      {
        heading: "The six Arupadai Veedu temples",
        paragraphs: [
          "Build your itinerary around the six Murugan temples listed below. They are in different parts of Tamil Nadu, so choose a practical stop order and confirm the travel schedule before departure.",
        ],
        items: [
          { title: "Thiruparankundram Murugan Temple", description: "Thiruparankundram, Madurai" },
          { title: "Tiruchendur Murugan Temple", description: "Tiruchendur, Thoothukudi" },
          { title: "Palani Murugan Temple", description: "Palani, Dindigul" },
          { title: "Swamimalai Murugan Temple", description: "Swamimalai, Thanjavur" },
          { title: "Thiruthani Murugan Temple", description: "Thiruthani, Tiruvallur" },
          { title: "Pazhamudircholai Murugan Temple", description: "Near Madurai" },
        ],
      },
      {
        heading: "Plan the route at your pace",
        paragraphs: [
          "Use the Temple Tours planner to select all six Arupadai Veedu temples or choose only the stops that fit your trip. You can arrange the stop order and request a road-route estimate for your selection.",
          "The route estimate is not a fixed schedule. Temple opening times, darshan arrangements, road conditions and the time needed at each stop should be checked when planning your dates.",
        ],
      },
      {
        heading: "Request a cab quotation",
        ordered: true,
        items: [
          { title: "Choose your temples", description: "Select the six abodes or create a shorter route in the temple planner." },
          { title: "Review your stop order", description: "Arrange the stops in your preferred order and share your pickup and travel dates." },
          { title: "Confirm the trip details", description: "The CabConnect team will check vehicle availability, route details and the final quotation." },
        ],
      },
      {
        heading: "What the cab request covers",
        paragraphs: [
          "The request is for cab travel and a route-based quotation. Temple entry, darshan tickets, accommodation and meals are not represented as included; arrange or confirm those separately.",
          "Sending a request does not confirm a booking. The team will contact you to confirm the vehicle, trip plan, availability and final fare.",
        ],
      },
    ],
    faqs: [
      {
        question: "Can I select all six Arupadai Veedu temples?",
        answer: "Yes. The Temple Tours planner lets you select all six temples and arrange the stop order. Confirm a realistic travel schedule with the team.",
      },
      {
        question: "Can I visit all six temples in one day?",
        answer: "The temples are spread across different districts, so a one-day schedule may not be practical. Check travel times and temple timings, and agree the itinerary with the team before booking.",
      },
      {
        question: "Does the cab quotation include darshan tickets or accommodation?",
        answer: "The cab request does not state that temple entry, darshan tickets, accommodation or meals are included. Please arrange or confirm those separately.",
      },
      {
        question: "Are route tolls part of the temple tour estimate?",
        answer: "The mapped-route toll estimate is included in the displayed total when Google Maps can price the route. Actual tolls may vary; overnight hotel stays, parking and other trip-specific charges are confirmed separately.",
      },
    ],
    relatedLinks: [
      { href: "/#temple-tours", label: "Open the Temple Tours planner" },
      { href: "/chennai-outstation-cab", label: "Chennai outstation cab bookings" },
    ],
  },
];

export function getServiceLandingPage(pathname) {
  const normalizedPath = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return serviceLandingPages.find((page) => page.path === normalizedPath) || null;
}
