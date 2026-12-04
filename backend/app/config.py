import os

from dotenv import load_dotenv

# Picks up backend/.env (or the repo-root .env) for local runs; real env vars still win.
load_dotenv()

DATABASE_URL = os.getenv("DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/ai_trip_optimizer")
JWT_SECRET = os.getenv("JWT_SECRET", "dev-secret-change-me")
JWT_ALGORITHM = "HS256"
JWT_EXPIRE_MINUTES = 60 * 24

# compose_node's rationale. With no key the pipeline falls back to a template rationale.
# Any OpenAI-compatible endpoint works (e.g. Gemini's free tier) by setting OPENAI_BASE_URL.
# `or` so an empty OPENAI_MODEL= / OPENAI_BASE_URL= line in .env falls back to the default.
OPENAI_API_KEY = os.getenv("OPENAI_API_KEY", "")
OPENAI_BASE_URL = os.getenv("OPENAI_BASE_URL") or None
OPENAI_MODEL = os.getenv("OPENAI_MODEL") or "gpt-4o-mini"

# Real travel data (app/travel_data.py).
# Flights: free token from https://www.travelpayouts.com (Profile -> API token).
TRAVELPAYOUTS_TOKEN = os.getenv("TRAVELPAYOUTS_TOKEN", "")
# Hotels: a SerpApi key (Google Hotels prices) from https://serpapi.com, free plan, no card.
# Without one, hotel prices are shown as unavailable.
SERPAPI_API_KEY = os.getenv("SERPAPI_API_KEY", "")
SEARCH_CACHE_MINUTES = int(os.getenv("SEARCH_CACHE_MINUTES") or "30")
# Tourist attractions and restaurants (app/places.py): a free OpenTripMap key from
# https://dev.opentripmap.org (5,000 requests a day, non-commercial). Without one, the
# Explore view says it isn't set up instead of showing anything made up.
OPENTRIPMAP_API_KEY = os.getenv("OPENTRIPMAP_API_KEY", "")
# A city's places are fetched once and kept this many days in the city_places table.
PLACES_CACHE_DAYS = int(os.getenv("PLACES_CACHE_DAYS") or "30")
# Where flights come from: "google" (Google Flights via SerpApi, live, needs SERPAPI_API_KEY;
# falls back to Travelpayouts when it fails or finds nothing) or "travelpayouts" (cached fares only).
FLIGHT_SOURCE = (os.getenv("FLIGHT_SOURCE") or "google").strip().lower()
# Optional: Google Places (New) for restaurant photos, ratings and opening hours in Explore
# (app/google_places.py). Paid, billed per request on a Google Cloud project with billing on.
# Without a key, restaurants keep OpenStreetMap's data only. GOOGLE_PLACES_MAX caps how many
# restaurants are looked up per city view, so one view costs at most 2 x that many requests.
GOOGLE_PLACES_API_KEY = os.getenv("GOOGLE_PLACES_API_KEY", "")
GOOGLE_PLACES_MAX = int(os.getenv("GOOGLE_PLACES_MAX") or "6")

# Sign in with Google: the OAuth Web client ID from Google Cloud (Google Auth Platform -> Clients).
# Only the ID is needed, to check that Google's ID tokens were issued for this app; without it
# POST /auth/google answers 503 and email/password sign-in still works.
GOOGLE_CLIENT_ID = os.getenv("GOOGLE_CLIENT_ID", "")

# Notification emails (app/mailer.py) through Resend; without both, alerts stay in the app only.
RESEND_API_KEY = os.getenv("RESEND_API_KEY", "")
MAIL_FROM = os.getenv("MAIL_FROM", "")
# The web app's address, for links in emails.
APP_URL = (os.getenv("APP_URL") or "http://localhost:3000").rstrip("/")
# Vercel Cron sends "Authorization: Bearer <CRON_SECRET>" to /cron/notifications; without a
# secret the endpoint is closed (403), so nobody else can trigger mass emails.
CRON_SECRET = os.getenv("CRON_SECRET", "")
