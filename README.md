# Weather-Aware Truck Routing

A full-stack **React + Django** web application that helps truck drivers choose the safest route based on **weather forecasts**, **load weight rules**, and **travel time**.

## Features

- **3 Route Options:** Generates 3 truck routes using TomTom Routing (`travelMode=truck` + detour fallback if fewer than 3 alternatives are returned).
- **Live City Autocomplete:** Debounced Geoapify Places Autocomplete (`type=city`) with session & server caching.
- **ETA-Matched Weather Sampling:** Samples checkpoints every **10 / 25 / 50 miles** along each route and fetches hourly wind, rain, and snowfall forecasts from **Open-Meteo** at each checkpoint's exact ETA.
- **Risk & Load Escalation Engine:**
  - **Wind:** `<25 mph` Low · `25–34` Moderate · `35–44` High · `45–54` Severe · `≥55 mph` No Travel
  - **Rain:** `<0.10 in/hr` Low · `0.10–0.25` Moderate · `0.25–0.50` High · `0.50–1.00` Severe · `>1.00` No Travel
  - **Snow:** `<0.5 in/hr` Low · `0.5–1.0` Moderate · `1.0–2.0` High · `2.0–3.0` Severe · `>3.0` No Travel
  - **Load Rules:** `≥55 mph` → No Travel (any load) · `45–54 mph` + `>30,000 lb` → No Travel · `35–44 mph` + `>40,000 lb` → Severe
- **Best Route Recommendation:** Ranks routes by `No Travel miles` → `Fewest Severe miles` → `Fewest High miles` → `Lowest average risk` → `Shortest travel time`.
- **Interactive Map & 0–48h Corridor Heatmap:** Built with **MapLibre GL JS** (`OpenFreeMap` tiles). Pre-fetches the 48-hour corridor grid in a single backend response so scrubbing or playing the 0–48h forecast slider runs smoothly at 60fps with zero extra API calls.

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite, Material UI, Custom CSS, MapLibre GL JS
- **Backend:** Django 6, Django REST Framework, Gunicorn
- **APIs:** TomTom Routing & Geocoding, Geoapify Autocomplete, Open-Meteo Forecast

## Local Development

### 1. Backend (`backend/`)
```bash
cd backend
python -m venv venv
# Windows: .\venv\Scripts\Activate.ps1
# macOS/Linux: source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env   # add your TomTom ROUTING_API_KEY and GEOAPIFY_API_KEY
python manage.py migrate
python manage.py test routing
python manage.py runserver
```

### 2. Frontend (`frontend/`)
```bash
cd frontend
npm install
cp .env.example .env   # VITE_API_BASE_URL=http://127.0.0.1:8000
npm run dev
```

## Free Deployment (No Credit Card Required)

- **Backend (`backend/Dockerfile`):** Deploy as a Docker Space on Hugging Face Spaces (port `7860`) with `SECRET_KEY`, `ROUTING_API_KEY`, `GEOAPIFY_API_KEY`, `DEBUG=False`, `ALLOWED_HOSTS=.hf.space`, and `CORS_ALLOWED_ORIGINS=https://your-app.vercel.app` configured in Space Variables & Secrets.
- **Frontend (`frontend/`):** Deploy to Vercel with Root Directory set to `frontend` and `VITE_API_BASE_URL` pointing to your live Space URL.
