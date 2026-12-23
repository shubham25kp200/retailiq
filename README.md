# RetailIQ — AI Retail Sales Analytics, Forecasting & Bulk Purchase Planner

RetailIQ is a full-stack Indian retail analytics SaaS platform built with React, Vite, TypeScript, Tailwind CSS, Recharts, and Express.

## Key Capabilities
- **AI Purchase Planner**: Next-month SKU demand predictions (Prophet, XGBoost, Random Forest), safety stock & lead time modeling, Top 10 products to stock up next month, interactive demand charts, budget validation, and PDF/Excel export.
- **90-Day Dynamic Demo & Real Business Mode**: Strict isolation between synthetic Indian retail demo data (`en-IN`, ₹) and real business transactions.
- **Sales Management & Inventory**: Full CRUD, return/cancellation exclusions, CSV/Excel import preview, and automated inventory deduction.
- **Live Sales & POS Billing Computer Integration**: Server-Sent Events (SSE) live stream, webhook endpoint (`/api/pos/webhook`), API key rotation/revocation, and downloadable read-only Python Windows POS connector (`pos-connector/retailiq_pos_connector.py`).
- **AI Business Insights & Reports**: Automated column alias detection for CSV/Excel/PDF reports and INR-formatted PDF, Excel, and CSV downloads.

## Running Locally
1. Copy `.env.example` to `.env` and configure `JWT_SECRET` (and `GEMINI_API_KEY` for optional AI executive narratives).
2. Install dependencies: `npm install`
3. Start development server: `npm run dev` (runs Express + Vite on port 3000)
4. Production build: `npm run build` followed by `npm start`
