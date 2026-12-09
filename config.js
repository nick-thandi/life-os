// Life OS configuration.
// Nothing here is secret: a Google OAuth *client ID* is public by design.
// Never put passwords, API keys with write access, or family data in this repo.
window.LIFE_OS_CONFIG = {
  // Paste the OAuth 2.0 Web client ID from Google Cloud Console here.
  // Leave empty to run in demo mode with made-up data.
  googleClientId: "267063610765-60nthkltc39dtmqp5n3916hjbnr4beo0.apps.googleusercontent.com",

  // The shared family calendar that every screen reads.
  calendarId: "oceansfamily2018@gmail.com",

  // People shown as cards. "prefixes" are matched against the start of an
  // event title, e.g. "Dad: off work" or "Kini - karate". Anything that does
  // not match a person is shown under "Family".
  people: [
    { id: "dad",   name: "Dad",   prefixes: ["dad", "nick"], avatar: "🦁", calendar: "nickthandi7@gmail.com",
      calendars: ["t9k6vkci8uki806eaccu10ruek@group.calendar.google.com"] }, // Tottenham fixtures
    { id: "mum",   name: "Mum",   prefixes: ["mum", "sam"],  avatar: "🐵", calendar: "s16thandi7165@gmail.com" },
    { id: "kini",  name: "Kini",  prefixes: ["kini", "mia"], avatar: "🦄" },
    { id: "pooks", name: "Pooks", prefixes: ["pooks", "summer"], avatar: "🐷" },
  ],
  familyAvatar: "🏡",
  // Words that mean several people at once, e.g. "Routine: kids' bath".
  groups: { kids: ["kini", "pooks"], children: ["kini", "pooks"] },
  // Entries with no person at the front ("Baba arrives: ...", "School closed: ...", "Renewal check: ...") go on the
  // cards of anyone the text names, anyone these words point to, and always the adults.
  adults: ["dad", "mum"],
  cardHints: { kini: ["school"], pooks: ["nursery"] },


  // Event titles starting with any of these are treated as routine and are
  // shown smaller (they still appear, nothing is hidden).
  routinePrefixes: ["routine", "[block]"],

  // Google Tasks lists that count as the in-tray, in order of preference.
  // Tickets are read from every one that exists and added to the first that
  // exists (created with the first name if none do). Several names because
  // voice assistants mishear "in-tray".
  taskListNames: ["Tickets", "Ticket", "My Tasks", "In-tray", "Inbox", "Entry"],

  // The brain (Supabase). Public project URL; nothing secret.
  brainUrl: "https://dxvzirwrgivwlfbvzcdp.supabase.co/functions/v1",

  // The family guide (Google Slides, shared only with the two parents). Shown as a link under More, in Chat and in the In-tray help.
  guideUrl: "https://docs.google.com/presentation/d/1IU5GsNJzvy-tEddgY8QGmF9XhDzgpU6G3knWA8DuWOE/edit",

  // Refresh interval in minutes for the live view.
  refreshMinutes: 5,

  timeZone: "Europe/London",
  // Shown in the strip above the cards. Keys are weekdays, 0 = Sunday. A calendar entry titled
  // "Menu: ..." or "Helper: ..." on a given day replaces these for that day.
  // Helpers are the people outside the four of us who are helping that day.
  helpers: { 2: "Masi and Chacha", 4: "Nani", 5: "Baba and Bibi" },
  menu: { 0: "Curry + rice", 1: "Sunday's leftovers", 2: "Pizza + veg", 3: "Fish + chips", 4: "Curry", 5: "Eating out or takeaway", 6: "Restaurant" },
};
