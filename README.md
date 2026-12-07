# BMS – SR WEBWORKS Backend API (`BMS---BACKEND`)

Node.js, Express, and TypeScript backend powering **SR WEBWORKS – ENTERPRISE BMS** (`BMS---FRONTEND`) and the public website (`BMS---PUBLIC-INTERFACE`).

## Architecture & Integration

```text
BMS---PUBLIC-INTERFACE ──(Public API)────────┐
                                             ▼
BMS---FRONTEND ──────────(JWT + RBAC API)─> BMS---BACKEND (Express :5001)
                                             │
                                             ├──> Supabase / PostgreSQL
                                             ├──> Razorpay Orders & Webhooks
                                             ├──> SMTP / Email Dispatch
                                             └──> OpenAI / NEXORA AI Engine
```

## Main API Modules (`/api/v1`)
- `/auth` — Registration, JWT access/refresh sessions, password policies, user profile (`/me`)
- `/crm` — Leads, Public Lead Capture (`/crm/public/leads`), Contacts, Deals, Clients
- `/work` — Projects, Tasks, Meetings
- `/finance` — Expenses, GST Invoices, Payments, Razorpay Checkout Orders & Signature Verification, Idempotent Razorpay Webhooks (`/finance/payments/razorpay/webhook`)
- `/modules` — Services, Portfolio & Public Portfolio (`/modules/public/portfolio`), Notifications, Workflow Automations
- `/ai` — NEXORA AI Assistant conversations & CRM intelligence
- `/admin` — Users, Employees, Designations, Roles & Permissions (RBAC)
- `/settings` — Company, Client Portal, 17-Provider Integrations Hub, Enterprise Billing Hub, Security & 2FA, Scoped API Keys & Outgoing Webhooks

## Database & Environment Setup

1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Apply database schema:**
   Execute `supabase-schema.sql` inside your Supabase SQL Editor.
3. **Configure environment variables:**
   ```bash
   cp .env.example .env
   ```
   Populate required secrets cleanly inside `.env` (never commit `.env` to Git):
   - `PORT=5001`
   - `NODE_ENV=production`
   - `CORS_ORIGIN=https://your-frontend-domain.com,https://your-public-domain.com`
   - `JWT_SECRET=<strong-random-secret>`
   - `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`
   - Optional integrations: `OPENAI_API_KEY`, SMTP variables (also configurable inside **Settings → Integrations** UI).
4. **Development & Production Build:**
   ```bash
   # Development
   npm run dev

   # Production build & start
   npm run build
   npm start
   ```

## Security & Production Deployment Notes
- Real `.env`, `.local-db/`, `logs/`, and `public/uploads/` are excluded from Git via `.gitignore`.
- Mount persistent disk storage on `.local-db/` and `public/uploads/` in production so uploaded branding logos, avatars, merchant UPI QR codes, and organization settings persist across restarts.
- Configure Razorpay Webhook URL to `https://<your-backend-domain>/api/v1/finance/payments/razorpay/webhook`.
